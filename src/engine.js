// Greed engine. Pure rules: no DOM. The whole game is one plain JSON object
// (state). engine.apply(state, action) returns a NEW state. The same engine
// will drive hot-seat, the AI opponent and online play.
(function (G) {
  const PHASES = ['start', 'draw', 'dungeon', 'precombat', 'combat', 'reaction', 'end'];
  G.PHASE_NAMES = { setup: 'Setup', start: 'Start', draw: 'Draw', dungeon: 'Dungeon Update',
    precombat: 'Pre-Combat', combat: 'Combat', reaction: 'Reaction', end: 'End', over: 'Game over' };
  const END_STEPS = ['encOwn', 'encOpp', 'rewards', 'deaths', 'guild', 'win', 'next'];

  // A move's identity: two legal moves never share a key (tests/sim.js checks this), so a tapped
  // move, a saved replay, the AI's pick and the hint star all find the same move in the list.
  // asTrap tells "set Worm face down" from "play Worm as a Hero" (same card, no target).
  G.moveKey = a => {
    const k = [a.type, a.mode || null, a.uid || null, a.target || null, a.id === undefined ? null : a.id];
    if (a.asTrap) k.push('asTrap'); // only added when set, so every other move keeps its old key
    return JSON.stringify(k);
  };

  G.createEngine = function (db, config) {
    const cfg = Object.assign(G.defaultConfig(), config || {});
    const H = () => G.handlers; // card + encounter handlers (effects.js)

    // ---------- small helpers ----------
    const clone = s => JSON.parse(JSON.stringify(s));
    function rand(s) { // mulberry32, state kept in s.rng so games replay exactly
      s.rng = (s.rng + 0x6D2B79F5) >>> 0;
      let t = s.rng;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    const randInt = (s, n) => Math.floor(rand(s) * n);
    const pick = (s, arr) => arr[randInt(s, arr.length)];
    function shuffle(s, arr) {
      for (let i = arr.length - 1; i > 0; i--) { const j = randInt(s, i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; }
      return arr;
    }
    const opp = p => 1 - p;
    function log(s, text, p) { s.log.push({ turn: s.turn, p: p === undefined ? null : p, text }); }
    // A line only player `p` may read (a look at their own deck). Everyone else sees `pub`.
    // The screen and online.viewFor show `pub` to anyone but `p`.
    function logPrivate(s, text, pub, p) { s.log.push({ turn: s.turn, p, text, only: p, pub }); }
    const obj = (s, uid) => s.objs[uid];
    function def(s, uid) {
      const o = s.objs[uid];
      if (!o) return null;
      if (o.token) return o.token;
      return db.cards[o.id] || null;
    }
    const nameOf = (s, uid) => { const o = s.objs[uid]; return o ? (o.kind === 'monster' ? o.name : (def(s, uid) || {}).name || o.id) : '?'; };
    const pname = (s, p) => s.players[p].name;

    function newObj(s, fields) {
      const uid = 'u' + (s.nextUid++);
      s.objs[uid] = Object.assign({ uid }, fields);
      return uid;
    }
    function creatureInit(o) {
      o.damage = 0; o.armorDmg = 0; o.conds = []; o.mods = []; o.gear = []; o.bonded = [];
      o.subclass = null; o.heroic = null; o.used = { main: false, quick: false, reaction: false };
      o.killer = undefined;
    }

    // ---------- loot ----------
    function gainLoot(s, p, n, why) {
      if (!n) return;
      s.players[p].loot += n;
      log(s, `${pname(s, p)} gains ${n} loot${why ? ' (' + why + ')' : ''}. Now ${s.players[p].loot}.`, p);
    }
    function loseLoot(s, p, n, why) {
      if (!n) return 0;
      const P = s.players[p];
      const lost = Math.min(P.loot, n);
      P.loot -= lost;
      log(s, `${pname(s, p)} loses ${lost} loot${why ? ' (' + why + ')' : ''}. Now ${P.loot}.`, p);
      return lost;
    }
    function stealLoot(s, from, to, n, why) {
      const got = loseLoot(s, from, n, why);
      if (got) gainLoot(s, to, got, why);
    }

    // ---------- zones ----------
    const ZONES = ['deck', 'hand', 'stash', 'exhausted', 'party', 'traps'];
    function zoneOf(s, uid) {
      const o = s.objs[uid];
      if (!o || o.owner === undefined) return null;
      const P = s.players[o.owner];
      for (const z of ZONES) if (P[z].includes(uid)) return z;
      return null;
    }
    function removeFromZones(s, uid) {
      const o = s.objs[uid];
      const P = s.players[o.owner];
      ZONES.forEach(z => { const i = P[z].indexOf(uid); if (i >= 0) P[z].splice(i, 1); });
    }
    function moveTo(s, uid, zone, where) {
      const o = s.objs[uid];
      removeFromZones(s, uid);
      if (o.token) { const host = o.attachedTo && s.objs[o.attachedTo]; if (host) ['gear', 'bonded'].forEach(k => { if (host[k]) host[k] = host[k].filter(u => u !== uid); }); delete s.objs[uid]; return; } // tokens leave play entirely
      if (zone === 'party') creatureInit(o); else if (zone !== 'attached') { delete o.attachedTo; }
      if (zone !== 'attached') s.players[o.owner][zone][where === 'bottom' ? 'push' : (where === 'top' ? 'unshift' : 'push')](uid);
    }
    function draw(s, p, n) {
      const P = s.players[p];
      for (let i = 0; i < n; i++) {
        if (!P.deck.length) { log(s, `${P.name}'s Main deck is empty, no card drawn.`, p); return; }
        P.hand.push(P.deck.shift());
      }
      log(s, `${P.name} draws ${n} card${n > 1 ? 's' : ''}.`, p);
    }
    // Rules 2.7 (Mitch and Jacob, Nov 30 2026): Heroes can't be stashed
    function canStash(s, uid) { const d = def(s, uid); return !(cfg.heroesNoStash && d && d.type === 'Hero'); }
    function stashCard(s, uid, why) {
      const o = s.objs[uid];
      if (!canStash(s, uid)) { log(s, `${nameOf(s, uid)} is a Hero, and Heroes can't be stashed.`, o.owner); return; }
      moveTo(s, uid, 'stash');
      log(s, `${pname(s, o.owner)} stashes ${nameOf(s, uid)}${why ? ' (' + why + ')' : ''}.`, o.owner);
      if (H().onStash) H().onStash(s, api, o.owner, uid);
    }
    // A token leaving play is gone for good: also take it off the creature it was attached to,
    // so nothing points at a deleted card (Turtle Sage's shell on a Hero the Ritual Chamber exhausts).
    function dropToken(s, uid) {
      const o = s.objs[uid];
      const host = o.attachedTo && s.objs[o.attachedTo];
      if (host) ['gear', 'bonded'].forEach(k => { if (host[k]) host[k] = host[k].filter(u => u !== uid); });
      removeFromZones(s, uid); delete s.objs[uid];
    }
    function exhaustCard(s, uid, why) {
      const o = s.objs[uid];
      if (o.token) { dropToken(s, uid); return; }
      moveTo(s, uid, 'exhausted');
      log(s, `${nameOf(s, uid)} is Exhausted${why ? ' (' + why + ')' : ''}.`, o.owner);
    }

    // ---------- creatures and stats ----------
    const isCreatureDef = d => d && (d.type === 'Hero' || d.type === 'Companion');
    function isHero(s, uid) { const d = def(s, uid); return !!d && d.type === 'Hero'; }
    function partyCreatures(s, p) { return s.players[p].party.filter(u => isCreatureDef(def(s, u))); }
    function heroes(s, p) { return s.players[p].party.filter(u => isHero(s, u)); }
    function heroClass(s, uid) { return (def(s, uid) || {}).cls; }
    function hasCond(o, name) { return o.conds && o.conds.some(c => c.name === name); }
    function addCond(s, uid, name, until) {
      const o = s.objs[uid];
      o.conds = o.conds.filter(c => c.name !== name);
      o.conds.push({ name, until });
      log(s, `${nameOf(s, uid)} is ${name}.`, o.owner);
    }
    // expiry helpers. Turn numbers are global: each player-turn is +1.
    const untilEndOfThisTurn = s => ({ at: 'end', turn: s.turn });
    const untilStartOfNext = (s, p) => ({ at: 'start', turn: s.turn + (p === s.active ? 2 : 1) });
    const untilEndOfNext = (s, p) => ({ at: 'end', turn: s.turn + (p === s.active ? 2 : 1) });
    function expire(s, at) {
      Object.values(s.objs).forEach(o => {
        if (o.conds) o.conds = o.conds.filter(c => !(c.until && c.until.at === at && c.until.turn <= s.turn));
        if (o.mods) o.mods = o.mods.filter(m => !(m.until && m.until.at === at && m.until.turn <= s.turn));
      });
    }

    function stats(s, uid) {
      const o = s.objs[uid];
      if (!o) return { maxHealth: 0, attack: 0, armorMax: 0, ranged: false };
      if (o.kind === 'monster') return { maxHealth: o.maxHealth, attack: 0, armorMax: 0, ranged: false };
      const base = o.heroic ? def(s, o.heroic) : def(s, uid);
      let hp = base.health || 0, atk = base.attack || 0, arm = base.armor || 0;
      let ranged = !!base.ranged;
      const disarmed = hasCond(o, 'Disarmed');
      const sub = o.subclass ? def(s, o.subclass) : null;
      const berserk = sub && sub.id === 'berserker';
      // Disarmed (doc 2.1+): "attached Items have no effect. Disarmed does not affect Armor."
      // So a Disarmed Hero loses its Gear's Attack and Ranged but keeps its Gear's Armor.
      (o.gear || []).forEach(g => {
        const gd = def(s, g);
        if (!disarmed) atk += gd.attack || 0;
        if (!berserk) arm += gd.armor || 0;
        if (gd.ranged && !disarmed) ranged = true;
      });
      (o.mods || []).forEach(m => { atk += m.attack || 0; arm += m.armor || 0; });
      const st = { maxHealth: hp, attack: atk, armorMax: arm, ranged };
      if (H().modifyStats) H().modifyStats(s, api, uid, st, base);
      st.attack = Math.max(0, st.attack); st.armorMax = Math.max(0, st.armorMax);
      return st;
    }
    // The same sum as stats(), line by line, for the board's stat breakdown. Display only: never
    // used by the rules. Attack bonuses that only count when the creature attacks or reacts are
    // listed apart, since they aren't part of its Attack until then.
    function statParts(s, uid) {
      const o = s.objs[uid];
      if (!o || o.kind === 'monster' || !o.conds) return null;
      const base = o.heroic ? def(s, o.heroic) : def(s, uid);
      const parts = [{ label: o.heroic ? base.name + ' (Heroic Class)' : 'Printed', kind: 'base', attack: base.attack || 0, armor: base.armor || 0, health: base.health || 0 }];
      const disarmed = hasCond(o, 'Disarmed');
      const sub = o.subclass ? def(s, o.subclass) : null;
      const berserk = sub && sub.id === 'berserker';
      (o.gear || []).forEach(g => {
        const gd = def(s, g);
        if (!gd.attack && !gd.armor) return;
        const armor = berserk ? 0 : gd.armor || 0; // Disarmed keeps Gear Armor, loses Gear Attack
        if (disarmed && gd.attack) parts.push({ label: gd.name + ' (Disarmed: no Attack)', kind: 'off', uid: g, attack: 0, armor, health: 0 });
        else parts.push({ label: gd.name, kind: 'gear', uid: g, attack: disarmed ? 0 : gd.attack || 0, armor, health: 0 });
      });
      (o.mods || []).forEach(m => { if (m.attack || m.armor) parts.push({ label: m.why || 'Card effect', kind: 'mod', attack: m.attack || 0, armor: m.armor || 0, health: 0 }); });
      if (H().modifyStats) {
        const st = { maxHealth: 0, attack: 0, armorMax: 0, ranged: false };
        H().modifyStats(s, api, uid, st, base, (label, d) => parts.push(Object.assign({ label, kind: 'passive', attack: 0, armor: 0, health: 0 }, d)));
      }
      const total = stats(s, uid), sum = k => parts.reduce((n, x) => n + (x[k] || 0), 0);
      const rest = { attack: total.attack - sum('attack'), armor: total.armorMax - sum('armor'), health: total.maxHealth - sum('health') };
      if (rest.attack || rest.armor || rest.health) parts.push(Object.assign({ label: rest.attack < 0 || rest.armor < 0 ? 'Can\'t go below 0' : 'Other effects', kind: 'other' }, rest));
      const bonus = r => { try { return H().attackBonus ? H().attackBonus(s, api, uid, 'stash', r) : 0; } catch (e) { return 0; } };
      return { total, parts, whenAttacking: bonus(false), whenReacting: bonus(true) };
    }
    function health(s, uid) { const o = s.objs[uid]; return stats(s, uid).maxHealth - (o.damage || 0); }
    function armorNow(s, uid) { const o = s.objs[uid]; return Math.max(0, stats(s, uid).armorMax - (o.armorDmg || 0)); }
    function alive(s, uid) { const o = s.objs[uid]; return !!o && !o.dead && health(s, uid) > 0; }

    // kind: combat | encounter | magic | lose. source: player index who caused it, or null.
    function damage(s, uid, amount, kind, source, why) {
      const o = s.objs[uid];
      if (!o || amount <= 0) return 0;
      let ign = kind === 'lose' || (kind === 'encounter' && cfg.encounterIgnoresArmor) ||
        (kind === 'magic' && cfg.R30_magicIgnoresArmor);
      if (kind === 'magic' && H().armorStopsMagic && H().armorStopsMagic(s, api, uid)) ign = false;
      let left = amount, absorbed = 0;
      if (!ign && o.kind !== 'monster') {
        absorbed = Math.min(armorNow(s, uid), left);
        o.armorDmg = (o.armorDmg || 0) + absorbed; left -= absorbed;
      }
      const wasAlive = health(s, uid) > 0;
      o.damage = (o.damage || 0) + left;
      const hp = health(s, uid);
      log(s, `${nameOf(s, uid)} takes ${amount} ${kind === 'lose' ? 'Health loss' : kind + ' damage'}` +
        (absorbed ? ` (${absorbed} to Armor)` : '') + `${why ? ' from ' + why : ''}. Health ${Math.max(0, hp)}/${stats(s, uid).maxHealth}.`, o.owner);
      if (wasAlive && hp <= 0) {
        o.killer = source === undefined ? null : source;
        if (o.kind === 'monster') { o.diedTurn = s.turn; log(s, `${o.name} is defeated.`); }
        else log(s, `${nameOf(s, uid)} drops to 0 Health.`, o.owner);
      }
      if (H().afterDamage) H().afterDamage(s, api, uid, amount, kind, source);
      return left;
    }
    function heal(s, uid, n) {
      const o = s.objs[uid];
      const before = o.damage;
      o.damage = n === Infinity ? 0 : Math.max(0, o.damage - n);
      if (before !== o.damage) log(s, `${nameOf(s, uid)} heals ${before - o.damage}.`, o.owner);
    }
    function tookAction(s, uid, kind) { // Poisoned: 1 magic damage per action (R30)
      const o = s.objs[uid];
      if (!hasCond(o, 'Poisoned')) return;
      if (kind === 'free' && !cfg.R30_poisonOnFree) return;
      if (kind === 'reaction' && !cfg.R30_poisonOnReaction) return;
      damage(s, uid, 1, 'magic', null, 'Poisoned');
    }
    // R31 off: starting creatures count as coming into play on turn 1, so only turn 1 is blocked
    const enteredThisTurn = (s, o) => o.entered === s.turn || (o.entered === 0 && !cfg.R31_startersActTurn1 && s.turn <= 1);
    // R31 (2.2): a Hero that came into play this turn can't take its Main Action. Quick, Free and Reactions are fine.
    function canQuick(s, uid) { const o = s.objs[uid]; return !o.used.quick && !hasCond(o, 'Slowed') && (cfg.R31_entryBlocksMainOnly || !enteredThisTurn(s, o)); }
    function canMain(s, uid) { const o = s.objs[uid]; return !o.used.main && (!enteredThisTurn(s, o) || o.rushTurn === s.turn); } // rushTurn: Grace Bennett's Companion

    // ---------- deaths ----------
    function killCreature(s, uid) {
      const o = s.objs[uid], p = o.owner, d = def(s, uid);
      log(s, `${nameOf(s, uid)} dies.`, p);
      if (d.effects && d.effects['On Death']) log(s, `On Death (resolve by hand if needed): ${d.effects['On Death']}`, p);
      if (H().onDeath) H().onDeath(s, api, uid);
      if (d.type === 'Hero') {
        let loss = cfg.heroDeathLoss;
        if (o.subclass && def(s, o.subclass).id === 'cavalier') loss = 4;
        loseLoot(s, p, loss, 'Hero died');
        const oppKilled = o.killer === opp(p);
        if (o.heroic) gainLoot(s, opp(p), cfg.heroKillGain, 'Heroic Class exhausted early');
        else if (oppKilled) gainLoot(s, opp(p), cfg.heroKillGain, 'killed a Hero');
        o.gear.forEach(g => exhaustCard(s, g, 'its Hero died'));
        if (o.subclass) exhaustCard(s, o.subclass, 'its Hero died');
        if (o.heroic) exhaustCard(s, o.heroic, 'its Hero died');
        o.gear = []; o.subclass = null; o.heroic = null;
        exhaustCard(s, uid);
      } else {
        loseLoot(s, p, cfg.companionDeathLoss, 'Companion died');
        if (o.token) { removeFromZones(s, uid); delete s.objs[uid]; }
        else stashCard(s, uid, 'Companion died');
      }
    }

    // ---------- encounters ----------
    function monstersOf(s, p) {
      const e = s.players[p].encounter;
      return e ? e.monsters.filter(m => s.objs[m] && !s.objs[m].dead) : [];
    }
    const aliveMonsters = (s, p) => monstersOf(s, p).filter(m => alive(s, m));
    function encDef(s, p) { const e = s.players[p].encounter; return e ? db.encounters[e.id] : null; }
    function canFlee(s, p) {
      const e = s.players[p].encounter, d = encDef(s, p);
      if (!e || !d) return true;
      if (d.slot === 'Boss' || d.slot === 'Mini-Boss') return false;
      return !e.noFlee;
    }
    function clearEncounter(s, p) {
      const e = s.players[p].encounter;
      if (!e) return;
      e.monsters.forEach(m => delete s.objs[m]);
      s.players[p].encounter = null;
    }
    function flipEncounter(s, p, opts) {
      const P = s.players[p];
      opts = opts || {};
      if (P.encounter && aliveMonsters(s, p).length && !opts.noFlee) {
        log(s, `${P.name} Flees ${encDef(s, p).name}. No Rewards.`, p);
        if (!opts.noFleeLoss) loseLoot(s, p, cfg.fleeLoss, 'Flee');
      }
      clearEncounter(s, p);
      let id;
      if (P.heroesReward) id = P.ch1;
      else id = P.encDeck.shift();
      if (!id) { log(s, `${P.name}'s Encounter deck is empty.`, p); return; }
      const d = db.encounters[id];
      P.encounter = { id, monsters: [], noFlee: false };
      d.monsters.forEach(m => {
        for (let i = 1; i <= m.count; i++) {
          P.encounter.monsters.push(newObj(s, { kind: 'monster', owner: p, enc: id,
            name: m.count > 1 ? `${m.name} ${i}` : m.name, base: m.name,
            maxHealth: m.health, reward: monsterReward(m), damage: 0 }));
        }
      });
      log(s, `${P.name} flips ${d.name} (${d.slot}).`, p);
      if (opts.deferNew && d.newEncounter && d.newEncounter !== '(blank)') {
        P.encounter.newPending = true;
        log(s, `New Encounter waits for ${P.name}'s 1st turn, after their Draw Phase: ${d.newEncounter}`, p);
        return;
      }
      resolveNewEncounter(s, p);
    }
    function resolveNewEncounter(s, p) {
      const P = s.players[p], id = P.encounter.id, d = db.encounters[id];
      P.encounter.newPending = false;
      if (d.newEncounter && d.newEncounter !== '(blank)') log(s, `New Encounter: ${d.newEncounter}`, p);
      const h = H().encounters[id];
      if (h && h.onFlip) h.onFlip(s, api, p);
      else if (d.newEncounter && d.newEncounter !== '(blank)') log(s, '(Not automated yet: resolve by hand.)', p);
    }

    // ---------- pending choices ----------
    // A choice pauses the game until `player` picks an option. handler names a
    // function in G.handlers.choices so state stays plain JSON.
    function ask(s, player, prompt, options, handler, ctx) {
      if (!options.length) return false;
      // Only one way to answer (a lone "No", or a single target): answer it for the player
      // instead of stopping on a one-button prompt. Setup picks and mulligans always ask.
      const fn = H().choices && H().choices[handler];
      if (options.length === 1 && handler !== 'pickStarter' && handler !== 'mulligan' && fn) {
        log(s, `${prompt} Only one choice: ${options[0].label}.`, player);
        fn(s, api, ctx || {}, options[0].id, player);
        return true;
      }
      s.pending = { player, prompt, options, handler, ctx: ctx || {} };
      return true;
    }

    // ---------- setup ----------
    function buildTestDeck(s) {
      const susp = new Set(String(cfg.suspendedCards || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean));
      // neutralHeroes off (saves and replays from before Nov 30 2026): keep Mitch's Neutral Heroes out, so old seeds deal the same decks
      const pool = Object.values(db.cards).filter(c => c.playable && !susp.has(c.id) && (cfg.neutralHeroes || !(c.type === 'Hero' && c.cls === 'Neutral')));
      const heroesPool = pool.filter(c => c.type === 'Hero');
      const start = shuffle(s, heroesPool.slice()).slice(0, 4).map(c => c.id);
      const counts = {};
      start.forEach(id => counts[id] = 1);
      const main = [];
      let guard = 0;
      while (main.length < 36 && guard++ < 5000) {
        const c = pick(s, pool);
        const lim = c.type === 'Heroic Class' ? 1 : 3;
        if ((counts[c.id] || 0) >= lim) continue;
        counts[c.id] = (counts[c.id] || 0) + 1;
        main.push(c.id);
      }
      const encs = Object.values(db.encounters);
      const ch1 = pick(s, encs.filter(e => e.slot === 'Starting')).id;
      const mids = shuffle(s, encs.filter(e => e.slot === 'Mid-tier' || e.slot === 'Mini-Boss')).slice(0, 8).map(e => e.id);
      const boss = pick(s, encs.filter(e => e.slot === 'Boss')).id;
      return { start, main, ch1, mids, boss };
    }

    // Starting Heroes. startingHeroes >= the deck's listed starters (4) is the 2.3 setup: the deck's
    // 4 basic creatures go straight into play. Lower (Proposed 2.4, default 1): the starters are
    // shuffled into the 40-card Main deck and each player picks that many Heroes from it, one at a time.
    function pickMode(deck) { const n = Math.max(0, Math.floor(Number(cfg.startingHeroes) || 0)); return n < deck.start.length ? n : 0; }
    function placeStarter(s, p, u) {
      const P = s.players[p];
      P.deck = P.deck.filter(x => x !== u);
      P.party.push(u); creatureInit(s.objs[u]); s.objs[u].entered = 0;
    }
    function starterOptions(s, p) {
      const seen = {}, out = [];
      s.players[p].deck.forEach(u => {
        const d = def(s, u);
        if (!d || d.type !== 'Hero' || seen[d.id]) return;
        seen[d.id] = 1;
        const copies = s.players[p].deck.filter(x => s.objs[x].id === d.id).length;
        out.push({ id: u, label: `${d.name} · ${d.health || 0} Health, ${d.attack || 0} Attack${d.armor ? ', ' + d.armor + ' Armor' : ''}${copies > 1 ? ` · ${copies} in deck` : ''}` });
      });
      return out.sort((a, b) => a.label.localeCompare(b.label));
    }
    // Ask the next player who still has starting Heroes to pick. Returns false when everyone is done.
    function askStarter(s) {
      for (let p = 0; p < 2; p++) {
        const P = s.players[p];
        if (!P.startPicks) continue;
        const opts = starterOptions(s, p);
        if (!opts.length) { P.startPicks = 0; log(s, `${P.name} has no Heroes in their deck to start with.`, p); continue; }
        const n = P.party.length + 1, of = P.party.length + P.startPicks;
        return ask(s, p, of > 1 ? `${P.name}: pick starting Hero ${n} of ${of} from your deck` : `${P.name}: pick your starting Hero from your deck`, opts, 'pickStarter', {});
      }
      return false;
    }
    function pickStarter(s, p, u) {
      const P = s.players[p];
      if (!P.deck.includes(u)) throw new Error('That Hero is not in your deck');
      placeStarter(s, p, u);
      P.startPicks--;
      if (!askStarter(s)) finishSetup(s);
    }

    function newGame(opts) {
      opts = opts || {};
      if (opts.scenario) return fromScenario(opts);
      const seed = (opts.seed === undefined ? Math.floor(Math.random() * 1e9) : opts.seed) >>> 0;
      const s = { v: 1, rulesVersion: cfg.rulesVersion, seed, rng: seed, turn: 0, active: 0,
        phase: 'setup', step: 0, pending: null, winner: null, winReason: '', nextUid: 1, objs: {},
        players: [], attacks: [], counters: [], flags: {}, forced: [], log: [] };
      const names = opts.names || ['Player 1', 'Player 2'];
      for (let p = 0; p < 2; p++) {
        const deck = (opts.decks && opts.decks[p]) || buildTestDeck(s);
        const P = { name: names[p], loot: cfg.startingLoot, deck: [], hand: [], stash: [], exhausted: [],
          party: [], traps: [], encDeck: [], encounter: null, ch1: deck.ch1, heroesReward: false, deckList: deck, startPicks: 0 };
        s.players.push(P);
        const picks = pickMode(deck);
        if (picks && opts.stacked) {
          // Stacked deck (the tutorial): the Main deck stays in the listed order, top first, with
          // the listed starting Heroes at the bottom. Nothing is shuffled at setup.
          deck.main.concat(deck.start).forEach(id => P.deck.push(newObj(s, { kind: 'card', id, owner: p })));
          P.startPicks = picks;
        } else if (picks) {
          deck.start.concat(deck.main).forEach(id => P.deck.push(newObj(s, { kind: 'card', id, owner: p })));
          P.startPicks = picks;
        } else {
          deck.start.forEach(id => { const u = newObj(s, { kind: 'card', id, owner: p }); P.party.push(u); creatureInit(s.objs[u]); s.objs[u].entered = 0; });
          deck.main.forEach(id => P.deck.push(newObj(s, { kind: 'card', id, owner: p })));
          shuffle(s, P.deck); // same order as 2.3, so old replays still play back
        }
        P.encDeck = (opts.stacked ? deck.mids.slice() : shuffle(s, deck.mids.slice())).concat([deck.boss]);
        P.encDeck.unshift(deck.ch1);
      }
      s.setup = { first: opts.first, picks: s.players.some(P => P.startPicks), stacked: !!opts.stacked };
      log(s, `New game. Rules ${cfg.rulesVersion}. Seed ${seed}.`);
      if (s.players.some(P => P.startPicks)) log(s, `Setup: each player picks ${cfg.startingHeroes} starting Hero${cfg.startingHeroes > 1 ? 'es' : ''} from their deck, face down. More Heroes come in from your hand, 1 per turn, up to ${cfg.maxHeroes}.`);
      if (!askStarter(s)) finishSetup(s);
      return s;
    }
    // A lesson that starts mid-game (src/lesson-drain.js): a saved position, copied, with your names.
    // Replays save { scenario } as their start, so Undo, Resume and reloads work as in any game.
    function fromScenario(opts) {
      const sc = G.scenarios && G.scenarios[opts.scenario];
      if (!sc) throw new Error('No such scenario: ' + opts.scenario);
      const s = JSON.parse(JSON.stringify(sc.state));
      (opts.names || []).forEach((n, p) => { if (n && s.players[p]) s.players[p].name = n; });
      s.rulesVersion = cfg.rulesVersion; s.scenario = opts.scenario; s.log = [];
      log(s, sc.intro || `Scenario ${opts.scenario}.`);
      return s;
    }
    function finishSetup(s) {
      for (let p = 0; p < 2; p++) if (s.setup.picks && !s.setup.stacked) shuffle(s, s.players[p].deck); // picked from the open deck list, then shuffle
      // Proposed 2.4 (Jacob, Nov 29 2026): flip your Chapter 1 Encounter and resolve it before you draw
      // Proposed 2.4 (from Mitch, Nov 29 2026): the room's New Encounter waits for your 1st turn, after your Draw Phase
      if (cfg.roomsBeforeDraw) { for (let p = 0; p < 2; p++) flipEncounter(s, p, { deferNew: !!cfg.roomNewAfterDraw }); s.setup.flipped = true; }
      for (let p = 0; p < 2; p++) {
        draw(s, p, cfg.startHand);
        log(s, `${pname(s, p)}'s party: ${s.players[p].party.map(u => nameOf(s, u)).join(', ') || 'none'}.`, p);
      }
      s.setup.mull = [0, 0]; s.setup.kept = [false, false];
      mulliganStep(s);
    }

    // ---------- mulligan (Proposed 2.4, Pokemon style) ----------
    // An opening hand with no Hero must be revealed, shuffled back into the deck and redrawn,
    // again and again until it has a Hero (or the deck has none left). The opponent then draws
    // mulliganBonus extra cards per mulligan; when both players mulligan, only the difference counts.
    // With mulliganByChoice on (default since Nov 29 2026), a player whose opening hand has a Hero
    // may still take 1 mulligan by choice, before any forced one. The opponent draws the extra card for it too.
    const MULL_CAP = 30;
    function handHasHero(s, p) { return s.players[p].hand.some(u => isHero(s, u)); }
    function needsMulligan(s, p) {
      const P = s.players[p];
      return !handHasHero(s, p) && P.deck.some(u => isHero(s, u)) && s.setup.mull[p] < MULL_CAP;
    }
    function mulliganStep(s) {
      if (cfg.mulligan) {
        for (let p = 0; p < 2; p++) {
          const P = s.players[p], n = s.setup.mull[p];
          if (needsMulligan(s, p)) {
            return ask(s, p, `${P.name}: no Heroes in your opening hand${n ? ' again' : ''}. Mulligan: reveal it, shuffle it back and draw ${cfg.startHand}.`,
              [{ id: 'mulligan', label: `Mulligan${n ? ' again' : ''} (${pname(s, opp(p))} draws ${cfg.mulliganBonus} extra)` }], 'mulligan', { forced: true });
          }
          if (cfg.mulliganByChoice && !s.setup.kept[p] && !n && handHasHero(s, p)) {
            return ask(s, p, `${P.name}: keep this hand, or mulligan by choice?`,
              [{ id: 'keep', label: 'Keep this hand' }, { id: 'mulligan', label: `Mulligan (${pname(s, opp(p))} draws ${cfg.mulliganBonus} extra)` }], 'mulligan', { forced: false });
          }
        }
        for (let p = 0; p < 2; p++) {
          const them = s.setup.mull[opp(p)], mine = cfg.mulliganCancel ? s.setup.mull[p] : 0;
          const extra = Math.max(0, them - mine) * Math.max(0, Math.floor(Number(cfg.mulliganBonus) || 0));
          if (extra) { draw(s, p, extra); log(s, `${pname(s, p)} draws ${extra} extra card${extra > 1 ? 's' : ''} for ${pname(s, opp(p))}'s mulligan${extra > 1 ? 's' : ''}.`, p); }
        }
      }
      startFirstTurn(s);
    }
    function doMulligan(s, p, id) {
      const P = s.players[p];
      s.setup.kept[p] = true;
      if (id === 'mulligan') {
        log(s, `${P.name} mulligans and reveals: ${P.hand.map(u => nameOf(s, u)).join(', ') || 'nothing'}.`, p);
        P.hand.forEach(u => P.deck.push(u)); P.hand = [];
        shuffle(s, P.deck);
        draw(s, p, cfg.startHand);
        s.setup.mull[p]++;
        if (!handHasHero(s, p) && !P.deck.some(u => isHero(s, u))) log(s, `${P.name} has no Heroes left in their deck, so they keep this hand.`, p);
      } else if (id !== 'keep') throw new Error('Unknown mulligan choice');
      mulliganStep(s);
    }
    function startFirstTurn(s) {
      if (!s.setup.flipped) for (let p = 0; p < 2; p++) flipEncounter(s, p);
      const rolls = [0, 0], first = s.setup.first;
      if (first === 0 || first === 1) s.active = first;
      else {
        do { rolls[0] = 1 + randInt(s, 6); rolls[1] = 1 + randInt(s, 6); } while (rolls[0] === rolls[1]);
        s.active = rolls[0] > rolls[1] ? 0 : 1;
        log(s, `d6 roll: ${pname(s, 0)} ${rolls[0]}, ${pname(s, 1)} ${rolls[1]}.`);
      }
      s.first = s.active;
      log(s, `${pname(s, s.active)} goes first.`);
      s.turn = 1; s.phase = 'start'; s.step = 0;
      run(s);
    }

    // ---------- phase machine ----------
    function startTurnFlags(s) {
      s.flags = { played: {}, attackedOpp: false, trapsPlaced: 0, springs: 0 };
      s.attacks = []; s.counters = []; s.spellHits = [];
    }
    function run(s) { // advance through automatic steps until someone must choose
      let guard = 0;
      while (!s.pending && !s.winner && guard++ < 200) {
        if (s.phase === 'start') {
          startTurnFlags(s);
          expire(s, 'start');
          const p = s.active, P = s.players[p];
          log(s, `--- Turn ${s.turn}: ${P.name} ---`, p);
          if (P.loot <= 0) { return win(s, opp(p), `${P.name} started their turn with 0 loot`); }
          gainLoot(s, p, 1, 'Start Phase');
          guildStartLoot(s, p);
          // reset action flags, revert Heroic Classes played on an earlier turn
          Object.values(s.objs).forEach(o => { if (o.used) o.used = { main: false, quick: false, reaction: false }; });
          P.party.forEach(u => {
            const o = s.objs[u];
            if (o.heroic && o.heroicTurn < s.turn) revertHeroic(s, u);
          });
          // Armor Up
          P.party.forEach(u => { s.objs[u].armorDmg = 0; });
          log(s, 'Armor Up: Armor refreshed.', p);
          if (H().startOfTurn) H().startOfTurn(s, api, p);
          if (s.turn === 1) { log(s, 'First player skips the Draw Phase on turn 1.', p); s.phase = 'dungeon'; }
          else s.phase = 'draw';
          continue;
        }
        if (s.phase === 'dungeon') {
          const p = s.active;
          // a Chapter 1 room flipped at setup resolves its New Encounter now, after the Draw Phase
          if (s.players[p].encounter && s.players[p].encounter.newPending) { resolveNewEncounter(s, p); continue; }
          if (!aliveMonsters(s, p).length) {
            const P = s.players[p];
            if (P.encDeck.length || P.heroesReward) { log(s, 'No monsters alive: forced flip.', p); s.phase = 'precombat'; flipEncounter(s, p); continue; }
            s.phase = 'precombat'; continue;
          }
          return; // player chooses flip or stay
        }
        if (s.phase === 'end') {
          const step = END_STEPS[s.step++];
          if (!step) { s.step = 0; continue; }
          endStep(s, step);
          continue;
        }
        return; // draw, precombat, combat, reaction wait for input
      }
    }
    function win(s, p, reason) {
      s.winner = { player: p }; s.winReason = reason; s.phase = 'over'; s.pending = null;
      log(s, `${pname(s, p)} wins: ${reason}.`, p);
    }
    function revertHeroic(s, uid) {
      const o = s.objs[uid], hc = o.heroic;
      o.heroic = null;
      exhaustCard(s, hc, 'Heroic Class ends');
      const max = stats(s, uid).maxHealth;
      if (cfg.R32_revertCarriesDamage) { if (o.damage >= max) o.damage = max - 1; }
      else o.damage = o.heroicDamageAtPlay || 0;
      log(s, `${nameOf(s, uid)} reverts to base. Health ${health(s, uid)}/${max}.`, o.owner);
    }
    function endStep(s, step) {
      const p = s.active, o = opp(p);
      if (step === 'encOwn' || step === 'encOpp') {
        const owner = step === 'encOwn' ? p : o;
        if (step === 'encOpp' && !s.flags.attackedOpp) return;
        if (!aliveMonsters(s, owner).length) return;
        const d = encDef(s, owner);
        log(s, `End Phase: ${d.name} (${pname(s, owner)}'s) hits ${pname(s, p)}. ${d.endPhase}`, p);
        const h = H().encounters[d.id];
        if (h && h.endPhase) h.endPhase(s, api, owner, p);
        else log(s, '(Not automated yet: resolve by hand.)', p);
        return;
      }
      if (step === 'rewards') {
        for (const owner of [p, o]) {
          const e = s.players[owner].encounter;
          if (!e) continue;
          const dead = e.monsters.filter(m => s.objs[m] && !s.objs[m].dead && health(s, m) <= 0);
          if (!dead.length) continue;
          const h = H().encounters[e.id];
          dead.forEach(m => {
            const mo = s.objs[m];
            const killer = (mo.killer === 0 || mo.killer === 1) ? mo.killer : p;
            if (!(h && h.skipBaseReward)) if (mo.reward) gainLoot(s, killer, mo.reward, `Reward: ${mo.name}`);
            mo.dead = true; mo.rewardTo = killer;
          });
          if (h && h.onRewards) h.onRewards(s, api, owner, dead);
          const d = db.encounters[e.id];
          if (d.slot === 'Boss' && dead.length && !monstersOf(s, owner).length) {
            const killer = s.objs[dead[0]].rewardTo;
            if (killer === owner && !s.players[owner].heroesReward) {
              s.players[owner].heroesReward = true;
              log(s, `${pname(s, owner)} takes The Heroes' Reward: draw 2 each Draw Phase, Dungeon Update flips back to Chapter 1.`, owner);
            }
          }
        }
        return;
      }
      if (step === 'deaths') {
        if (cfg.lastHeroRevive && askRevive(s)) { s.step--; return; } // run this step again once they answer
        for (const q of [p, o]) partyCreatures(s, q).slice().forEach(u => { if (health(s, u) <= 0) killCreature(s, u); });
        // On Death choices (Ghoul Knight, Turtle Sage) wait in a queue so two of them never share one prompt
        while (s.deathQueue && s.deathQueue.length) {
          const job = s.deathQueue.shift();
          if (H().deathJob && H().deathJob(s, api, job)) { s.step--; return; } // it asked: run this step again after the answer
        }
        return;
      }
      if (step === 'guild') {
        if (Number(cfg.guildPerHeroes) > 0) return; // Proposed 2.4: Guild loot moved to the Start Phase
        const races = new Set();
        partyCreatures(s, p).forEach(u => { const d = def(s, u); if (d.tribeBase === 'Guild' && d.race) races.add(d.race); });
        if (races.size) gainLoot(s, p, races.size, `Guild: ${[...races].join(', ')}`);
        return;
      }
      if (step === 'win') {
        if (s.players[p].loot >= cfg.winLoot) win(s, p, `ended their turn with ${s.players[p].loot} loot`);
        return;
      }
      if (step === 'next') {
        expire(s, 'end');
        s.turn++; s.active = o; s.phase = 'start'; s.step = 0;
      }
    }

    // Guild, Proposed 2.4 (from Mitch, Nov 29 2026): in your Start Phase, gain 1 extra loot for
    // every guildPerHeroes Guild Heroes in your Party Zone. Guild Companions don't count.
    function guildCount(s, p) { return heroes(s, p).filter(u => (def(s, u) || {}).tribeBase === 'Guild').length; }
    function guildStartLoot(s, p) {
      const per = Math.floor(Number(cfg.guildPerHeroes) || 0);
      if (per <= 0) return;
      const n = guildCount(s, p), gain = Math.floor(n / per);
      if (gain) gainLoot(s, p, gain, `Guild: ${n} Guild Heroes`);
    }

    // Proposed 2.4 (Jacob, Nov 29 2026): when deaths would leave you with no Heroes, you may pay
    // reviveCost loot to keep one of them. It stays with reviveHealthPct of its max Health.
    function askRevive(s) {
      s.flags.reviveAsked = s.flags.reviveAsked || [false, false];
      for (const q of [s.active, opp(s.active)]) {
        if (s.flags.reviveAsked[q]) continue;
        const hs = heroes(s, q);
        const dying = hs.filter(u => health(s, u) <= 0);
        if (!dying.length || dying.length < hs.length) continue; // only when no Hero would be left
        s.flags.reviveAsked[q] = true;
        const c = Math.max(0, Number(cfg.reviveCost) || 0);
        if (s.players[q].loot < c) continue;
        if (cfg.reviveLimit && (s.players[q].saves || 0) >= cfg.reviveLimit) continue;
        const opts = dying.map(u => ({ id: u, label: `Pay ${c} loot to save ${nameOf(s, u)}` })).concat([{ id: 'no', label: 'Let them die' }]);
        if (ask(s, q, `${pname(s, q)}: your last Hero${dying.length > 1 ? 'es are' : ' is'} about to die. Pay ${c} loot to keep one in play?`, opts, 'reviveHero', {})) return true;
      }
      return false;
    }
    function reviveHero(s, q, id) {
      if (id === 'no') { log(s, `${pname(s, q)} lets their last Hero go.`, q); return; }
      const o = s.objs[id];
      if (!o || !heroes(s, q).includes(id)) throw new Error('Not your Hero');
      const c = Math.max(0, Number(cfg.reviveCost) || 0);
      loseLoot(s, q, c, 'saved their last Hero');
      s.players[q].saves = (s.players[q].saves || 0) + 1;
      const max = stats(s, id).maxHealth;
      const keep = Math.max(1, Math.ceil(max * (Number(cfg.reviveHealthPct) || 50) / 100));
      o.damage = Math.max(0, max - keep); o.killer = null;
      log(s, `${nameOf(s, id)} is saved with ${keep} Health.`, q);
    }

    // ---------- legal actions ----------
    function actor(s) {
      if (s.winner) return null;
      if (s.pending) return s.pending.player;
      if (s.phase === 'reaction') return opp(s.active);
      return s.active;
    }
    function cost(s, uid, p, printed) {
      const d = def(s, uid);
      let c = d.type === 'Hero' && d.cost === null ? cfg.blankHeroCost : (d.cost || 0);
      if (printed) return Math.max(0, c); // the number printed on the card: no test, no discounts
      // Proposed 2.4 test (Mitch, Nov 29 2026): every non-Hero card costs more to play
      if (d.type !== 'Hero' && cfg.costPlus) c += Number(cfg.costPlus) || 0;
      if (H().modifyCost) c = H().modifyCost(s, api, uid, p, c);
      return Math.max(0, c);
    }
    // What a card costs before discounts: printed, plus the cost test for non-Heroes. The card's
    // cost coin compares against this, so a discount (Fili Fireforge) shows as a discount.
    function listCost(s, uid) {
      const d = def(s, uid);
      let c = cost(s, uid, null, true);
      if (d.type !== 'Hero' && cfg.costPlus) c += Number(cfg.costPlus) || 0;
      return c;
    }
    // Draw Phase exhaust: half the printed cost (doc 2.6 and earlier), or half the cost to play before
    // discounts (exhaustPlayCost, Rules 2.7). Discounts like Fili's never lower it (fixed Nov 30 2026).
    function exhaustValue(s, uid) { return Math.floor((cfg.exhaustPlayCost ? listCost(s, uid) : cost(s, uid, null, true)) / 2); }
    // Room for a Hero: max 4, and (Rules 2.7) only 1 copy of each Hero in your Party Zone.
    function heroRoom(s, p, uid) {
      if (heroes(s, p).length >= cfg.maxHeroes) return false;
      if (cfg.uniqueHeroes && heroes(s, p).some(h => def(s, h).id === def(s, uid).id)) return false;
      return true;
    }
    function heroRoomWhy(s, p, uid) {
      if (heroes(s, p).length >= cfg.maxHeroes) return `you already have ${cfg.maxHeroes} Heroes`;
      if (cfg.uniqueHeroes && heroes(s, p).some(h => def(s, h).id === def(s, uid).id)) return `you already have ${def(s, uid).name} in play (1 copy of each Hero)`;
      return '';
    }
    function typeLimitOk(s, p, d) {
      let lim = 1;
      if (d.type === 'Companion' && d.tribeBase === 'Beast') lim = Math.max(1, heroes(s, p).filter(u => def(s, u).tribeBase === 'Beast').length);
      if (d.isGear && H().extraGearOk && H().extraGearOk(s, api, p)) lim = 2; // Bombur Stoutaxe
      const key = d.type === 'Companion' && d.tribeBase === 'Beast' ? 'Beast' : d.type;
      return (s.flags.played[key] || 0) < lim;
    }
    function markPlayed(s, d) {
      const key = d.type === 'Companion' && d.tribeBase === 'Beast' ? 'Beast' : d.type;
      s.flags.played[key] = (s.flags.played[key] || 0) + 1;
    }
    function gearTargets(s, p, gid) {
      const gd = def(s, gid);
      return heroes(s, p).filter(h => {
        if (!alive(s, h)) return false;
        const cls = heroClass(s, h), o = s.objs[h];
        const sub = o.subclass ? def(s, o.subclass).id : null;
        if (gd.cls && gd.cls !== 'Neutral' && gd.cls !== cls && !(sub === 'runecaster' && gd.cls === 'Wizard')) return false;
        if (gd.playAs === 'Quick Action' && !canQuick(s, h)) return false;
        return true;
      });
    }
    function attackTargets(s, attacker) {
      const o = s.objs[attacker], p = o.owner, q = opp(p);
      const out = [];
      const charmed = hasCond(o, 'Charmed');
      const myEnc = s.players[p].encounter;
      const pens = myEnc && myEnc.id === 'enc-slave-pens' && aliveMonsters(s, p).length && heroClass(s, attacker) !== 'Rogue';
      if (!charmed) aliveMonsters(s, p).forEach(m => out.push(m));
      if (pens) return out;
      if (!charmed) aliveMonsters(s, q).forEach(m => out.push(m));
      if (s.turn === 1) return out; // first player's first turn: monsters only
      partyCreatures(s, q).forEach(u => {
        if (!alive(s, u)) return;
        if (H().untargetable && H().untargetable(s, api, u, attacker)) return;
        out.push(u);
      });
      if (!heroes(s, q).some(u => alive(s, u))) out.push('stash');
      return out;
    }
    // Sim test knob: monsterLootPer5Health = 2 pays 2 loot per 5 Health, rounded, for monsters
    // whose card gives a base loot Reward. Bonus Reward text (all die together, last Skeleton...) is unchanged.
    function monsterReward(m) {
      const k = Number(cfg.monsterLootPer5Health) || 0;
      if (!k || !m.reward) return m.reward;
      return Math.max(1, Math.round(m.health * k / 5));
    }
    function canCast(s, h, d) {
      const need = d.cls;
      if (!need || need === 'Neutral') return true;
      if (heroClass(s, h) === need) return true;
      if (H().castUnlock && H().castUnlock(s, api, s.objs[h].owner, need)) return true; // Ghost Girl, Turtle Sage
      const o = s.objs[h];
      return need === 'Wizard' && !!o.subclass && def(s, o.subclass).id === 'runecaster';
    }
    function canAttack(s, uid) {
      const o = s.objs[uid];
      if (!alive(s, uid)) return false;
      const d = def(s, uid);
      if (d.type === 'Companion' && !cfg.R31_companionsAttack) return false;
      if ((d.attack === null || d.attack === undefined) && !o.heroic && d.type === 'Companion') return false;
      return cfg.R31_meleeIsMain ? canMain(s, uid) : canQuick(s, uid);
    }

    function legalActions(s) {
      const A = [];
      if (s.winner) return A;
      if (s.pending) {
        s.pending.options.forEach(op => A.push({ type: 'choose', id: op.id, label: op.label }));
        return A;
      }
      const p = s.active, P = s.players[p];
      if (s.phase === 'draw') {
        A.push({ type: 'draw', mode: 'none', label: 'Just draw' });
        P.hand.forEach(u => {
          if (canStash(s, u)) A.push({ type: 'draw', mode: 'stash', uid: u, source: u, label: 'Stash, then draw' });
          A.push({ type: 'draw', mode: 'exhaust', uid: u, source: u, label: `Exhaust for ${exhaustValue(s, u)} loot, then draw` });
        });
        return A;
      }
      if (s.phase === 'dungeon') {
        if (canFlee(s, p) && (P.encDeck.length || P.heroesReward)) A.push({ type: 'dungeon', mode: 'flip', label: `Flee and flip next (lose ${cfg.fleeLoss} loot)` });
        A.push({ type: 'dungeon', mode: 'stay', label: 'Stay in this room' });
        return A;
      }
      if (s.phase === 'precombat') {
        P.hand.forEach(u => {
          const d = def(s, u);
          if (!d || !d.playable) return;
          if (d.type === 'Hero' && playsAsTrap(d) && s.flags.trapsPlaced < 1 && (s.flags.played.Trap || 0) < 1 && (!cfg.R29_trapsAtOnce || P.traps.length < cfg.R29_trapsAtOnce))
            A.push({ type: 'play', uid: u, source: u, asTrap: true, label: 'Set face down as a Trap (pay when sprung)' });
          if (!typeLimitOk(s, p, d)) return;
          const c = cost(s, u, p);
          if (c > P.loot && d.type !== 'Trap') return; // Traps are set for free and paid when sprung
          const cl = ` (${c} loot)`;
          if (d.type === 'Hero') {
            if (heroRoom(s, p, u)) A.push({ type: 'play', uid: u, source: u, label: 'Play Hero' + cl });
          } else if (d.type === 'Companion') {
            A.push({ type: 'play', uid: u, source: u, label: 'Play Companion' + cl });
          } else if (d.type === 'Heroic Class') {
            heroes(s, p).filter(h => alive(s, h) && !s.objs[h].heroic && heroClass(s, h) === d.cls)
              .forEach(h => A.push({ type: 'play', uid: u, target: h, source: u, label: `Become ${d.name} on ${nameOf(s, h)}` + cl }));
          } else if (d.type === 'Subclass') {
            heroes(s, p).filter(h => alive(s, h) && !s.objs[h].subclass && heroClass(s, h) === d.cls)
              .forEach(h => A.push({ type: 'play', uid: u, target: h, source: u, label: `Slide under ${nameOf(s, h)}` + cl }));
          } else if (d.isGear) {
            gearTargets(s, p, u).forEach(h => A.push({ type: 'play', uid: u, target: h, source: u, label: `Equip to ${nameOf(s, h)}` + cl }));
          } else if (d.type === 'Item') {
            if (d.playAs === 'Reaction') return;
            if (d.playAs === 'Quick Action') heroes(s, p).filter(h => alive(s, h) && canQuick(s, h))
              .forEach(h => A.push({ type: 'play', uid: u, target: h, source: u, label: `Use with ${nameOf(s, h)}` + cl }));
            else if (heroes(s, p).some(h => alive(s, h))) A.push({ type: 'play', uid: u, source: u, label: 'Use' + cl });
          } else if (d.type === 'Spell') {
            if (d.playAs === 'Reaction') return;
            // Spells are cast by Heroes. A class Spell needs a Hero of that class (Runecaster counts as a Wizard).
            const casters = heroes(s, p).filter(h => alive(s, h) && canCast(s, h, d) && (d.playAs !== 'Quick Action' || canQuick(s, h)) && (d.playAs !== 'Main Action' || canMain(s, h)));
            casters.forEach(h => A.push({ type: 'play', uid: u, target: h, source: u, label: `Cast with ${nameOf(s, h)}` + cl }));
          } else if (d.type === 'Trap') {
            const cap = cfg.R29_trapsAtOnce;
            if (s.flags.trapsPlaced < 1 && (!cap || P.traps.length < cap)) A.push({ type: 'play', uid: u, source: u, label: 'Set face down (free, pay when sprung)' });
          }
        });
        // Stash Actions: Equip (X) from Stash, Undead from Stash
        const undeadOk = heroes(s, p).some(h => alive(s, h) && ['Priest', 'Wizard'].includes(heroClass(s, h)));
        P.stash.forEach(u => {
          const d = def(s, u);
          if (!d || !d.playable) return;
          if (d.isGear && d.stashEquip) {
            const c = Math.max(0, cost(s, u, p) - d.stashEquip.x);
            if (c > P.loot) return;
            gearTargets(s, p, u).filter(h => !d.stashEquip.quick || canQuick(s, h))
              .forEach(h => A.push({ type: 'stashPlay', uid: u, target: h, source: u, label: `Equip (${d.stashEquip.x}) to ${nameOf(s, h)} (${c} loot)` }));
          }
          if (undeadOk && d.tribeBase === 'Undead' && (d.type === 'Hero' || d.type === 'Companion')) {
            const c = cost(s, u, p);
            if (c > P.loot) return;
            if (d.type === 'Hero' && !heroRoom(s, p, u)) return;
            A.push({ type: 'stashPlay', uid: u, source: u, label: `Play from Stash (Undead) (${c} loot)` });
          }
          // Pip Cogwhistle: Items from your Stash in your Pre-Combat Phase, like from hand (full cost)
          if (d.type === 'Item' && !(d.isGear && d.stashEquip) && H().itemsFromStash && H().itemsFromStash(s, api, p)) {
            const c = cost(s, u, p);
            if (c > P.loot) return;
            const lab = ` from Stash (Pip) (${c} loot)`;
            if (d.isGear) gearTargets(s, p, u).forEach(h => A.push({ type: 'stashPlay', mode: 'pip', uid: u, target: h, source: u, label: `Equip to ${nameOf(s, h)}` + lab }));
            else if (d.playAs === 'Reaction') return;
            else if (d.playAs === 'Quick Action') heroes(s, p).filter(h => alive(s, h) && canQuick(s, h))
              .forEach(h => A.push({ type: 'stashPlay', mode: 'pip', uid: u, target: h, source: u, label: `Use with ${nameOf(s, h)}` + lab }));
            else if (heroes(s, p).some(h => alive(s, h))) A.push({ type: 'stashPlay', mode: 'pip', uid: u, source: u, label: 'Use' + lab });
          }
        });
        // Hero abilities (Ashe Nightshade, Bonnie Big Back, Thalwen Redwood...): effects.js lists them
        if (H().abilities) H().abilities(s, api, p).forEach(x => A.push(x));
      }
      if (s.phase === 'precombat' || s.phase === 'combat') {
        P.party.forEach(u => {
          if (!canAttack(s, u)) return;
          attackTargets(s, u).forEach(t => A.push({ type: 'attack', uid: u, target: t, source: u,
            label: t === 'stash' ? `Melee ${pname(s, opp(p))}'s Stash` : `Melee ${nameOf(s, t)}` }));
        });
        if (s.phase === 'precombat') A.push({ type: 'endTurn', label: s.forced.length ? 'Go to combat (forced attacks)' : 'Skip combat, end turn' });
        else A.push({ type: 'doneAttacking', label: 'Done attacking' });
        return A;
      }
      if (s.phase === 'reaction') {
        const q = opp(p), Q = s.players[q];
        if (Q.loot >= cfg.counterattackCost) heroes(s, q).forEach(u => {
          const o = s.objs[u];
          if (!alive(s, u) || o.used.reaction || hasCond(o, 'Feared')) return;
          if (o.subclass && def(s, o.subclass).id === 'defender') return; // loses Counterattack
          const myRanged = stats(s, u).ranged;
          const tg = cfg.gap_counterOnlyAttackers ? [...new Set(s.attacks.map(a => a.uid))] : partyCreatures(s, p);
          tg.forEach(t => {
            if (!s.objs[t]) return;
            if (stats(s, t).ranged && !myRanged) return; // Ranged: no melee Counterattack
            if (H().reactionBlocked && H().reactionBlocked(s, api, t)) return;
            A.push({ type: 'counter', uid: u, target: t, source: u,
              label: `${myRanged ? 'Ranged ' : ''}Counterattack ${nameOf(s, t)} (${cfg.counterattackCost} loot)` });
          });
        });
        const cap = cfg.R29_springsPerReaction;
        const trapReactor = () => partyCreatures(s, q).find(u => alive(s, u) && !s.objs[u].used.reaction && !hasCond(s.objs[u], 'Feared'));
        if ((!cap || s.flags.springs < cap) && (!cfg.R29_springUsesReaction || trapReactor())) Q.traps.forEach(u => {
          const c = cost(s, u, q);
          if (def(s, u).type === 'Hero' && !heroRoom(s, q, u)) return; // can't spring with 4 Heroes (or a copy in play)
          if (c <= Q.loot) A.push({ type: 'spring', uid: u, source: u, label: `Spring Trap (${c} loot)` });
        });
        if (H().reactionActions) H().reactionActions(s, api, q).forEach(x => A.push(x));
        A.push({ type: 'doneReacting', label: 'Done reacting' });
        return A;
      }
      return A;
    }

    // Why a card in your hand or Stash has no move right now, in one plain sentence (shown on the
    // big card view). Added Nov 30 2026 after Mitch found Full-plate and Stash Actions "not working".
    function whyNot(s, uid) {
      const o = s.objs[uid], d = def(s, uid);
      if (!o || !d || s.winner || s.pending) return '';
      const p = o.owner, P = s.players[p], zone = zoneOf(s, uid);
      if (zone !== 'hand' && zone !== 'stash') return '';
      if (legalActions(s).some(a => a.source === uid)) return '';
      if (actor(s) !== p) return 'It is not your turn.';
      if (!d.playable) return d.blank ? 'This card has no text yet.' : `${d.type} cards can't be played in this build yet.`;
      if (s.phase === 'reaction') return 'Your opponent is reacting. Cards are played in your Pre-Combat Phase.';
      if (s.phase === 'combat') return 'Combat has started. Cards are played in your Pre-Combat Phase, before your first attack.';
      if (s.phase !== 'precombat') return 'Cards are played in your Pre-Combat Phase.';
      if (d.playAs === 'Reaction') return 'This is a Reaction: use it in your opponent\'s Reaction Phase.';
      const live = heroes(s, p).filter(h => alive(s, h));
      const clsOk = h => { const sub = s.objs[h].subclass ? def(s, s.objs[h].subclass).id : null; return !d.cls || d.cls === 'Neutral' || heroClass(s, h) === d.cls || (sub === 'runecaster' && d.cls === 'Wizard') || (d.type === 'Spell' && canCast(s, h, d)); };
      if (zone === 'stash') {
        const pip = H().itemsFromStash && H().itemsFromStash(s, api, p) && d.type === 'Item';
        const undead = d.tribeBase === 'Undead' && (d.type === 'Hero' || d.type === 'Companion');
        if (!(d.isGear && d.stashEquip) && !pip && !undead) return 'Only some cards can be played from your Stash: Gear with a Stash Action (Equip), Undead with a Priest or Wizard in play, and Items while Pip Cogwhistle is in play. This one has to wait (or be used by an effect).';
        if (undead && !live.some(h => ['Priest', 'Wizard'].includes(heroClass(s, h)))) return 'Undead can be played from your Stash only while you have a Priest or Wizard in play.';
      }
      if (zone === 'hand' && d.type !== 'Trap' && !typeLimitOk(s, p, d)) return `You already played a ${d.type === 'Companion' && d.tribeBase === 'Beast' ? 'Beast' : d.type} from your hand this turn (1 of each card type a turn).`;
      let c = cost(s, uid, p);
      if (zone === 'stash' && d.isGear && d.stashEquip) c = Math.max(0, c - d.stashEquip.x);
      if (d.type !== 'Trap' && c > P.loot) return `It costs ${c} loot and you have ${P.loot}.`;
      if (d.type === 'Hero') return heroRoomWhy(s, p, uid) ? `No room: ${heroRoomWhy(s, p, uid)}.` : '';
      if (d.type === 'Trap') return 'You already set a Trap this turn.';
      if (['Item', 'Spell', 'Heroic Class', 'Subclass'].includes(d.type) && !live.length) return 'You have no Hero in play to use it.';
      if (d.cls && d.cls !== 'Neutral' && !live.some(clsOk)) return `${d.cls} only, and you have no ${d.cls} Hero in play.`;
      if (d.type === 'Heroic Class') return `Your ${d.cls} Heroes already have a Heroic Class on them.`;
      if (d.type === 'Subclass') return `Each ${d.cls} Hero can have only 1 Subclass.`;
      const quick = d.playAs === 'Quick Action' || (zone === 'stash' && d.stashEquip && d.stashEquip.quick);
      if (quick) return `It takes a Quick Action, and every Hero who could use it has used theirs this turn (or is Slowed). Each Hero gets 1 Quick Action a turn.`;
      if (d.playAs === 'Main Action') return 'It takes a Main Action, and every Hero who could cast it has used theirs (or came in this turn).';
      return '';
    }

    // ---------- applying actions ----------
    const keyOf = G.moveKey;
    function apply(state, action) {
      const s = clone(state);
      if (action.type === 'manual') { manual(s, action); run(s); return s; }
      const legal = legalActions(s).find(a => keyOf(a) === keyOf(action));
      if (!legal) throw new Error('Illegal action: ' + JSON.stringify(action));
      doAction(s, legal);
      run(s);
      return s;
    }
    function enterCombat(s) {
      if (s.phase === 'precombat') {
        s.phase = 'combat';
        // forced attacks (Lillith's Charm)
        s.forced.filter(f => f.player === s.active).forEach(f => {
          // both must still be in a Party Zone: a Charmed Hero that was Exhausted since (Ritual Chamber) can't be forced
          if (zoneOf(s, f.uid) === 'party' && alive(s, f.uid) && zoneOf(s, f.target) === 'party' && alive(s, f.target)) {
            s.attacks.push({ uid: f.uid, target: f.target, forced: true });
            s.objs[f.uid].used.main = true;
            log(s, `${nameOf(s, f.uid)} is forced to attack ${nameOf(s, f.target)} (Charmed).`, s.active);
          }
        });
        s.forced = s.forced.filter(f => f.player !== s.active);
      }
    }
    function toReaction(s) {
      if (!s.attacks.length && !(s.spellHits || []).length && !cfg.gap_reactionWithoutAttacks) { s.phase = 'end'; s.step = 0; return; }
      s.phase = 'reaction';
      if (cfg.skipEmptyReaction && legalActions(s).length === 1) { // only "Done reacting"
        log(s, `Reaction Phase: ${pname(s, opp(s.active))} has no Reactions, so it is skipped.`, opp(s.active));
        resolveCombat(s); s.phase = 'end'; s.step = 0;
        return;
      }
      log(s, `Reaction Phase: ${pname(s, opp(s.active))} may react.`, opp(s.active));
    }
    function doAction(s, a) {
      const p = s.active, P = s.players[p];
      switch (a.type) {
        case 'choose': {
          const pd = s.pending;
          s.pending = null;
          if (pd.handler === 'pickStarter') { pickStarter(s, pd.player, a.id); return; }
          if (pd.handler === 'mulligan') { doMulligan(s, pd.player, a.id); return; }
          if (pd.handler === 'reviveHero') { reviveHero(s, pd.player, a.id); return; }
          const fn = G.handlers.choices[pd.handler];
          if (!fn) throw new Error('No choice handler ' + pd.handler);
          fn(s, api, pd.ctx, a.id, pd.player);
          return;
        }
        case 'draw': {
          if (a.mode === 'stash') stashCard(s, a.uid, 'Draw Phase');
          if (a.mode === 'exhaust') { const g = exhaustValue(s, a.uid); exhaustCard(s, a.uid, 'Draw Phase'); gainLoot(s, p, g, 'exhausted a card'); }
          draw(s, p, P.heroesReward ? 2 : 1);
          s.phase = 'dungeon';
          return;
        }
        case 'dungeon': {
          s.phase = 'precombat';
          if (a.mode === 'flip') flipEncounter(s, p);
          else log(s, `${P.name} stays in ${encDef(s, p).name}.`, p);
          return;
        }
        case 'play': return a.asTrap ? setAsTrap(s, a.uid) : playCard(s, a.uid, a.target, true);
        case 'stashPlay': return playCard(s, a.uid, a.target, false);
        case 'ability': {
          const o = s.objs[a.uid];
          if (a.kind === 'quick') o.used.quick = true;
          if (a.kind === 'main') o.used.main = true;
          if (a.kind === 'once') o.used[a.mode] = true;
          tookAction(s, a.uid, a.kind === 'once' ? 'free' : a.kind);
          H().doAbility(s, api, a, p);
          return;
        }
        case 'attack': {
          enterCombat(s);
          const o = s.objs[a.uid];
          if (cfg.R31_meleeIsMain) o.used.main = true; else o.used.quick = true;
          s.attacks.push({ uid: a.uid, target: a.target });
          const t = a.target === 'stash' ? null : s.objs[a.target];
          if (t && t.kind === 'monster' && t.owner !== p) s.flags.attackedOpp = true;
          log(s, `${nameOf(s, a.uid)} declares Main Action, Melee on ${a.target === 'stash' ? pname(s, opp(p)) + "'s Stash" : nameOf(s, a.target)}.`, p);
          tookAction(s, a.uid, cfg.R31_meleeIsMain ? 'main' : 'quick');
          if (H().whenAttacking) H().whenAttacking(s, api, a.uid, a.target);
          return;
        }
        case 'endTurn': {
          enterCombat(s);
          return toReaction(s);
        }
        case 'doneAttacking': return toReaction(s);
        case 'counter': {
          const q = opp(p);
          loseLoot(s, q, cfg.counterattackCost, 'Counterattack');
          s.objs[a.uid].used.reaction = true;
          s.counters.push({ uid: a.uid, target: a.target });
          log(s, `${nameOf(s, a.uid)} declares Counterattack on ${nameOf(s, a.target)}.`, q);
          tookAction(s, a.uid, 'reaction');
          return;
        }
        case 'spring': {
          const q = opp(p);
          loseLoot(s, q, cost(s, a.uid, q), 'Trap');
          s.flags.springs++;
          if (cfg.R29_springUsesReaction) {
            const r = partyCreatures(s, q).find(u => alive(s, u) && !s.objs[u].used.reaction && !hasCond(s.objs[u], 'Feared'));
            if (r) { s.objs[r].used.reaction = true; tookAction(s, r, 'reaction'); }
          }
          const d = def(s, a.uid);
          if (d.type === 'Hero') { // a Hero played like a Trap comes into play
            moveTo(s, a.uid, 'party'); s.objs[a.uid].entered = s.turn;
            log(s, `${pname(s, q)} springs ${d.name} into play.`, q);
            draw(s, q, 1);
            if (d.effects['On Play']) runOnPlay(s, a.uid);
            return;
          }
          const th = H().cards[d.id];
          exhaustCard(s, a.uid, 'Trap sprung');
          if (th && th.onSpring) { log(s, `${pname(s, q)} springs ${d.name}.`, q); th.onSpring(s, api, q, a.uid); }
          else log(s, `${pname(s, q)} springs ${d.name}. ${d.effects['On Play'] || ''} (resolve by hand)`, q);
          return;
        }
        case 'cardReaction': {
          const q = opp(p);
          s.objs[a.uid].used.reaction = true;
          H().doReaction(s, api, a, q);
          tookAction(s, a.uid, 'reaction');
          return;
        }
        case 'doneReacting': {
          resolveCombat(s);
          s.phase = 'end'; s.step = 0;
          return;
        }
      }
    }
    // Worm the Avarice (2.3): "You may play this card like it's a Trap card."
    function playsAsTrap(d) { return /play this card like it.s a Trap/i.test((d.effects && d.effects.Passive) || ''); }
    function setAsTrap(s, uid) {
      const p = s.active, P = s.players[p];
      s.flags.played.Trap = (s.flags.played.Trap || 0) + 1; // counts as your 1 Trap, not your Hero (R35 check)
      moveTo(s, uid, 'traps'); s.flags.trapsPlaced++;
      log(s, `${P.name} sets a Trap face down.`, p);
    }
    function playCard(s, uid, target, fromHand) {
      const p = s.active, P = s.players[p], d = def(s, uid);
      let c = cost(s, uid, p);
      if (!fromHand && d.isGear && d.stashEquip) c = Math.max(0, c - d.stashEquip.x);
      if (fromHand) markPlayed(s, d);
      if (d.type === 'Trap') c = 0; // set face down for free; the cost is paid when it springs
      if (c) loseLoot(s, p, c, d.name);
      if (d.type === 'Hero' || d.type === 'Companion') {
        moveTo(s, uid, 'party');
        s.objs[uid].entered = s.turn;
        log(s, `${P.name} plays ${d.name}${fromHand ? '' : ' from Stash'}.`, p);
        if (d.type === 'Hero') draw(s, p, 1);
        if (d.type === 'Companion' && H().companionPlayed) H().companionPlayed(s, api, p, uid);
        if (d.effects['On Play']) runOnPlay(s, uid);
        return;
      }
      if (d.type === 'Heroic Class') {
        removeFromZones(s, uid); s.objs[uid].attachedTo = target;
        const h = s.objs[target];
        h.heroic = uid; h.heroicTurn = s.turn; h.heroicDamageAtPlay = h.damage;
        log(s, `${nameOf(s, target)} becomes ${d.name} until the start of ${P.name}'s next turn.`, p);
        if (d.effects['On Play']) runOnPlay(s, uid, target);
        return;
      }
      if (d.type === 'Subclass') {
        removeFromZones(s, uid); s.objs[uid].attachedTo = target;
        s.objs[target].subclass = uid;
        log(s, `${d.name} slides under ${nameOf(s, target)}.`, p);
        if (d.effects['On Play']) runOnPlay(s, uid, target);
        return;
      }
      if (d.isGear) {
        const h = s.objs[target];
        if (d.playAs === 'Quick Action' || (!fromHand && d.stashEquip && d.stashEquip.quick)) { h.used.quick = true; tookAction(s, target, 'quick'); }
        else tookAction(s, target, 'free');
        const slot = d.tags.find(t => ['Weapon', 'Armor', 'Shield'].includes(t));
        const unlimited = H().noSlotLimit && H().noSlotLimit(s, api, target, slot);
        if (slot && !unlimited) h.gear.filter(g => def(s, g).tags.includes(slot)).forEach(g => {
          h.gear = h.gear.filter(x => x !== g);
          stashCard(s, g, `replaced by ${d.name}`);
        });
        removeFromZones(s, uid); s.objs[uid].attachedTo = target;
        h.gear.push(uid);
        log(s, `${d.name} is equipped to ${nameOf(s, target)}.`, p);
        return;
      }
      if (d.type === 'Trap') {
        moveTo(s, uid, 'traps'); s.flags.trapsPlaced++;
        log(s, `${P.name} sets a Trap face down.`, p);
        return;
      }
      // Items (non-Gear) and Spells
      if (target && d.playAs === 'Quick Action') { s.objs[target].used.quick = true; tookAction(s, target, 'quick'); }
      else if (target && d.playAs === 'Main Action') { s.objs[target].used.main = true; tookAction(s, target, 'main'); }
      else if (target) tookAction(s, target, 'free');
      log(s, `${P.name} ${d.type === 'Spell' ? 'casts' : 'uses'} ${d.name}${target ? ' with ' + nameOf(s, target) : ''}.`, p);
      removeFromZones(s, uid);
      s.players[p][cfg.gap_usedItemsExhaust ? 'exhausted' : 'stash'].push(uid);
      const h = H().cards[d.id];
      if (h && h.onUse) h.onUse(s, api, p, uid, target);
      else log(s, `Effect (resolve by hand): ${Object.values(d.effects).join(' ')}`, p);
    }
    function runOnPlay(s, uid, target) {
      const d = def(s, uid), o = s.objs[uid];
      const h = H().cards[d.id];
      if (h && h.onPlay) h.onPlay(s, api, o.owner, uid, target);
      else log(s, `On Play (resolve by hand): ${d.effects['On Play']}`, o.owner);
    }
    function attackDamage(s, a, isReaction) {
      let dmg = stats(s, a.uid).attack;
      if (H().attackBonus) dmg += H().attackBonus(s, api, a.uid, a.target, isReaction);
      return Math.max(0, dmg);
    }
    function resolveCombat(s) {
      const p = s.active, q = opp(p);
      // all damage is dealt at once: compute every hit first, then apply
      const hits = [];
      s.attacks.forEach(a => hits.push({ src: a.uid, target: a.target, dmg: Math.max(0, attackDamage(s, a, false) - (a.reduce || 0)), side: p }));
      s.counters.forEach(c => hits.push({ src: c.uid, target: c.target, dmg: attackDamage(s, c, true), side: q }));
      (s.spellHits || []).forEach(t => hits.push(Object.assign({ trap: true }, t))); // attack Spells: no Guard (non-spell only)
      (s.trapHits || []).forEach(t => hits.push(Object.assign({ trap: true }, t)));
      if (hits.length) log(s, 'Combat damage resolves.');
      hits.forEach(h => {
        if (!h.trap && !s.objs[h.src]) return;
        if (h.target === 'stash') { loseLoot(s, opp(h.side), cfg.stashHitLoss, `${nameOf(s, h.src)} hits the Stash`); return; }
        if (!s.objs[h.target]) return;
        if (!h.trap && H().beforeHit && H().beforeHit(s, api, h)) return; // handler replaced the hit
        const t = s.objs[h.target];
        if (t.dmgPool && t.dmgPool.turn === s.turn && t.dmgPool.n > 0 && h.dmg > 0) { // Tower Shield: 2 less total this turn
          const r = Math.min(t.dmgPool.n, h.dmg); t.dmgPool.n -= r; h.dmg -= r;
          log(s, `${nameOf(s, h.target)} takes ${r} less (${t.dmgPool.why}).`, t.owner);
        }
        damage(s, h.target, h.dmg, h.kind || 'combat', h.side, h.trap ? h.name : nameOf(s, h.src));
      });
      s.attacks = []; s.counters = []; s.trapHits = []; s.spellHits = [];
    }

    // ---------- manual sandbox tools (playtest only) ----------
    function manual(s, a) {
      const who = a.by === 0 || a.by === 1 ? pname(s, a.by) : 'Manual';
      if (a.op === 'loot') { const P = s.players[a.player]; P.loot = Math.max(0, P.loot + a.delta); log(s, `[manual] ${P.name} loot ${a.delta > 0 ? '+' : ''}${a.delta}. Now ${P.loot}.`, a.player); }
      if (a.op === 'damage') { const o = s.objs[a.uid]; if (!o) return; if (a.delta > 0) damage(s, a.uid, a.delta, 'lose', null, '[manual]'); else heal(s, a.uid, -a.delta); }
      if (a.op === 'armor') { const o = s.objs[a.uid]; if (!o) return; o.armorDmg = Math.max(0, (o.armorDmg || 0) - a.delta); log(s, `[manual] ${nameOf(s, a.uid)} Armor ${a.delta > 0 ? '+' : ''}${a.delta}.`, o.owner); }
      if (a.op === 'cond') {
        const o = s.objs[a.uid]; if (!o || !o.conds) return;
        if (hasCond(o, a.name)) { o.conds = o.conds.filter(c => c.name !== a.name); log(s, `[manual] ${nameOf(s, a.uid)} is no longer ${a.name}.`, o.owner); }
        else { o.conds.push({ name: a.name, until: null }); log(s, `[manual] ${nameOf(s, a.uid)} is ${a.name}.`, o.owner); }
      }
      if (a.op === 'move') {
        const o = s.objs[a.uid]; if (!o || o.kind !== 'card') return;
        // detach from host if attached
        Object.values(s.objs).forEach(h => {
          if (h.gear) h.gear = h.gear.filter(g => g !== a.uid);
          if (h.subclass === a.uid) h.subclass = null;
          if (h.heroic === a.uid) h.heroic = null;
        });
        if (zoneOf(s, a.uid) === 'party' && a.zone !== 'party') {
          const host = o; (host.gear || []).forEach(g => moveTo(s, g, 'stash'));
          if (host.subclass) moveTo(s, host.subclass, 'exhausted');
          if (host.heroic) moveTo(s, host.heroic, 'exhausted');
        }
        moveTo(s, a.uid, a.zone);
        if (a.zone === 'party') o.entered = s.turn;
        log(s, `[manual] ${nameOf(s, a.uid)} moved to ${a.zone}.`, o.owner);
      }
      if (a.op === 'draw') { draw(s, a.player, 1); }
      if (a.op === 'killMonster') { const o = s.objs[a.uid]; if (o) damage(s, a.uid, 999, 'lose', a.player, '[manual]'); }
    }

    // ---------- End Phase preview ----------
    // Runs the rest of the turn on a copy, as if nobody reacts, and reports what changes.
    // Same seed, so with no Reactions the real End Phase plays out exactly like this.
    function previewEnd(state) {
      if (!state || state.winner || state.pending || !['precombat', 'combat'].includes(state.phase)) return null;
      const s = clone(state); s.log = [];
      const p = s.active;
      enterCombat(s);
      const snap = {}, conds0 = {};
      [0, 1].forEach(q => partyCreatures(s, q).forEach(u => { snap[u] = health(s, u); conds0[u] = (s.objs[u].conds || []).map(c => JSON.stringify(c)); }));
      const loot0 = s.players.map(P => P.loot);
      resolveCombat(s);
      const afterCombat = {};
      Object.keys(snap).forEach(u => { afterCombat[u] = s.objs[u] ? health(s, u) : 0; });
      s.phase = 'end'; s.step = 0;
      let stopped = null, stoppedBy = null;
      for (const step of ['encOwn', 'encOpp', 'rewards', 'deaths', 'guild']) {
        try { endStep(s, step); } catch (e) { stopped = 'error'; break; }
        if (s.pending) { stopped = s.pending.prompt; stoppedBy = s.pending.player; break; }
        if (s.winner) break;
      }
      const hits = [];
      Object.keys(snap).forEach(u => {
        const o = state.objs[u];
        const inParty = s.objs[u] && s.players[o.owner].party.includes(u);
        const hpNow = inParty ? health(s, u) : 0;
        const encTook = afterCombat[u] - hpNow; // damage after combat (Encounters and other End Phase effects)
        const combatTook = snap[u] - afterCombat[u];
        const newConds = inParty ? (s.objs[u].conds || []).filter(c => !conds0[u].includes(JSON.stringify(c))).map(c => c.name) : []; // new or renewed
        if (!inParty || encTook > 0 || hpNow <= 0 || newConds.length) hits.push({ uid: u, owner: o.owner, name: nameOf(state, u),
          took: encTook, combat: combatTook, left: Math.max(0, hpNow), dies: !inParty || hpNow <= 0, conds: newConds });
      });
      const loot = s.players.map((P, q) => P.loot - loot0[q]);
      const wins = s.players[p].loot >= cfg.winLoot;
      return { hits, loot, lootNow: s.players.map(P => P.loot), wins, stopped, stoppedBy, lines: s.log.map(l => l.text) };
    }

    const api = { enterCombat, db, cfg, rand, randInt, pick, shuffle, log, logPrivate, obj, def, nameOf, pname, newObj, creatureInit, gainLoot, loseLoot,
      stealLoot, moveTo, removeFromZones, draw, stashCard, exhaustCard, isHero, partyCreatures, heroes, heroClass, hasCond, addCond,
      untilEndOfThisTurn, untilStartOfNext, untilEndOfNext, stats, health, armorNow, alive, damage, heal, monstersOf,
      aliveMonsters, encDef, flipEncounter, ask, opp, zoneOf, cost, actor, canQuick, canMain, canStash, heroRoom, heroRoomWhy,
      listCost, exhaustValue, gearTargets, canCast, isCreatureDef: d => isCreatureDef(d), tookAction, playCard };

    return { cfg, db, newGame, legalActions, apply, actor, api, previewEnd, whyNot, listCost: (s, u) => listCost(s, u), stats: (s, u) => stats(s, u), statParts: (s, u) => statParts(s, u),
      health: (s, u) => health(s, u), armorNow: (s, u) => armorNow(s, u), alive: (s, u) => alive(s, u),
      def: (s, u) => def(s, u), nameOf: (s, u) => nameOf(s, u), zoneOf: (s, u) => zoneOf(s, u),
      canFlee: (s, p) => canFlee(s, p), aliveMonsters: (s, p) => aliveMonsters(s, p), encDef: (s, p) => encDef(s, p) };
  };
})(globalThis.Greed = globalThis.Greed || {});
