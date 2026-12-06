// Heuristic bot for balance testing. Plays to win: values loot, kills, Rewards.
// Not the real AI opponent, but far closer to a human than the random bot.
// style: 'balanced' | 'aggro' (hunts Heroes) | 'pve' (monsters only)
(function (G) {
  const VAL_KILL_HERO = 6; // they lose 3, you gain 3

  // Rough worth (in loot) of Gear text the stat sum misses: big item patch, from Mitch, Dec 2026
  const GEAR_EXTRA = { 'hide-armor': 1, 'steel-breastplate': 3, 'buckler': 0.5, 'wooden-shield': 0.4, 'steel-shield': 0.7, 'lantern-shield': 0.2,
    'whip': 0.5, 'morning-star': 1, 'ancient-doubloon': 1.2, 'smithing-hammer': 1.2, 'mother-s-amulet': 1.2,
    'tower-shield': 0.5, 'shadow-hide': 1, 'radiation-robes': 1,
    'flail-of-light': 1.6, 'corrupted-egg': 1.5, 'cloak-of-zero': 1.6, 'hide': 1, 'spear': 0.8 };
  function mk(engine, opts) {
    opts = Object.assign({ style: 'balanced', reserve: 4, fleeRatio: 3, lookReact: true, reactCands: 10, reactMargin: 0.3 }, opts || {});
    const A = engine.api;

    const isHeroDef = d => d && d.type === 'Hero';
    function myHeroes(s, p) { return A.heroes(s, p).filter(u => A.alive(s, u)); }
    function effHP(s, u) { return A.health(s, u) + (s.objs[u].kind === 'monster' ? 0 : A.armorNow(s, u)); }
    function atkOf(s, u, target) {
      let d = A.stats(s, u).attack;
      if (G.handlers.attackBonus) d += G.handlers.attackBonus(s, A, u, target, false);
      return Math.max(0, d);
    }
    // Rough End Phase damage your own room deals you per turn
    function roomThreat(s, p) {
      const e = s.players[p].encounter; if (!e) return 0;
      const alive = A.aliveMonsters(s, p).length;
      const map = { 'enc-lightfist-inn': 3, 'enc-fireforge-tavern': 3, 'enc-stockade': 3, 'enc-ambush-at-the-inn': 6,
        'enc-local-graveyard': 2 * alive, 'enc-watch-house-on-fire': 3 * alive, 'enc-the-dark-gates': 6,
        'enc-castle-courtyard': 3 * alive, 'enc-lillith-the-succubus': 3, 'enc-madman-s-pathway': 2,
        'enc-den-of-scattered-bones': alive, 'enc-oozing-hallway': 2, 'enc-ritual-chamber': 4, 'enc-slave-pens': 2,
        'enc-the-loot-goblin': 0, 'enc-bellowing-pit': 8 * alive / 2, 'enc-zayvrot-the-red-death': 5 };
      return alive ? (map[e.id] || 3) : 0;
    }
    // True when this turn's End Phase from our own room is likely to kill all our Heroes.
    // Den of Scattered Bones: each Hero that can attack should clear 1 Skeleton first.
    function lethalRoom(s, p) {
      const hs = myHeroes(s, p);
      if (!hs.length) return false;
      const e = s.players[p].encounter;
      let threat = roomThreat(s, p);
      if (e && e.id === 'enc-den-of-scattered-bones') threat -= hs.filter(h => A.stats(s, h).attack > 0 && s.objs[h].entered !== s.turn).length;
      const ignores = engine.cfg.encounterIgnoresArmor;
      const hp = hs.reduce((x, h) => x + A.health(s, h) + (ignores ? 0 : A.armorNow(s, h)), 0);
      return threat >= hp;
    }
    function gearValue(s, p, d, host) {
      // 1 loot = 1 Attack or 1 Armor; Armor is worth less when Encounter damage ignores it
      const armW = engine.cfg.encounterIgnoresArmor ? 0.5 : 0.9;
      let v = (d.attack || 0) * 1.2 + (d.armor || 0) * armW;
      if (!d.attack && !d.armor) v = d.ranged ? 0.8 : 0.3; // Reactions / Ranged only
      v += (GEAR_EXTRA[d.id] || 0);
      if (d.id === 'war-standard') v += 1.1 * A.partyCreatures(s, p).filter(u => A.alive(s, u)).length;
      if (d.id === 'pocket-pistol') v += 2.5; // Raid 2 a hit on a Hero (a 4 loot swing); firing it costs the Main and Quick Action
      if (d.id === 'staff-of-swiftness' || d.id === 'mana-gem') v += s.players[p].hand.concat(s.players[p].stash).filter(u => A.def(s, u).type === 'Spell').length * 0.4;
      v += trickValue(s, p, d, host);
      const hd = A.def(s, host);
      if (hd.id === 'beastman' && d.tags.includes('Weapon')) v += 2.4;
      const o = s.objs[host];
      const slots = engine.cfg.oneTrinket ? ['Weapon', 'Armor', 'Shield', 'Trinket'] : ['Weapon', 'Armor', 'Shield'];
      const slot = d.tags.find(t => slots.includes(t));
      const pelt = slot === 'Weapon' && (o.gear || []).some(g => A.def(s, g).id === 'wolf-pelt-backpack');
      if (slot && !(hd.id === 'beastman' && slot === 'Weapon') && !(pelt && (o.gear || []).filter(g => A.def(s, g).tags.includes('Weapon')).length < 2)) {
        const old = (o.gear || []).map(g => A.def(s, g)).find(g => g.tags.includes(slot));
        if (old && old.id === d.id) return -1; // swapping a copy for a copy does nothing (and 0-cost Gear could loop forever)
        if (old) v -= (old.attack || 0) * 1.2 + (old.armor || 0) * armW + 0.3 + (GEAR_EXTRA[old.id] || 0);
        else if (hd.id === 'fili-fireforge') v += 1.2; // Fili's Gear bonus only counts for a new piece
      } else if (hd.id === 'fili-fireforge') v += 1.2;
      if (d.id === 'wolf-pelt-backpack') v += (o.gear || []).some(g => A.def(s, g).tags.includes('Weapon')) ? 0.6 : -0.2;
      // prefer Heroes with more Health left (they live to use it)
      v *= Math.min(1, A.health(s, host) / 6);
      return v;
    }
    // Gear whose worth is a trick rather than Attack or Armor (Dec 2026, bots learn Reactions):
    // what the trick is likely worth against this opponent, in loot.
    const castersOf = (s, p) => myHeroes(s, p).filter(u => ['Wizard', 'Priest'].some(c => A.hasClass(s, u, c))).length;
    const weaponWorth = (s, u) => (s.objs[u].gear || []).map(g => A.def(s, g)).filter(g => g.tags.includes('Weapon'))
      .reduce((m, g) => Math.max(m, (g.attack || 0) * 1.2 + (GEAR_EXTRA[g.id] || 0) + 0.6), 0);
    // cards in hand or Stash that a Hero of class c could use and this Hero can't yet
    function classCards(s, p, host, c) {
      const P = s.players[p];
      if (A.hasClass(s, host, c)) return 0;
      return P.hand.concat(P.stash).filter(u => { const d = A.def(s, u); return d && d.cls === c && d.type !== 'Hero'; }).length;
    }
    function bestBraceletClass(s, p, host) {
      return ['Warrior', 'Rogue', 'Priest', 'Wizard'].map(c => ({ c, n: classCards(s, p, host, c) })).sort((x, y) => y.n - x.n)[0];
    }
    const spellsHeld = (s, p) => s.players[p].hand.concat(s.players[p].stash).filter(u => A.def(s, u).type === 'Spell').length;
    function trickValue(s, p, d, host) {
      const q = 1 - p;
      switch (d.id) {
        case 'main-gauche': { // one swing that exhausts their best Weapon, then it's gone
          const best = Math.max(0, ...myHeroes(s, q).map(u => weaponWorth(s, u)));
          return best ? best * 0.9 : 0.4;
        }
        case 'chalice-of-the-gods': return castersOf(s, q) * 0.9 + (s.players[q].loot - s.players[p].loot >= 10 ? 1 : 0); // Fireball grows with the loot gap
        case 'deflecting-orb': return 3.2; // turns one attack a turn on this Hero into a hit on something else
        case 'cloak-of-sabotage': { // needs a face-down Trap to pay with, and a caster on their side to stop
          const traps = s.players[p].traps.length + s.players[p].hand.filter(u => A.def(s, u).type === 'Trap').length;
          return traps ? 0.8 + castersOf(s, q) * 1.5 : 0;
        }
        case 'mana-gem': return 0.3 + spellsHeld(s, p) * 0.5; // a card drawn per Quick or Main Action Spell
        case 'staff-of-swiftness': return 0.3 + spellsHeld(s, p) * 0.4; // +1 damage and a cheaper action per Spell
        case 'jack-of-all-bracelet': { const b = bestBraceletClass(s, p, host); return b ? b.n * 0.9 : 0; }
        default: return 0;
      }
    }
    function playValue(s, p, a) {
      const d = A.def(s, a.uid), P = s.players[p];
      const c = Math.max(0, A.cost(s, a.uid, p) - (a.type === 'stashPlay' && d.stashEquip ? d.stashEquip.x : 0) - (a.type === 'stashPlay' && d.stashPlay ? d.stashPlay.x : 0));
      if (P.loot - c < opts.reserve && c > 0) return -99;
      let v = -99;
      if (d.type === 'Hero') v = 3 + (d.health || 0) / 3; // free body, draws a card
      else if (d.isGear) v = gearValue(s, p, d, a.target) * 1.6 - c;
      else if (d.type === 'Subclass') {
        const host = a.target, hd = A.def(s, host);
        if (d.id === 'berserker') { // base Armor turns into Attack, Gear Armor stops counting. More Attack means
          // fewer hits to kill a Hero (6 Attack kills a 10 Health Hero in 2 hits, 3 Attack needs 4)
          const gearArm = (s.objs[host].gear || []).reduce((x, g) => x + (A.def(s, g).armor || 0), 0);
          const atk = A.stats(s, host).attack + (hd.armor || 0);
          v = (hd.armor || 0) * 1.1 + (atk >= 5 ? 1.5 : 0) - gearArm * 0.9 - c * 0.8;
        }
        else if (d.id === 'undead-hunter') { // +2 damage on undead targets (Zombies, Skeletons, undead creatures); your own undead hit 2 less
          const undead = u => { const o = s.objs[u], dd = A.def(s, u); return o.kind === 'monster' ? /Zombie|Skeleton/.test(o.name || '') : !!(dd && dd.tribeBase === 'Undead'); };
          const foes = A.aliveMonsters(s, p).concat(A.partyCreatures(s, 1 - p).filter(u => A.alive(s, u))).filter(undead).length;
          const mine = A.partyCreatures(s, p).filter(u => A.alive(s, u) && u !== host && undead(u)).length;
          v = foes * 1.6 - mine * 1.2 - c * 0.8;
        }
        else if (d.id === 'blackguard') v = 3 * 0.9 + 3 * 0.15 + 1 + engine.cfg.companionDeathLoss - c; // a 3/3 demon that heals the Hero
        else if (d.id === 'runecaster') v = classCards(s, p, host, 'Wizard') * 0.9 - c * 0.8; // Wizard Spells and Items in hand
        else v = -99; // not automated or no cards it works with yet
      } else if (d.type === 'Heroic Class') {
        const o = s.objs[a.target];
        const dmg = o.damage || 0, hp = A.health(s, a.target);
        // saves a Hero about to die, or turns an attack into a kill
        if (hp <= roomThreat(s, p) + 1 && dmg > 0) v = 3 + dmg * 0.3 - c;
        else if (d.id === 'barbarian') v = 0.5 - c * 0.5;
        else v = -99;
      } else if (d.type === 'Companion') {
        // a body for its cost (1 loot = 1 Attack or 1 Armor); Grace Bennett pays 1 back for the first
        v = (d.attack || 0) * 0.9 + (d.armor || 0) * 0.5 + (d.health || 0) * 0.15 - c * 0.8;
        if (hasLive(s, p, 'grace-bennett') && !(s.flags.grace && s.flags.grace[p])) v += 1;
        if (d.id === 'lynx-medic') v += healValue(s, p, 3);
      } else if (d.id === 'fireball') v = fireballValue(s, p, a, c);
      else if (d.type === 'Trap') v = G.handlers.cards[d.id] && G.handlers.cards[d.id].onSpring ? 0.6 : -99; // set face down for free
      else if (d.id === 'impale') v = bestImpale(s, p) - c - mainCost(s, a);
      else if (d.id === 'heal') v = healValue(s, p, 4) - c * 0.8;
      else if (d.id === 'poison-strikes') v = poisonValue(s, p) - c;
      else if (d.id === 'flame-blast') v = bestZone(s, p).v - c;
      else if (d.id === 'holy-nova') v = novaValue(s, p) - c;
      else if (d.id === 'backpack') v = 0.5;
      else if (d.id === 'flint-and-steel') v = s.players[p].stash.some(u => A.def(s, u).type === 'Item') ? 0.5 : -99;
      else if (d.id === 'belt-pouch') v = -99;
      else v = -99; // manual-only effects: skip
      return v;
    }

    const hasLive = (s, p, id) => myHeroes(s, p).some(u => A.def(s, u).id === id);
    // Big item patch Spells (from Mitch, Dec 2026)
    const compWorth = (s, u) => { const st = A.stats(s, u); return 1 + st.attack * 0.9 + st.armorMax * 0.4 + A.health(s, u) * 0.15; };
    function bestImpale(s, p) { // their Companion's worth, plus the loot they lose when it dies
      const l = A.partyCreatures(s, 1 - p).filter(u => A.alive(s, u) && !A.isHero(s, u));
      return l.length ? Math.max(...l.map(u => compWorth(s, u))) + engine.cfg.companionDeathLoss + 0.5 : -99;
    }
    // what a Main Action Spell costs the caster: its melee swing this turn (none when the Staff makes it Quick)
    function mainCost(s, a) { return a.as ? 0 : A.stats(s, a.target).attack * 0.3; }
    // healing N: Health back on your most hurt Hero, worth much more when it's about to die
    function healValue(s, p, n) {
      const hurt = myHeroes(s, p).filter(u => s.objs[u].damage > 0);
      if (!hurt.length) return -99;
      return Math.max(...hurt.map(u => { const h = Math.min(n, s.objs[u].damage); return h * 0.45 + (A.health(s, u) <= roomThreat(s, p) + 1 ? 1.5 : 0); }));
    }
    // Poison: 1 magic damage each time it takes an action until the end of their next turn
    function poisonValue(s, p) {
      const l = A.partyCreatures(s, 1 - p).filter(u => A.alive(s, u) && !(A.hasCond && A.hasCond(s.objs[u], 'Poisoned')));
      if (!l.length) return -99;
      return Math.max(...l.map(u => (A.health(s, u) <= 2 && A.isHero(s, u) ? VAL_KILL_HERO * 0.5 : 2 * 0.35)));
    }
    // Flame Blast: 2 damage to every creature in one zone. Kills count most.
    function zoneValue(s, p, list, sign) {
      return list.reduce((v, u) => {
        const o = s.objs[u], left = A.health(s, u);
        if (o.kind === 'monster') return v + (2 >= left ? (o.reward || 0) + 0.5 : 2 * (o.reward || 0) / Math.max(1, left)) * (o.owner === p ? 1 : 0.4);
        const hero = A.isHero(s, u);
        return v + sign * (2 >= left ? (hero ? VAL_KILL_HERO : 2) : 2 * (hero ? 0.35 : 0.2));
      }, 0);
    }
    function bestZone(s, p) {
      const q = 1 - p, z = [
        { id: 'party' + q, v: zoneValue(s, p, A.partyCreatures(s, q).filter(u => A.alive(s, u)), 1) },
        { id: 'enc' + p, v: zoneValue(s, p, A.aliveMonsters(s, p), 1) },
        { id: 'enc' + q, v: zoneValue(s, p, A.aliveMonsters(s, q), 1) - (s.flags.attackedOpp ? 0 : roomThreat(s, q) * 0.4) }];
      return z.sort((x, y) => y.v - x.v)[0];
    }
    function novaValue(s, p) {
      const q = 1 - p;
      let v = zoneValue(s, p, A.partyCreatures(s, q).filter(u => A.alive(s, u)), 1) / 2 + zoneValue(s, p, A.aliveMonsters(s, p).concat(A.aliveMonsters(s, q)), 1) / 2;
      v += A.partyCreatures(s, p).filter(u => A.alive(s, u) && s.objs[u].damage > 0).length * 0.3;
      return v;
    }
    // Traps and card Reactions in your opponent's Reaction Phase (big item patch). Before this the test
    // bot only ever Counterattacked, so sims undervalued every Guard, Shield and Trap.
    function incoming(s, q) { // planned damage per target of mine
      const m = {};
      s.attacks.filter(x => !x.stopped && x.target !== 'stash').forEach(x => { m[x.target] = (m[x.target] || 0) + atkOf(s, x.uid, x.target); });
      return m;
    }
    function reactionValue(s, q, a) {
      const P = s.players[q], inc = incoming(s, q);
      const dies = u => s.objs[u] && (inc[u] || 0) >= effHP(s, u);
      const worth = u => (A.isHero(s, u) ? VAL_KILL_HERO : 2);
      if (a.type === 'spring') {
        const d = A.def(s, a.uid), c = A.cost(s, a.uid, q);
        if (P.loot - c < opts.reserve) return -99;
        let v = -c * 0.8;
        if (d.id === 'bear-trap' || d.id === 'alchemical-ambush') {
          const att = [...new Set(s.attacks.filter(x => !x.stopped && !A.isHero(s, x.uid)).map(x => x.uid))].filter(u => s.objs[u] && s.objs[u].owner !== q);
          if (d.id === 'bear-trap') { const l = A.partyCreatures(s, 1 - q).filter(u => A.alive(s, u) && !A.isHero(s, u)); if (!l.length) return -99; v += Math.max(...l.map(u => compWorth(s, u))) + (att.length ? 1 : 0); }
          else { if (!att.length) return -99; v += Math.max(...att.map(u => compWorth(s, u))) + 0.5; }
        } else if (d.id === 'hidden-spike') {
          const l = myHeroes(s, 1 - q);
          if (!l.length) return -99;
          v += Math.max(...l.map(u => (A.health(s, u) <= 3 ? VAL_KILL_HERO : 3 * 0.35)));
        } else if (d.id === 'gummy-grenade') {
          const big = s.attacks.filter(x => !x.stopped && A.isHero(s, x.uid) && s.objs[x.uid] && s.objs[x.uid].owner !== q);
          if (!big.length) return -99;
          v += Math.max(...big.map(x => (x.target !== 'stash' && dies(x.target) ? worth(x.target) : atkOf(s, x.uid, x.target) * 0.3)));
        } else if (d.id === 'decoy-dummy') v += Object.keys(inc).some(u => dies(u) && A.isHero(s, u)) ? 3 : 0.4;
        else if (d.id === 'shadow-clone') v += 1.5;
        else if (A.def(s, a.uid).type === 'Hero') v += 3; // Worm
        else v += 0.5;
        return v;
      }
      if (a.type === 'cardReaction') {
        const x = s.attacks.find(y => y.uid === a.target);
        if (a.mode === 'hide') return dies(a.uid) && (inc[a.uid] || 0) - a.n < effHP(s, a.uid) ? worth(a.uid) : 0.6;
        if (a.mode === 'gearguard' || a.mode === 'guard') {
          if (!x) return -1;
          const dmg = atkOf(s, x.uid, x.target);
          const saves = dies(x.target) ? worth(x.target) : dmg * 0.2;
          const risk = (inc[a.uid] || 0) + Math.max(0, dmg - (a.n || 0)) >= effHP(s, a.uid) ? worth(a.uid) : 0;
          return saves - risk;
        }
        if (a.mode === 'deflect') { const t = s.objs[a.id]; return t && t.owner !== q && t.kind !== 'monster' ? 1 + (x ? atkOf(s, x.uid, a.id) * 0.3 : 0) : t && t.kind === 'monster' ? 0.3 : -1; }
        if (a.mode === 'sabotage') return 3;
        if (a.mode === 'spellguard') return 0.5;
        return 0.4; // Gutsmack, Werebat, Lizardman Priest
      }
      return -99;
    }
    // Fireball (Mitch, Nov 30 2026): N damage to every Hero, N = 1 per 5 loot the opponent is ahead after paying
    function fireballValue(s, p, a, c) {
      const q = 1 - p, n = G.fireballDamage ? G.fireballDamage(s, A, p, c) : 0;
      if (!n) return -99;
      let v = -c;
      const hit = (u, sign) => {
        const left = A.health(s, u); // magic goes through Armor (Banshee's doesn't)
        if (n >= left) v += sign * VAL_KILL_HERO; else v += sign * n * 0.35;
      };
      myHeroes(s, q).forEach(u => hit(u, 1));
      myHeroes(s, p).forEach(u => hit(u, -1));
      v -= A.stats(s, a.target).attack * 0.3; // the caster gives up its Main Action, Melee
      return v;
    }
    // Hero abilities: Ashe Nightshade, Bonnie Big Back, Thalwen Redwood
    function abilityValue(s, p, a) {
      const P = s.players[p], q = 1 - p;
      const useful = P.hand.some(u => { const d = A.def(s, u); return d.type !== 'Hero' && ((d.isGear && d.stashEquip) || (d.type === 'Companion' && d.tribeBase === 'Undead')); });
      if (a.mode === 'ashe-nightshade') {
        if (s.players[q].loot <= 2) return 50; // drains them to 0
        return useful && P.loot - 2 >= opts.reserve + 2 && s.players[q].loot < P.loot ? 0.4 : -99;
      }
      if (a.mode === 'thalwen-redwood') return useful ? 0.4 : -99;
      if (a.mode === 'bonnie-big-back') {
        const best = P.stash.filter(u => A.def(s, u).isGear).map(u => gearValue(s, p, A.def(s, u), a.uid) * 1.6 - Math.max(0, A.cost(s, u, p) - 1));
        return Math.max(-99, ...best) - 1.5; // she gives up her Main Action, Melee
      }
      return -99;
    }

    // plan this turn's attacks one at a time, tracking planned damage
    function bestAttack(s, p, acts) {
      const q = 1 - p;
      const planned = {};
      // Pocket Pistol 2.9: a plain Melee (Main Action only) gets no Pistol Attack and no Raid
      const pistolAtk = u => (G.handlers.pistolAttack ? G.handlers.pistolAttack(s, A, u) : 0);
      const gunOf = u => engine.cfg.pistolPlainAttack && pistolAtk(u) > 0;
      s.attacks.forEach(x => { planned[x.target] = (planned[x.target] || 0) + atkOf(s, x.uid, x.target) - (x.noPistol ? pistolAtk(x.uid) : 0); });
      let best = null, bv = 0.15;
      acts.forEach(a => {
        const gun = gunOf(a.uid);
        const dmg = Math.max(0, atkOf(s, a.uid, a.target) - (gun && a.mode !== 'pistol' ? pistolAtk(a.uid) : 0));
        if (a.target === 'stash') { const v = 3; if (v > bv) { bv = v; best = a; } return; }
        const t = s.objs[a.target]; if (!t) return;
        if (a.mode === 'gauche') { // Main-Gauche: exhaust their best Weapon instead of dealing damage (once, then it's gone)
          const v = weaponWorth(s, a.target) * (A.isHero(s, a.target) ? 1 : 0.5) - 0.8;
          if (v > bv) { bv = v; best = a; }
          return;
        }
        const already = planned[a.target] || 0;
        const left = effHP(s, a.target) - already;
        if (left <= 0) return; // overkill
        let v = 0;
        if (t.kind === 'monster') {
          if (opts.style === 'aggro' && t.owner === q) return;
          const own = t.owner === p;
          const alive = A.aliveMonsters(s, t.owner);
          const encLeft = alive.reduce((x, m) => x + Math.max(0, A.health(s, m) - (planned[m] || 0)), 0);
          const reward = (t.reward || 0) + (A.encDef(s, t.owner).id === 'enc-zayvrot-the-red-death' && own ? 10 : 0);
          if (dmg >= left) v = reward + (own ? roomThreat(s, p) * 0.35 / Math.max(1, alive.length) : 0) + 0.5;
          else v = (reward + 1) * dmg / Math.max(1, encLeft) * (own ? 1 : 0.4);
          if (!own) {
            // attacking their room makes its End Phase hit you too, unless you clear it
            const clears = encLeft - dmg <= 0;
            if (!clears && !s.flags.attackedOpp) v -= roomThreat(s, q) * 0.4;
          }
          if (A.encDef(s, t.owner).id === 'enc-the-loot-goblin') v = 1.2;
        } else {
          if (opts.style === 'pve') return;
          const hero = A.isHero(s, a.target);
          const hp = A.health(s, a.target), arm = A.armorNow(s, a.target);
          const toHp = Math.max(0, dmg - Math.max(0, arm - Math.max(0, already - 0)));
          if (dmg >= left) v = hero ? VAL_KILL_HERO + (s.objs[a.target].gear || []).length * 0.8 : 2;
          else v = toHp * (hero ? 0.35 : 0.2);
          if (opts.style === 'aggro') v *= 1.4;
          if (A.def(s, a.uid).id === 'werebat' && hero) v = Math.min(dmg, s.players[q].loot) * 2; // steals loot
          if (gun && a.mode === 'pistol' && hero) v += Math.min(2, s.players[q].loot) * 0.75; // Raid 2: a 4 loot swing
        }
        if (gun && a.mode === 'pistol') v -= 0.3; // firing also spends the Quick Action
        // Counterattack risk: a Hero that would die to one Counterattack is worth 6 to them
        if (s.players[q].loot >= engine.cfg.counterattackCost) {
          const maxC = Math.max(0, ...myHeroes(s, q).map(h => A.stats(s, h).attack));
          if (maxC >= effHP(s, a.uid) && A.isHero(s, a.uid) && !s.attacks.some(x => x.uid === a.uid)) v -= 2.5;
        }
        if (v > bv) { bv = v; best = a; }
      });
      return best;
    }

    function bestCounter(s, q, acts) {
      const planned = {};
      s.counters.forEach(c => { planned[c.target] = (planned[c.target] || 0) + A.stats(s, c.uid).attack; });
      // also count the damage the attackers' own declared attacks will take from nothing else
      let best = null, bv = 0;
      acts.forEach(a => {
        if (a.type !== 'counter') return;
        const dmg = A.stats(s, a.uid).attack + (G.handlers.attackBonus ? G.handlers.attackBonus(s, A, a.uid, a.target, true) : 0);
        const left = effHP(s, a.target) - (planned[a.target] || 0);
        if (left <= 0) return;
        let v = a.free ? 0 : -engine.cfg.counterattackCost;
        if (dmg >= left) v += A.isHero(s, a.target) ? VAL_KILL_HERO : 2;
        else v += Math.max(0, dmg - A.armorNow(s, a.target)) * 0.35;
        if (s.players[q].loot - 2 < opts.reserve) v -= 2;
        if (v > bv) { bv = v; best = a; }
      });
      return best;
    }

    function chooseOption(s, p, acts) {
      const pd = s.pending;
      const opt = id => acts.find(a => a.id === id);
      const non = acts.filter(a => a.id !== 'skip');
      const byHP = (list, desc) => list.slice().sort((x, y) => (A.health(s, x.id) - A.health(s, y.id)) * (desc ? -1 : 1));
      switch (pd.handler) {
        case 'pickStarter': { // sturdiest Hero that hits hardest
          const v = a => { const d = A.def(s, a.id); return (d.health || 0) + 2 * (d.attack || 0) + (d.armor || 0); };
          return acts.slice().sort((x, y) => v(y) - v(x))[0];
        }
        case 'reviveHero': { // keep the sturdiest Hero if it leaves a little loot in hand
          const c = Number(engine.cfg.reviveCost) || 0;
          if (s.players[p].loot - c < 2) return opt('no') || acts[acts.length - 1];
          const v = a => { const d = A.def(s, a.id); return (d.health || 0) + 2 * (d.attack || 0) + (d.armor || 0); };
          return acts.filter(a => a.id !== 'no').sort((x, y) => v(y) - v(x))[0] || acts[0];
        }
        case 'condOnHero': return byHP(acts, false)[0];
        case 'healFull': return acts.slice().sort((x, y) => (s.objs[y.id].damage || 0) - (s.objs[x.id].damage || 0))[0];
        case 'ritualExhaust': return byHP(acts, false)[0];
        case 'knifeExhaust': { // 1 loot = 1 Attack or 1 Armor: exhaust a Companion worth less than the 2 loot it gives away
          const worth = a => { const st = A.stats(s, a.id); return (st.attack || 0) + (st.armor || 0); };
          const cheap = non.filter(a => a.id !== 'keep' && worth(a) <= 2).sort((x, y) => worth(x) - worth(y));
          return cheap[0] || opt('keep') || acts[acts.length - 1];
        }
        case 'trollPick': return byHP(acts, false)[0]; // opponent picks: finish the weakest
        case 'asheStash': case 'stashFromHand': {
          const g = non.find(a => { const d = A.def(s, a.id); return d && d.isGear && d.stashEquip; });
          if (pd.handler === 'stashFromHand' && pd.prompt.indexOf('Floating Eye') >= 0) return g || opt('skip') || acts[0];
          return g || non[0] || acts[0];
        }
        case 'turtleShell': { // the Hero with the most Health left wears it longest
          const h = non.slice().sort((x, y) => A.health(s, y.id) - A.health(s, x.id))[0];
          return h || acts[0];
        }
        case 'rallyX': return non.length && s.players[p].loot > opts.reserve ? non[0] : (opt('skip') || acts[0]);
        case 'thalwenSpell': return non[0] || acts[0];
        case 'equipX': case 'goblinStash': case 'addToHand': case 'gearToStash': {
          const sorted = non.slice().sort((x, y) => (A.def(s, y.id).cost || 0) - (A.def(s, x.id).cost || 0));
          return sorted[0] || acts[0];
        }
        case 'spikeHit': return byHP(non, false)[0] || acts[0];
        case 'stopAttack': return non.slice().sort((x, y) => { const ax = s.attacks[+x.id], ay = s.attacks[+y.id]; return atkOf(s, ay.uid, ay.target) - atkOf(s, ax.uid, ax.target); })[0] || acts[0];
        case 'chicken': return non.slice().sort((x, y) => compWorth(s, y.id) - compWorth(s, x.id))[0] || acts[0];
        case 'flameBlast': { const b = bestZone(s, p); return opt(b.id) || non[0] || acts[0]; }
        case 'flailHeal': return acts.slice().sort((x, y) => (s.objs[y.id] ? s.objs[y.id].damage : 0) - (s.objs[x.id] ? s.objs[x.id].damage : 0))[0] || acts[0]; // most hurt
        case 'braceletClass': { const b = bestBraceletClass(s, p, pd.ctx.host); return (b && opt(b.c)) || non[0] || acts[0]; }
        case 'peltStash': return acts.slice().sort((x, y) => (A.def(s, x.id).attack || 0) - (A.def(s, y.id).attack || 0))[0]; // stash the weakest Weapon
        case 'amuletReturn': return non.slice().sort((x, y) => (A.def(s, y.id).cost || 0) - (A.def(s, x.id).cost || 0))[0] || acts[0];
        default: return non[0] || acts[0];
      }
    }

    // ---------- Reaction Phase look-ahead (Dec 2026) ----------
    // Traps and card Reactions do very different things (stop a hit, move it, take it, heal, add a
    // body, give free Reactions), so instead of a rule per card the bot tries each one: it plays the
    // Reaction, finishes the Reaction Phase with its plain rules, lets combat damage land, and
    // scores what's left on the table. Only public cards are scored, so it can't peek.
    const cfg = engine.cfg;
    function worthOf(s, u) {
      const hp = A.health(s, u);
      if (hp <= 0) return 0;
      const st = A.stats(s, u), hero = A.isHero(s, u);
      const swing = hero ? cfg.heroDeathLoss + cfg.heroKillGain : cfg.companionDeathLoss;
      return swing + 1 + hp * 0.35 + st.attack * 0.9 + A.armorNow(s, u) * 0.3 + (s.objs[u].gear || []).length * 0.5;
    }
    function tableValue(s, q) {
      if (s.winner) return s.winner.player === q ? 1000 : -1000;
      const side = p => {
        const P = s.players[p];
        let v = P.loot + P.traps.length * 1.2; // a face-down Trap keeps its threat until it's sprung
        if (P.loot < opts.reserve) v -= (opts.reserve - P.loot) * 0.8; // near 0 loot you can lose to a drain
        A.partyCreatures(s, p).forEach(u => { if (A.alive(s, u)) v += worthOf(s, u); });
        return v;
      };
      return side(q) - side(1 - q);
    }
    // play on with the plain rules until combat damage lands, and stop there (before the End Phase draws,
    // flips or rolls anything the bot can't see)
    function settle(s) {
      for (let n = 0; n < 80 && !s.winner && (s.phase === 'reaction' || s.pending); n++) {
        const a = decide(s, false);
        if (!a) break;
        if (a.type === 'doneReacting' && !s.pending) return engine.afterCombat(s);
        s = engine.apply(s, a);
      }
      return s;
    }
    function lookReaction(s, q, acts) {
      const tricks = acts.filter(a => a.type === 'spring' || a.type === 'cardReaction');
      if (!tricks.length) return null;
      // cap the list: the plain rules rank it, and every Trap is always tried
      const ranked = tricks.map(a => ({ a, h: reactionValue(s, q, a) })).filter(x => x.h > -50).sort((x, y) => y.h - x.h);
      const cands = ranked.filter(x => x.a.type === 'spring').concat(ranked.filter(x => x.a.type !== 'spring').slice(0, opts.reactCands)).map(x => x.a);
      if (!cands.length) return null;
      const done = acts.find(a => a.type === 'doneReacting');
      const counter = bestCounter(s, q, acts);
      const base = [done, counter].filter(Boolean);
      let best = null, bv = -Infinity, doneV = -Infinity;
      base.concat(cands).forEach(a => {
        let v;
        try { v = tableValue(a.type === 'doneReacting' ? engine.afterCombat(s) : settle(engine.apply(s, a)), q); } catch (e) { return; }
        if (a === done) doneV = v;
        if (v > bv) { bv = v; best = a; }
      });
      // a Trap or Reaction has to beat doing nothing by a little, so near-ties keep the card
      if (best && best !== done && best !== counter && bv < Math.max(doneV, -Infinity) + opts.reactMargin) return counter || done;
      return best;
    }

    function decide(s, look) {
      const acts = engine.legalActions(s);
      if (!acts.length) return null;
      const p = engine.actor(s), P = s.players[p];
      if (s.pending) return chooseOption(s, p, acts);
      if (s.phase === 'draw') {
        // stash Gear with Equip (X) so it can come out cheaper and outside the 1-Item limit
        const stashG = acts.find(a => a.mode === 'stash' && A.def(s, a.uid).isGear && A.def(s, a.uid).stashEquip);
        if (stashG) return stashG;
        // exhaust a dead card for loot
        const dead = acts.filter(a => a.mode === 'exhaust').map(a => ({ a, d: A.def(s, a.uid) }))
          .filter(x => (x.d.cost || 0) >= 2 && (x.d.type === 'Heroic Class' || (x.d.type === 'Subclass' && !['berserker', 'blackguard', 'runecaster', 'undead-hunter'].includes(x.d.id)) ||
            (x.d.cls && x.d.cls !== 'Neutral' && !A.heroes(s, p).some(h => A.heroClass(s, h) === x.d.cls))))
          .sort((x, y) => (y.d.cost || 0) - (x.d.cost || 0));
        if (dead.length && opts.exhaustDead !== false) return dead[0].a;
        return acts.find(a => a.mode === 'none');
      }
      if (s.phase === 'dungeon') {
        const flee = acts.find(a => a.mode === 'flip');
        if (flee) {
          const left = A.aliveMonsters(s, p).reduce((x, m) => x + A.health(s, m), 0);
          const power = myHeroes(s, p).reduce((x, h) => x + A.stats(s, h).attack, 0) || 1;
          const threat = roomThreat(s, p);
          if (left / power > opts.fleeRatio && threat >= 3 && P.loot > 8) return flee;
          // Leave a room whose End Phase would kill every Hero we have left (a Flee costs less than
          // losing the last Hero and opening the Stash), unless the Flee itself would leave us at 0.
          if (lethalRoom(s, p) && P.loot > engine.cfg.fleeLoss) return Object.assign({}, flee, { urgent: true });
        }
        return acts.find(a => a.mode === 'stay');
      }
      if (s.phase === 'precombat' && s.attacks.length === 0) {
        const plays = acts.filter(a => a.type === 'play' || a.type === 'stashPlay');
        let best = null, bv = 0;
        plays.forEach(a => { const v = playValue(s, p, a); if (v > bv) { bv = v; best = a; } });
        acts.filter(a => a.type === 'ability').forEach(a => { const v = abilityValue(s, p, a); if (v > bv) { bv = v; best = a; } });
        if (best) return best;
      }
      if (s.phase === 'precombat' || s.phase === 'combat') {
        const atk = bestAttack(s, p, acts.filter(a => a.type === 'attack'));
        if (atk) return atk;
        return acts.find(a => a.type === 'doneAttacking') || acts.find(a => a.type === 'endTurn');
      }
      if (s.phase === 'reaction') {
        if (look && opts.lookReact) { const r = lookReaction(s, p, acts); if (r) return r; }
        let best = null, bv = 1;
        acts.filter(a => a.type === 'spring' || a.type === 'cardReaction').forEach(a => { const v = reactionValue(s, p, a); if (v > bv) { bv = v; best = a; } });
        if (best) return best;
        const c = bestCounter(s, p, acts);
        if (c) return c;
        return acts.find(a => a.type === 'doneReacting');
      }
      return acts[0];
    }
    return function bot(s) { return decide(s, true); };
  }
  G.makeSmartBot = mk;
})(globalThis.Greed = globalThis.Greed || {});
