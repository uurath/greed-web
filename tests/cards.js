// Rules checks for the placeholder cards, card Reactions (Guard, Hide, Gutsmack, Werebat),
// class Spells, Traps and the End Phase preview. Each test builds a small board by hand.
// Run: node tests/cards.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
['csv', 'data', 'config', 'engine', 'effects'].forEach(f => require(path.join(root, 'src', f + '.js')));
const G = globalThis.Greed;
const rd = f => fs.readFileSync(path.join(root, 'data', f), 'utf8');
const db = G.loadData({ cards: rd('cards.csv'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });
// startingHeroes 4 puts the listed starters straight into play, so each test controls the board.
// The Proposed 2.4 switches go back to the 2.3 rules here (these are card checks); they have their own checks below.
const OLD = { startingHeroes: 4, costPlus: 0, skipEmptyReaction: false, lastHeroRevive: false, roomsBeforeDraw: false, winLoot: 50, guildPerHeroes: 0, roomNewAfterDraw: false };
const e = G.createEngine(db, OLD);
const MIDS = ['enc-ambush-at-the-inn', 'enc-local-graveyard', 'enc-watch-house-on-fire', 'enc-the-dark-gates',
  'enc-castle-courtyard', 'enc-madman-s-pathway', 'enc-oozing-hallway', 'enc-slave-pens'];
const FILLER = Array(30).fill('helmet');

let fails = 0, passes = 0;
function check(name, ok, info) {
  if (ok) { passes++; console.log('ok  ', name); } else { fails++; console.log('FAIL', name, info === undefined ? '' : JSON.stringify(info)); }
}
function game(start0, start1, extra0, extra1) {
  const deck = (start, extra) => ({ start, main: (extra || []).concat(FILLER).slice(0, 36), ch1: 'enc-stockade', mids: MIDS, boss: 'enc-zayvrot-the-red-death' });
  let s = e.newGame({ seed: 7, decks: [deck(start0, extra0), deck(start1, extra1)], first: 0 });
  // to Player 1's second turn (turn 3), so attacks on Heroes are allowed, then wipe damage
  let guard = 0;
  while (!(s.turn === 3 && s.phase === 'precombat' && s.active === 0 && !s.pending) && guard++ < 60) {
    const A = e.legalActions(s);
    s = e.apply(s, A.find(a => a.type === 'dungeon' && a.mode === 'stay') || A.find(a => a.type === 'draw' && a.mode === 'none') ||
      A.find(a => a.type === 'endTurn') || A.find(a => a.type === 'doneReacting') || A[0]);
  }
  Object.values(s.objs).forEach(o => { if (o.conds) { o.damage = 0; o.armorDmg = 0; o.conds = []; } });
  s.players.forEach(P => { P.loot = 20; });
  return s;
}
const uidOf = (s, p, id, zone) => s.players[p][zone || 'party'].find(u => s.objs[u].id === id);
function toHand(s, p, id) { const P = s.players[p]; const u = P.hand.find(x => s.objs[x].id === id) || P.deck.find(x => s.objs[x].id === id); P.deck = P.deck.filter(x => x !== u); if (!P.hand.includes(u)) P.hand.push(u); return u; }
function fromAnywhere(s, p, id) { const P = s.players[p]; const u = P.deck.concat(P.hand).find(x => s.objs[x].id === id); P.deck = P.deck.filter(x => x !== u); P.hand = P.hand.filter(x => x !== u); return u; }
function equip(s, p, heroId, gearId) { const g = fromAnywhere(s, p, gearId); const h = uidOf(s, p, heroId); s.objs[h].gear.push(g); s.objs[g].attachedTo = h; return g; }
const find = (s, pred) => e.legalActions(s).find(pred);
const hp = (s, u) => e.health(s, u);
// combat damage a creature took in the last resolution, read from the log (Armor refreshes at the next Start Phase)
function tookCombat(s, u) { const n = e.nameOf(s, u); const l = [...s.log].reverse().find(x => x.text.startsWith(n + ' takes ') && x.text.includes('combat damage')); const m = l && l.text.match(/takes (\d+) combat/); return m ? +m[1] : 0; }
function attack(s, att, tgt) { return e.apply(s, find(s, a => a.type === 'attack' && a.uid === att && a.target === tgt)); }
function toReaction(s) { return e.apply(s, find(s, a => a.type === 'doneAttacking')); }
const done = s => e.apply(s, find(s, a => a.type === 'doneReacting'));
// Pick an option. A prompt with only one option is answered automatically, so then there is nothing to pick.
function choose(s, id) { const a = find(s, x => x.type === 'choose' && x.id === id); return a ? e.apply(s, a) : s; }
// No monsters in the way: clear both rooms so End Phase only does what the test sets up.
function clearRooms(s) { [0, 1].forEach(p => { const en = s.players[p].encounter; if (en) en.monsters.forEach(m => { s.objs[m].dead = true; }); }); return s; }

// ---- Guard (Buckler): a Hero takes the hit meant for another
{
  let s = game(['gutsmack', 'rix-the-ready'], ['bonnie-big-back', 'fili-fireforge'], [], ['buckler']);
  clearRooms(s);
  equip(s, 1, 'fili-fireforge', 'buckler');
  const gut = uidOf(s, 0, 'gutsmack'), bon = uidOf(s, 1, 'bonnie-big-back'), fili = uidOf(s, 1, 'fili-fireforge');
  s = toReaction(attack(s, gut, bon));
  const g = find(s, a => a.type === 'cardReaction' && a.mode === 'buckler');
  check('Guard: Buckler offers to take the hit', !!g, e.legalActions(s).map(a => a.label));
  s = done(e.apply(s, g));
  check('Guard: the guarded Hero takes no damage', tookCombat(s, bon) === 0);
  check('Guard: the Guard Hero takes the 3 damage hit', tookCombat(s, fili) === 3, tookCombat(s, fili));
}
// ---- Guard is off while Disarmed
{
  let s = game(['gutsmack', 'rix-the-ready'], ['bonnie-big-back', 'fili-fireforge'], [], ['buckler']);
  clearRooms(s);
  equip(s, 1, 'fili-fireforge', 'buckler');
  s.objs[uidOf(s, 1, 'fili-fireforge')].conds.push({ name: 'Disarmed', until: null });
  s = toReaction(attack(s, uidOf(s, 0, 'gutsmack'), uidOf(s, 1, 'bonnie-big-back')));
  check('Guard: not offered while Disarmed', !find(s, a => a.type === 'cardReaction'));
}
// ---- Hide: 2 less from one attack
{
  let s = game(['bonnie-big-back', 'rix-the-ready'], ['gutsmack', 'fili-fireforge'], [], ['hide']);
  clearRooms(s);
  equip(s, 1, 'gutsmack', 'hide');
  const bon = uidOf(s, 0, 'bonnie-big-back'), gut = uidOf(s, 1, 'gutsmack');
  s = toReaction(attack(s, bon, gut));
  s = done(e.apply(s, find(s, a => a.type === 'cardReaction' && a.mode === 'hide')));
  const took = tookCombat(s, gut);
  check('Hide: 5 Attack hit deals 3', took === 3, { took });
}
// ---- Tower Shield: Guard, then 2 less total this turn
{
  let s = game(['bonnie-big-back', 'rix-the-ready'], ['gutsmack', 'fili-fireforge'], [], ['tower-shield']);
  clearRooms(s);
  equip(s, 1, 'gutsmack', 'tower-shield');
  const bon = uidOf(s, 0, 'bonnie-big-back'), gut = uidOf(s, 1, 'gutsmack'), fili = uidOf(s, 1, 'fili-fireforge');
  s = toReaction(attack(s, bon, fili));
  s = done(e.apply(s, find(s, a => a.type === 'cardReaction' && a.mode === 'tower-shield')));
  const took = tookCombat(s, gut);
  check('Tower Shield: Gutsmack takes Bonnie\'s 5 as 3', took === 3, { took });
}
// ---- Gutsmack: send a hit to an undead creature
{
  let s = game(['bonnie-big-back', 'rix-the-ready'], ['gutsmack', 'fili-fireforge'], [], ['zombie']);
  clearRooms(s);
  const P = s.players[1]; const z = fromAnywhere(s, 1, 'zombie'); P.party.push(z);
  e.api.creatureInit(s.objs[z]); s.objs[z].entered = 0;
  const bon = uidOf(s, 0, 'bonnie-big-back'), fili = uidOf(s, 1, 'fili-fireforge');
  s = toReaction(attack(s, bon, fili));
  const r = find(s, a => a.type === 'cardReaction' && a.mode === 'gutsmack' && a.id === z);
  check('Gutsmack: can send the hit to the Zombie', !!r);
  const filiHp = hp(s, fili);
  s = done(e.apply(s, r));
  check('Gutsmack: Fili untouched, Zombie takes the hit', hp(s, fili) === filiHp && s.objs[z].damage > 0);
}
// ---- Werebat: Counterattacks can't target it (simplified text)
{
  let s = game(['werebat', 'rix-the-ready'], ['gutsmack', 'fili-fireforge']);
  clearRooms(s);
  const wb = uidOf(s, 0, 'werebat');
  s = toReaction(attack(s, wb, uidOf(s, 1, 'gutsmack')));
  check('Werebat: no Counterattack can target it', !find(s, a => a.type === 'counter' && a.target === wb));
}
// ---- Rusty Bear Trap: 3 damage to an attacker when damage lands
{
  let s = game(['bonnie-big-back', 'rix-the-ready'], ['gutsmack', 'fili-fireforge'], [], ['rusty-bear-trap']);
  clearRooms(s);
  const P = s.players[1]; const t = fromAnywhere(s, 1, 'rusty-bear-trap'); P.traps.push(t);
  const bon = uidOf(s, 0, 'bonnie-big-back');
  s = toReaction(attack(s, bon, uidOf(s, 1, 'gutsmack')));
  const loot = s.players[1].loot;
  s = e.apply(s, find(s, a => a.type === 'spring' && a.uid === t));
  check('Trap: springing costs 2 loot', s.players[1].loot === loot - 2);
  s = choose(s, bon);
  const before = e.armorNow(s, bon) + hp(s, bon);
  s = done(s);
  check('Trap: Bonnie takes 3', before - (e.armorNow(s, bon) + hp(s, bon)) === 3);
}
// ---- Spells: class Heroes only, Fireball through Armor, Phoenix +1
{
  let s = game(['gutsmack', 'rix-the-ready'], ['bonnie-big-back', 'fili-fireforge'], ['fireball']);
  toHand(s, 0, 'fireball');
  check('Fireball: Warriors can\'t cast it', !find(s, a => a.type === 'play' && e.def(s, a.uid).id === 'fireball'));
}
{
  let s = game(['phoenix', 'rix-the-ready'], ['bonnie-big-back', 'fili-fireforge'], ['fireball']);
  clearRooms(s);
  const fb = toHand(s, 0, 'fireball');
  const ph = uidOf(s, 0, 'phoenix'), fili = uidOf(s, 1, 'fili-fireforge');
  const cast = find(s, a => a.type === 'play' && a.uid === fb && a.target === ph);
  check('Fireball: Phoenix can cast it', !!cast);
  s = e.apply(s, cast);
  check('Fireball: uses Phoenix\'s Quick Action', s.objs[ph].used.quick === true);
  const arm = e.armorNow(s, fili), h0 = hp(s, fili);
  s = choose(s, fili);
  check('Fireball: starts the Combat Phase, no damage yet', s.phase === 'combat' && hp(s, fili) === h0);
  s = toReaction(s);
  check('Fireball: the defender gets a Reaction Phase', s.phase === 'reaction');
  s = done(s);
  check('Fireball: 4 magic damage with Phoenix, through Armor, after Reactions', h0 - hp(s, fili) === 4 && e.armorNow(s, fili) === arm, { took: h0 - hp(s, fili) });
}
{
  let s = game(['rix-the-ready', 'bonnie-big-back'], ['fili-fireforge', 'gutsmack'], ['heal']);
  s.players[0].party = s.players[0].party; // Warriors: no Priest
  const h = toHand(s, 0, 'heal');
  check('Heal: needs a Priest', !find(s, a => a.type === 'play' && a.uid === h));
}
{
  let s = game(['old-tombtongue', 'rix-the-ready'], ['bonnie-big-back', 'fili-fireforge'], ['heal']);
  const h = toHand(s, 0, 'heal'); const rix = uidOf(s, 0, 'rix-the-ready');
  s.objs[rix].damage = 6;
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === h));
  s = choose(s, rix);
  check('Heal: removes 4 damage', s.objs[rix].damage === 2);
}
{
  let s = game(['ashe-nightshade', 'rix-the-ready'], ['bonnie-big-back', 'fili-fireforge'], ['poison-strikes']);
  const ps = toHand(s, 0, 'poison-strikes'); const bon = uidOf(s, 1, 'bonnie-big-back');
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === ps));
  s = choose(s, bon);
  check('Poison Strikes: Bonnie is Poisoned', s.objs[bon].conds.some(c => c.name === 'Poisoned'));
}
// ---- Companions: Lynx Medic heals on play, Zombie plays from Stash with a Priest
{
  let s = game(['old-tombtongue', 'rix-the-ready'], ['bonnie-big-back', 'fili-fireforge'], ['lynx-medic', 'zombie']);
  const lynx = toHand(s, 0, 'lynx-medic'); const rix = uidOf(s, 0, 'rix-the-ready');
  s.objs[rix].damage = 5;
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === lynx));
  s = choose(s, rix);
  check('Lynx Medic: heals 3 on play', s.objs[rix].damage === 2);
  const P = s.players[0]; const z = fromAnywhere(s, 0, 'zombie'); P.stash.push(z);
  check('Zombie: playable from Stash with a Priest', !!find(s, a => a.type === 'stashPlay' && a.uid === z));
}
// ---- Playtest fixes (Nov 29 2026)
{ // Traps: setting one from hand is free, even with less loot than its cost. It's paid when sprung.
  let s = game(['bonnie-big-back', 'rix-the-ready'], ['gutsmack', 'fili-fireforge'], ['rusty-bear-trap']);
  const t = toHand(s, 0, 'rusty-bear-trap');
  s.players[0].loot = 1;
  const set = find(s, a => a.type === 'play' && a.uid === t);
  check('Trap: can be set with 1 loot', !!set);
  s = e.apply(s, set);
  check('Trap: setting it costs nothing', s.players[0].loot === 1 && s.players[0].traps.includes(t), s.players[0].loot);
}
{ // Fireball on the first player's first turn: monsters only. Same-name targets get told apart.
  const deck = (start, extra) => ({ start, main: (extra || []).concat(FILLER).slice(0, 36), ch1: 'enc-stockade', mids: MIDS, boss: 'enc-zayvrot-the-red-death' });
  let s = e.newGame({ seed: 7, decks: [deck(['phoenix', 'rix-the-ready'], ['fireball']), deck(['bonnie-big-back', 'fili-fireforge'])], first: 0 });
  let guard = 0;
  while (!(s.phase === 'precombat' && !s.pending) && guard++ < 20) { const A = e.legalActions(s); s = e.apply(s, A.find(a => a.type === 'dungeon' && a.mode === 'stay') || A[0]); }
  const fb = toHand(s, 0, 'fireball'), ph = uidOf(s, 0, 'phoenix');
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === fb && a.target === ph));
  const opts = s.pending ? s.pending.options : [];
  check('Fireball turn 1: only monsters can be targeted', opts.length > 0 && opts.every(o => s.objs[o.id].kind === 'monster'), opts.map(o => o.label));
  check('Same-name targets have different labels', new Set(opts.map(o => o.label)).size === opts.length, opts.map(o => o.label));
}
{ // A prompt with only a "No" button is answered for you (Rix the Ready with an empty Stash)
  let s = game(['bonnie-big-back'], ['gutsmack', 'fili-fireforge'], ['rix-the-ready']);
  s.players[0].stash = [];
  const r = toHand(s, 0, 'rix-the-ready');
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === r));
  check('One-option prompt: Rix with an empty Stash doesn\'t stop to ask', !s.pending && s.players[0].party.includes(r), s.pending && s.pending.prompt);
}
// ---- End Phase preview matches what really happens when nobody reacts
{
  let agree = 0, total = 0;
  const rnd = (() => { let r = 3; return () => { r = (r * 1103515245 + 12345) % 2147483648; return r / 2147483648; }; })();
  require(path.join(root, 'src', 'bot.js'));
  const e2 = G.createEngine(db, {});
  for (let g = 0; g < 40; g++) {
    let s = e2.newGame({ seed: 900 + g });
    let n = 0;
    while (!s.winner && n++ < 3000) {
      if (s.phase === 'precombat' && !s.pending && total < 400) {
        const pv = e2.previewEnd(s);
        const end = e2.legalActions(s).find(a => a.type === 'endTurn');
        let t = e2.apply(s, end);
        let guard = 0;
        while (t.phase === 'reaction' && guard++ < 5) t = e2.apply(t, e2.legalActions(t).find(a => a.type === 'doneReacting'));
        if (pv && !t.pending && !pv.stopped) {
          total++;
          // the next player's Start Phase also runs: +1 loot, plus Guild loot (Proposed 2.4, 1 per 2 Guild Heroes)
          const startGain = q => 1 + Math.floor(t.players[q].party.filter(u => { const d = e2.def(t, u); return d && d.type === 'Hero' && d.tribeBase === 'Guild'; }).length / 2);
          const lootSame = [0, 1].every(q => t.players[q].loot - s.players[q].loot === pv.loot[q] + (t.turn > s.turn && t.active === q && !t.winner ? startGain(q) : 0));
          if (lootSame) agree++; else if (process.env.DEBUG) console.log('mismatch', g, s.turn, pv.loot, [0,1].map(q => t.players[q].loot - s.players[q].loot), t.log.slice(-25).map(l => l.text));
        }
      }
      s = e2.apply(s, G.randomBot(e2, s, rnd));
    }
  }
  check(`End Phase preview: loot matches the real End Phase (${agree}/${total})`, total > 50 && agree === total, { agree, total });
}
// ---------- mulligan (Proposed 2.4, Pokemon style) ----------
{
  // 1 Hero to pick + 1 more Hero buried in 38 filler: most opening hands have no Hero
  const mk = (cfg) => G.createEngine(db, Object.assign({ startingHeroes: 1 }, cfg));
  const deck = () => ({ start: ['gutsmack', 'fili-fireforge', 'helmet', 'helmet'], main: Array(36).fill('helmet'), ch1: 'enc-stockade', mids: MIDS, boss: 'enc-zayvrot-the-red-death' });
  const isHero = (en, s, u) => en.def(s, u).type === 'Hero';
  const setup = (en, seed, pick) => { // each player picks Gutsmack, then answer mulligans with `pick`
    let s = en.newGame({ seed, decks: [deck(), deck()], first: 0 });
    let guard = 0;
    while (s.phase === 'setup' && guard++ < 200) {
      const A = en.legalActions(s);
      const a = s.pending.handler === 'pickStarter' ? A.find(x => en.def(s, x.id).id === 'gutsmack') : pick(A);
      s = en.apply(s, a);
    }
    return s;
  };
  const on = mk({}), off = mk({ mulligan: false });
  let forced = 0, games = 0, bonusOk = true, heroOk = true, logOk = true;
  for (let seed = 1; seed <= 40; seed++) {
    const s = setup(on, seed, A => A.find(a => a.id === 'mulligan') || A[0]);
    games++;
    const m = s.setup.mull;
    if (m[0] + m[1]) forced++;
    s.players.forEach((P, p) => { if (!P.hand.concat(P.deck).some(u => isHero(on, s, u))) return; if (!P.hand.some(u => isHero(on, s, u)) && P.deck.some(u => isHero(on, s, u))) heroOk = false; });
    // first player skips the turn-1 draw, so hand = 7 + extra for both at turn 1
    const extra = [m[1], m[0]]; // every mulligan gives the opponent 1 card (Jacob, Nov 29 2026)
    if (s.players.some((P, p) => P.hand.length !== 7 + extra[p])) bonusOk = false;
    if ((m[0] || m[1]) && !s.log.some(l => /mulligans and reveals/.test(l.text))) logOk = false;
  }
  check(`Mulligan: some opening hands mulligan (${forced} of ${games} games)`, forced > 5, forced);
  check('Mulligan: nobody starts turn 1 without a Hero in hand while their deck still has one', heroOk);
  check('Mulligan: the opponent starts with 1 extra card per mulligan taken', bonusOk);
  check('Mulligan: the log shows the revealed hand', logOk);
  // off = the old setup, card for card
  const a = setup(off, 5, A => A[0]), b = mk({ mulligan: false, mulliganByChoice: true });
  check('Mulligan off: no mulligan prompts and 7 cards each', a.players.every(P => P.hand.length === 7) && !a.log.some(l => /mulligan/i.test(l.text)));
  let sd = 1, noM = null;
  for (; sd <= 40; sd++) { noM = setup(on, sd, A => A[0]); if (!noM.setup.mull[0] && !noM.setup.mull[1]) break; }
  const same = setup(off, sd, A => A[0]);
  if (sd <= 40) check('Mulligan on, no mulligan needed: same game as with it off', JSON.stringify(noM.players.map(P => P.hand)) === JSON.stringify(same.players.map(P => P.hand)) && noM.rng === same.rng);
  // by choice: a hand with a Hero may still mulligan once
  const ch = mk({ mulliganByChoice: true });
  let s = ch.newGame({ seed: 11, decks: [deck(), deck()], first: 0 });
  let sawChoice = false, guard = 0;
  while (s.phase === 'setup' && guard++ < 200) {
    const A = ch.legalActions(s);
    if (s.pending.handler === 'mulligan' && !s.pending.ctx.forced) { sawChoice = true; check('Mulligan by choice: Keep and Mulligan offered', A.length === 2 && A[0].id === 'keep'); }
    s = ch.apply(s, s.pending.handler === 'pickStarter' ? A.find(x => ch.def(s, x.id).id === 'gutsmack') : (A.find(x => x.id === 'keep') || A[0]));
  }
  check('Mulligan by choice: offered when a hand has a Hero', sawChoice);
  // on by default (Jacob, Nov 29 2026): one by-choice mulligan, and the opponent still gets the extra card
  check('Mulligan by choice: on by default', on.cfg.mulliganByChoice === true);
  let okOnce = true, okExtra = true, took = 0;
  for (let seed = 1; seed <= 40; seed++) {
    let t = on.newGame({ seed, decks: [deck(), deck()], first: 0 }), offers = [0, 0], chose = [false, false], g = 0;
    while (t.phase === 'setup' && g++ < 200) {
      const A = on.legalActions(t), pd = t.pending;
      let a;
      if (pd.handler === 'pickStarter') a = A.find(x => on.def(t, x.id).id === 'gutsmack');
      else if (!pd.ctx.forced) { offers[pd.player]++; a = A.find(x => x.id === 'mulligan'); chose[pd.player] = true; }
      else a = A[0];
      t = on.apply(t, a);
    }
    if (offers.some(n => n > 1)) okOnce = false;
    if (chose[0] || chose[1]) took++;
    const m = t.setup.mull;
    if (t.players.some((P, p) => P.hand.length !== 7 + m[1 - p])) okExtra = false;
  }
  check(`Mulligan by choice: offered at most once per player (${took} of 40 games took one)`, okOnce && took > 5);
  check('Mulligan by choice: the opponent draws 1 extra card for it', okExtra);
}
// ---------- Proposed 2.4, round 2 (Jacob, Nov 29 2026) ----------
{
  const NEW = G.createEngine(db, { startingHeroes: 4 });
  const deck = () => ({ start: ['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'], main: FILLER.concat(['helmet', 'helmet', 'helmet', 'helmet', 'helmet', 'helmet']).slice(0, 36), ch1: 'enc-stockade', mids: MIDS, boss: 'enc-zayvrot-the-red-death' });
  let s = NEW.newGame({ seed: 3, decks: [deck(), deck()], first: 0 });
  const L = s.log.map(l => l.text);
  const flipAt = L.findIndex(x => / flips Stockade/.test(x)), drawAt = L.findIndex(x => /'s party:/.test(x));
  check('Rooms flip before the opening draw', flipAt >= 0 && drawAt > flipAt, { flipAt, drawAt });
  const OLDE = G.createEngine(db, OLD);
  const s2 = OLDE.newGame({ seed: 3, decks: [deck(), deck()], first: 0 });
  const L2 = s2.log.map(l => l.text);
  check('Rooms flip after the draw with the switch off (2.3)', L2.findIndex(x => / flips Stockade/.test(x)) > L2.findIndex(x => /'s party:/.test(x)));
  check('75 loot to win by default', NEW.cfg.winLoot === 75);
  // costs: +1 to play, Heroes unchanged, exhaust pays half the printed cost
  const P = s.players[0];
  const helm = P.hand.concat(P.deck).find(u => s.objs[u].id === 'helmet');
  check('Cards cost 1 more to play', NEW.api.cost(s, helm, 0) === OLDE.api.cost(s, helm, 0) + 1, [NEW.api.cost(s, helm, 0), OLDE.api.cost(s, helm, 0)]);
  check('Heroes cost the same', NEW.api.cost(s, P.party[0], 0) === OLDE.api.cost(s, P.party[0], 0));
  // revive: kill all of Player 1's Heroes in the End Phase and pay to keep one
  s = game(['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'], ['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back']);
  const RE = G.createEngine(db, Object.assign({}, OLD, { lastHeroRevive: true, reviveCost: 3 }));
  s.players[0].party.forEach(u => { s.objs[u].damage = 99; });
  s = RE.apply(s, RE.legalActions(s).find(a => a.type === 'endTurn'));
  const pr = s.pending;
  check('Last Hero: the owner is asked to pay to save one', pr && pr.handler === 'reviveHero' && pr.player === 0 && pr.options.length === 5, pr && pr.options.map(o => o.label));
  const before = s.players[0].loot, target = pr.options[1].id;
  s = RE.apply(s, { type: 'choose', id: target });
  const alive = s.players[0].party.filter(u => RE.alive(s, u));
  check('Last Hero: one Hero is saved at half Health, the rest die, 3 loot paid', alive.length === 1 && alive[0] === target && RE.health(s, target) === 5 && before - s.players[0].loot >= 3, { alive: alive.length, hp: RE.health(s, target), paid: before - s.players[0].loot });
  // not asked while another Hero survives
  s = game(['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'], ['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back']);
  s.objs[s.players[0].party[0]].damage = 99;
  s = RE.apply(s, RE.legalActions(s).find(a => a.type === 'endTurn'));
  check('Last Hero: no offer while another Hero lives', !s.pending || s.pending.handler !== 'reviveHero');
  // skip an empty Reaction Phase: defender broke with no Traps and no Reaction cards
  const SK = G.createEngine(db, Object.assign({}, OLD, { skipEmptyReaction: true }));
  s = game(['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'], ['rix-the-ready', 'bonnie-big-back', 'morwen', 'phoenix']);
  s.players[1].loot = 1; s.players[1].hand = []; s.players[1].traps = [];
  const atk = SK.legalActions(s).find(a => a.type === 'attack' && s.objs[a.target] && s.objs[a.target].owner === 1);
  s = SK.apply(s, atk); s = SK.apply(s, SK.legalActions(s).find(a => a.type === 'doneAttacking'));
  check('Reaction Phase is skipped when the defender has nothing to react with', s.phase !== 'reaction' && s.log.some(l => /has no Reactions, so it is skipped/.test(l.text)), s.phase);
  s = game(['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'], ['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back']);
  s = SK.apply(s, SK.legalActions(s).find(a => a.type === 'attack' && s.objs[a.target] && s.objs[a.target].owner === 1));
  s = SK.apply(s, SK.legalActions(s).find(a => a.type === 'doneAttacking'));
  check('Reaction Phase still happens when the defender can Counterattack', s.phase === 'reaction');
}

// ---------- Proposed 2.4, from Mitch (Nov 29 2026): room timing and the Guild hotfix ----------
{
  // Step a game with a plain policy: stay in rooms, draw without stashing, end turns.
  const step = (en, s) => { const A = en.legalActions(s); return en.apply(s, A.find(a => a.type === 'dungeon' && a.mode === 'stay') || A.find(a => a.type === 'draw' && a.mode === 'none') || A.find(a => a.type === 'endTurn') || A.find(a => a.type === 'doneReacting') || A[0]); };
  const deck = (start, ch1, extra) => ({ start, main: (extra || []).concat(['footmen', 'footmen', 'footmen']).concat(FILLER).concat(Array(6).fill('helmet')).slice(0, 36), ch1, mids: MIDS, boss: 'enc-zayvrot-the-red-death' });
  const ROOM = G.createEngine(db, { startingHeroes: 4 });
  let s = ROOM.newGame({ seed: 5, decks: [deck(['gutsmack', 'rix-the-ready'], 'enc-stockade'), deck(['gutsmack', 'rix-the-ready'], 'enc-stockade')], first: 0 });
  let L = s.log.map(l => l.text);
  const party0 = L.findIndex(x => /'s party:/.test(x)), wait0 = L.findIndex(x => /New Encounter waits for Player 1's 1st turn/.test(x));
  check('Room timing: Stockade flips at setup, its New Encounter waits (nothing looked at before the opening hand)', wait0 >= 0 && wait0 < party0 && L.findIndex(x => /^Looks at/.test(x)) > L.indexOf('--- Turn 1: Player 1 ---'), L.slice(0, 12));
  while (!(s.turn === 2 && s.phase === 'precombat') && s.turn < 4) s = step(ROOM, s);
  L = s.log.map(l => l.text);
  const t1 = L.indexOf('--- Turn 1: Player 1 ---'), t2 = L.indexOf('--- Turn 2: Player 2 ---');
  const look1 = L.findIndex(x => /^Looks at/.test(x)), look2 = L.findIndex((x, i) => i > look1 && /^Looks at/.test(x));
  const draw2 = L.findIndex((x, i) => i > t2 && x === 'Player 2 draws 1 card.');
  check('Room timing: Player 1 looks at the top 3 on turn 1 (the first player has no Draw Phase)', t1 >= 0 && look1 > t1 && look1 < t2, { t1, look1, t2 });
  check('Room timing: Player 2 looks at the top 3 on turn 2, right after their Draw Phase', draw2 > t2 && look2 > draw2, { t2, draw2, look2 });
  check('Room timing: Stockade still works (Companions stashed)', s.players.every(P => P.stash.some(u => s.objs[u].id === 'footmen')) || L.some(x => /is stashed \(Companion\)/.test(x)));
  const ROOM0 = G.createEngine(db, { startingHeroes: 4, roomNewAfterDraw: false });
  const s0 = ROOM0.newGame({ seed: 5, decks: [deck(['gutsmack'], 'enc-stockade'), deck(['gutsmack'], 'enc-stockade')], first: 0 });
  const L0 = s0.log.map(l => l.text);
  check('Room timing off: the look happens at setup, before the opening hand', L0.findIndex(x => /^Looks at/.test(x)) >= 0 && L0.findIndex(x => /^Looks at/.test(x)) < L0.findIndex(x => /'s party:/.test(x)));

  // Guild: count the Start Phase loot on Player 1's 2nd turn (turn 3)
  const guildGain = (cfg, start, extra) => {
    const en = G.createEngine(db, Object.assign({ startingHeroes: 4, roomsBeforeDraw: false }, cfg));
    let t = en.newGame({ seed: 9, decks: [deck(start, 'enc-stockade', extra), deck(['gutsmack'], 'enc-stockade')], first: 0 });
    while (t.turn < 3 && !t.winner) t = step(en, t);
    while (!(t.turn === 3 && t.phase === 'precombat') && !t.winner) t = step(en, t);
    const lines = t.log.filter(l => /^Player 1 gains? \d+ loot \(Guild/.test(l.text) || /Guild/.test(l.text) && /gain/.test(l.text)).map(l => l.text);
    return lines;
  };
  const sum = lines => lines.reduce((n, x) => n + (+((x.match(/gains? (\d+)/) || [0, 0])[1])), 0);
  const g4 = guildGain({}, ['fili-fireforge', 'bonnie-big-back', 'zed-the-ripper', 'morwen']);
  const g3 = guildGain({}, ['fili-fireforge', 'bonnie-big-back', 'zed-the-ripper', 'gutsmack']);
  const g2same = guildGain({}, ['fili-fireforge', 'luva-lightfist', 'gutsmack']);
  const g1 = guildGain({}, ['fili-fireforge', 'gutsmack']);
  check('Guild: 4 Guild Heroes = +2 loot each Start Phase (turns 1 and 3)', sum(g4) === 4 && g4.every(x => /Guild: 4 Guild Heroes/.test(x)), g4);
  check('Guild: 3 Guild Heroes = +1 loot', sum(g3) === 2, g3);
  check('Guild: 2 Heroes of the same race (2 Dwarves) still count', sum(g2same) === 2, g2same);
  check('Guild: 1 Guild Hero = nothing', sum(g1) === 0, g1);
  // a Guild Companion (Footmen) doesn't count: give Player 1 a Footmen in play next to 1 Guild Hero
  {
    const en = G.createEngine(db, { startingHeroes: 4, roomsBeforeDraw: false });
    let t = en.newGame({ seed: 9, decks: [deck(['fili-fireforge', 'footmen'], 'enc-stockade'), deck(['gutsmack'], 'enc-stockade')], first: 0 });
    while (!(t.turn === 3 && t.phase === 'precombat') && !t.winner) t = step(en, t);
    const comp = t.players[0].party.some(u => t.objs[u].id === 'footmen');
    check('Guild: a Guild Companion does not count toward the 2', comp && !t.log.some(l => /Guild/.test(l.text) && /gain/.test(l.text)), t.log.filter(l => /Guild/.test(l.text)).map(l => l.text));
  }
  const gOld = guildGain({ guildPerHeroes: 0 }, ['fili-fireforge', 'bonnie-big-back', 'gutsmack']);
  check('Guild switch off (2.3): 1 loot per different race at the end of the turn', gOld.length >= 1 && gOld.every(x => /Guild: Dwarf, Halfling/.test(x)), gOld);
}
// Disarmed (doc: "attached Items have no effect. Disarmed does not affect Armor."): Gear Attack goes, Gear Armor stays
{
  const s0 = game(['gutsmack'], ['zed-the-ripper'], [], ['helmet', 'one-handed-sword']);
  const z = uidOf(s0, 1, 'zed-the-ripper');
  equip(s0, 1, 'zed-the-ripper', 'helmet'); equip(s0, 1, 'zed-the-ripper', 'one-handed-sword');
  const before = e.stats(s0, z);
  s0.objs[z].conds.push({ name: 'Disarmed', until: null });
  const after = e.stats(s0, z);
  check('Disarmed: Gear Attack is switched off', after.attack === before.attack - 2, { before, after });
  check('Disarmed: Gear Armor still counts', after.armorMax === before.armorMax, { before, after });
}
// Fili Fireforge (rules 2.6, Jacob Nov 30 2026): +1 damage per Gear, none while Disarmed
{
  const filiHit = disarm => {
    let s = game(['fili-fireforge', 'rix-the-ready'], ['gutsmack', 'bonnie-big-back'], ['helmet', 'helmet']);
    clearRooms(s);
    const f = uidOf(s, 0, 'fili-fireforge'), gut = uidOf(s, 1, 'gutsmack');
    equip(s, 0, 'fili-fireforge', 'helmet'); equip(s, 0, 'fili-fireforge', 'helmet');
    if (disarm) s.objs[f].conds.push({ name: 'Disarmed', until: null });
    s = toReaction(attack(s, f, gut));
    while (find(s, a => a.type === 'doneReacting')) s = done(s);
    return tookCombat(s, gut);
  };
  const normal = filiHit(false), dis = filiHit(true);
  check('Fili: +1 damage for each Gear (2 Gear = +2)', normal - dis === 2, { normal, dis });
  check('Fili: no Gear bonus while Disarmed', dis > 0 && dis === normal - 2, { normal, dis });
}
// Worm the Avarice (Nov 30 2026 fix): "Play Hero" and "Set face down as a Trap" are two different moves
{
  const s0 = game(['gutsmack'], ['zed-the-ripper'], ['worm-the-avarice']);
  const w = toHand(s0, 0, 'worm-the-avarice');
  const asHero = find(s0, a => a.type === 'play' && a.uid === w && !a.asTrap);
  const asTrap = find(s0, a => a.type === 'play' && a.uid === w && a.asTrap);
  check('Worm: both moves are offered', !!asHero && !!asTrap, e.legalActions(s0).filter(a => a.uid === w).map(a => a.label));
  if (asHero && asTrap) {
    const h = e.apply(s0, asHero), t = e.apply(s0, asTrap);
    check('Worm: Play Hero puts it in the Party Zone', e.zoneOf(h, w) === 'party', e.zoneOf(h, w));
    check('Worm: Set face down puts it in your Traps', e.zoneOf(t, w) === 'traps', e.zoneOf(t, w));
    check('Worm: the two moves have different keys', G.moveKey(asHero) !== G.moveKey(asTrap));
  }
}
// Room look-ups (Lightfist Inn, Fireforge Tavern, Stockade): only the owner reads which cards they looked at
{
  const en = G.createEngine(db, { startingHeroes: 4, roomsBeforeDraw: false });
  let t = en.newGame({ seed: 5, decks: [{ start: ['gutsmack'], main: FILLER.concat(Array(6).fill('helmet')), ch1: 'enc-lightfist-inn', mids: MIDS, boss: 'enc-zayvrot-the-red-death' },
    { start: ['zed-the-ripper'], main: FILLER.concat(Array(6).fill('helmet')), ch1: 'enc-stockade', mids: MIDS, boss: 'enc-zayvrot-the-red-death' }], first: 0 });
  const looks = t.log.filter(l => /^Looks at/.test(l.text));
  check('Room look-up: each look is logged as private to its owner', looks.length === 2 && looks.every(l => (l.only === 0 || l.only === 1) && l.only === l.p && /looks at the top 3 cards/.test(l.pub) && !/Helmet/.test(l.pub)), looks);
}
console.log(`\n${passes} passed, ${fails} failed.`);
process.exit(fails ? 1 : 0);
