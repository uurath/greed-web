// Balance sims with the heuristic bot. Run: node tests/balance.js [games] [scenario]
// Prints game length, win reasons, first-player edge, and where loot comes from.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
['csv', 'data', 'config', 'engine', 'effects', 'bot'].forEach(f => require(path.join(root, 'src', f + '.js')));
require(path.join(root, 'src', 'smartbot.js'));
const G = globalThis.Greed;
const rd = f => fs.readFileSync(path.join(root, 'data', f), 'utf8');
const db = G.loadData({ cards: rd('cards.csv'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });

const MON = new Set(); Object.values(db.encounters).forEach(e => e.monsters.forEach(m => MON.add(m.name)));
function bucket(why) {
  if (!why) return 'other';
  if (/^Reward|Zayvrot|all Zombies|both Orcs|all Worgs|last Skeleton/.test(why)) return 'monster rewards';
  if (/Loot Goblin/.test(why)) return 'Loot Goblin hits';
  if (why === 'Start Phase') return 'Start Phase +1';
  if (/^Guild/.test(why)) return 'Guild';
  if (/killed a Hero|Heroic Class exhausted early/.test(why)) return 'Hero kills (gain)';
  if (/Hero died/.test(why)) return 'own Hero deaths (loss)';
  if (/Companion died/.test(why)) return 'Companion deaths (loss)';
  if (/Werebat/.test(why)) return 'Werebat theft';
  if (/Flee/.test(why)) return 'Flee (loss)';
  if (/Counterattack/.test(why)) return 'Counterattack spend';
  if (/saved their last Hero/.test(why)) return 'last-Hero saves';
  if (/hits the Stash/.test(why)) return 'Stash hits (loss)';
  if (/Bellowing Pit/.test(why)) return 'Bellowing Pit (loss)';
  if (/exhausted a card/.test(why)) return 'Draw Phase exhaust';
  return 'card costs';
}

// Archetype decks (40 cards: 4 starters + 36). Encounter decks stay random.
// With the Proposed 2.4 setup (startingHeroes 1) the 4 starters are shuffled into the deck and the bot picks 1 Hero.
const ARCH = {
  beastman: { start: ['beastman', 'gutsmack', 'rix-the-ready', 'bonnie-big-back'],
    main: ['beastman', 'beastman', ...rep(['whip', 'javelin', 'sickle', 'bow', 'one-handed-sword', 'spear', 'battle-axe', 'knife', 'crossbow', 'helmet'], 3), 'berserker', 'berserker', 'barbarian', 'fili-fireforge'] },
  guild: { start: ['fili-fireforge', 'bonnie-big-back', 'zed-the-ripper', 'morwen'],
    main: [...rep(['luva-lightfist', 'fili-fireforge', 'bonnie-big-back', 'zed-the-ripper', 'morwen'], 2), ...rep(['one-handed-sword', 'sickle', 'bow', 'helmet', 'ring-armor', 'spear', 'battle-axe', 'berserker'], 3), 'gladiator', 'barbarian'] },
  warrior: { start: ['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'],
    main: [...rep(['berserker', 'battle-axe', 'full-plate', 'tower-shield', 'one-handed-sword', 'ring-armor', 'spear', 'helmet', 'crossbow', 'sickle'], 3), 'gladiator', 'barbarian', 'wizard-slayer', 'gutsmack', 'rix-the-ready', 'bonnie-big-back'] },
  // Hero-light deck: only the 4 listed Heroes (with the 2.4 setup, 1 starts in play and 3 are left in 39 cards)
  lean4: { start: ['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'],
    main: [...rep(['berserker', 'battle-axe', 'full-plate', 'tower-shield', 'one-handed-sword', 'ring-armor', 'spear', 'helmet', 'crossbow', 'sickle', 'knife'], 3), 'gladiator', 'barbarian', 'wizard-slayer'] },
  // Gear test decks (Nov 30 2026): identical except 9 Gear cards, all at 1 loot = 1 stat
  gearArmor: { start: ['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'],
    main: [...rep(['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'], 2), ...rep(['footmen', 'giant-spider', 'zombie', 'lynx-medic', 'rusty-bear-trap'], 3), 'gladiator', 'barbarian', 'wizard-slayer', 'backpack',
      ...rep(['helmet', 'ring-armor', 'full-plate'], 3)] },
  gearWeapon: { start: ['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'],
    main: [...rep(['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'], 2), ...rep(['footmen', 'giant-spider', 'zombie', 'lynx-medic', 'rusty-bear-trap'], 3), 'gladiator', 'barbarian', 'wizard-slayer', 'backpack',
      ...rep(['sickle', 'one-handed-sword', 'battle-axe'], 3)] },
  casters: { start: ['banshee-of-lady-rose', 'phoenix', 'morwen', 'old-tombtongue'],
    main: [...rep(['lizardman', 'luva-lightfist', 'ashe-nightshade', 'werebat'], 2), ...rep(['one-handed-sword', 'sickle', 'bow', 'helmet', 'ring-armor', 'spear', 'knife', 'crossbow', 'javelin'], 3), 'backpack'] },
};
function rep(a, n) { const o = []; a.forEach(x => { for (let i = 0; i < n; i++) o.push(x); }); return o; }
function encDeck(seed) {
  let r = seed >>> 0; const rnd = () => { r = (r * 1103515245 + 12345) % 2147483648; return r / 2147483648; };
  const encs = Object.values(db.encounters);
  const sh = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  return { ch1: sh(encs.filter(e => e.slot === 'Starting'))[0].id, mids: sh(encs.filter(e => e.slot === 'Mid-tier' || e.slot === 'Mini-Boss')).slice(0, 8).map(e => e.id),
    boss: encs.find(e => e.slot === 'Boss').id };
}
function archDeck(name, seed) {
  const a = ARCH[name]; if (a.main.length !== 36) throw new Error(name + ' main deck has ' + a.main.length);
  return Object.assign({ start: a.start.slice(), main: a.main.slice() }, encDeck(seed));
}

function runSet(name, cfg, botOpts, N, seed0, decks, variant) {
  variant = variant || {};
  let dbv = db;
  if (variant.rewardMult || variant.healthMult || variant.armorMult !== undefined || variant.gearArmorMult || variant.armorGearFree) { // test numbers without touching the CSV
    dbv = JSON.parse(JSON.stringify(db));
    if (variant.rewardMult) Object.values(dbv.encounters).forEach(e => e.monsters.forEach(m => { m.reward = Math.round(m.reward * variant.rewardMult); }));
    if (variant.healthMult) Object.values(dbv.encounters).forEach(e => e.monsters.forEach(m => { if (m.health > 1) m.health = Math.round(m.health * variant.healthMult); }));
    if (variant.armorMult !== undefined) Object.values(dbv.cards).forEach(c => { if (c.armor) c.armor = Math.round(c.armor * variant.armorMult); });
    if (variant.armorGearFree) Object.values(dbv.cards).forEach(c => { if (c.armor && c.isGear) c.cost = -1; }); // -1 + costPlus 1 = free
    if (variant.gearArmorMult) Object.values(dbv.cards).forEach(c => { if (c.armor && c.isGear) c.armor = Math.round(c.armor * variant.gearArmorMult); });
  }
  const engine = G.createEngine(dbv, cfg);
  const bots = [G.makeSmartBot(engine, botOpts[0]), G.makeSmartBot(engine, botOpts[1])];
  const res = { name, N, wins: [0, 0], firstWins: 0, reasons: {}, rounds: [], caps: 0, crashes: 0,
    flow: {}, heroDeaths: 0, bossKills: 0, heroesReward: 0, roomsCleared: 0, flees: 0, endLoot: [],
    dmgEnc: 0, dmgCombat: 0, absorbed: 0, playerHits: 0, blankHits: 0, monsterLoot: 0, steals: 0, reached: {}, lootAt: {} , stashHits: 0, idleTurns: 0, turnsTotal: 0, decisions: 0,
    plays: 0, revives: 0, reviveOffers: 0, skips: 0, reactions: 0, hands: 0, handsNoHero: 0, mulls: 0, mullGames: 0, moreMullWins: 0, moreMullGames: 0, zeroHeroPlayers: 0, zeroHeroWins: 0, players: 0 };
  for (let g = 0; g < N; g++) {
    let s;
    try {
      s = engine.newGame({ seed: seed0 + g, decks: decks ? decks.map((d, i) => d ? archDeck(d, seed0 + g * 7 + i) : null) : undefined });
      if (variant.mids !== undefined) s.players.forEach(P => { P.encDeck = P.encDeck.slice(0, variant.mids).concat(P.encDeck.slice(-1)); });
      let n = 0, opened = false;
      const zero = [false, false];
      while (!s.winner && n++ < 6000 && s.turn < 200) {
        if (!opened && s.setup && s.setup.mull) { // first look at the opening hands, before any mulligan
          opened = true;
          s.players.forEach(P => { res.hands++; if (!P.hand.some(u => engine.def(s, u).type === 'Hero')) res.handsNoHero++; });
        }
        if (s.phase === 'precombat' && !s.pending && !engine.api.heroes(s, s.active).some(u => engine.alive(s, u))) zero[s.active] = true;
        const p = engine.actor(s);
        const a = bots[p](s);
        if (!a) throw new Error('no action');
        if (engine.legalActions(s).length > 1) res.decisions++;
        s = engine.apply(s, a);
      }
      if (!s.winner) { res.caps++; continue; }
      const mull = s.setup && s.setup.mull ? s.setup.mull : [0, 0];
      res.mulls += mull[0] + mull[1]; if (mull[0] + mull[1]) res.mullGames++;
      if (mull[0] !== mull[1]) { res.moreMullGames++; if (s.winner.player === (mull[0] > mull[1] ? 0 : 1)) res.moreMullWins++; }
      [0, 1].forEach(q => { res.players++; if (zero[q]) { res.zeroHeroPlayers++; if (s.winner.player === q) res.zeroHeroWins++; } });
      res.wins[s.winner.player]++;
      if (s.winner.player === s.first) res.firstWins++;
      res.archWins = res.archWins || [0, 0]; res.archWins[s.winner.player]++;
      const why = /0 loot/.test(s.winReason) ? 'opponent at 0 loot' : 'loot win';
      res.reasons[why] = (res.reasons[why] || 0) + 1;
      res.rounds.push(Math.ceil(s.turn / 2));
      res.turnsTotal += s.turn;
      res.endLoot.push(s.players[s.winner.player].loot, s.players[1 - s.winner.player].loot);
      // parse the log
      let lastTurn = 0, actedThisTurn = false;
      s.log.forEach(l => {
        let m = l.text.match(/ (gains|loses) (\d+) loot(?: \((.*)\))?\. Now/);
        if (m) {
          const k = bucket(m[3]); const v = (m[1] === 'gains' ? 1 : -1) * +m[2];
          res.flow[k] = (res.flow[k] || 0) + v;
        }
        if (/ plays /.test(l.text)) res.plays++;
        if (/ is saved with /.test(l.text)) res.revives++;
        if (/about to die\. Pay/.test(l.text) || / is saved with | lets their last Hero go/.test(l.text)) res.reviveOffers++;
        if (/has no Reactions, so it is skipped/.test(l.text)) res.skips++;
        if (/^Reaction Phase: .* may react/.test(l.text)) res.reactions++;
        if (/ dies\./.test(l.text) && !/Human Soldier|token/.test(l.text)) res.heroDeaths++;
        if (/takes The Heroes' Reward/.test(l.text)) res.heroesReward++;
        if (/Huge Red Dragon is defeated/.test(l.text)) res.bossKills++;
        if (/ Flees /.test(l.text)) res.flees++;
        if (/^\(sim\) Last hit/.test(l.text)) res.steals++;
        if (/ gains \d+ loot \(Reward: /.test(l.text)) res.kills = (res.kills || 0) + 1;
        if (/hits the Stash/.test(l.text)) res.stashHits++;
        m = l.text.match(/^(.*?) takes (\d+) (encounter|combat|magic) damage(?: \((\d+) to Armor\))?/);
        if (m && !MON.has(m[1].replace(/ \d+$/, ''))) {
          const ab = +(m[4] || 0);
          if (m[3] === 'encounter') res.dmgEnc += +m[2] - ab; else { res.dmgCombat += +m[2] - ab; res.playerHits++; if (ab >= +m[2]) res.blankHits++; }
          res.absorbed += ab;
        }
        if (m && MON.has(m[1].replace(/ \d+$/, '')) && m[3] !== 'encounter') { /* monster hit */ }
        if (/Reward|slew the last|Zayvrot defeated|hit the Loot Goblin/.test(l.text) && / gains (\d+) loot/.test(l.text)) res.monsterLoot += +l.text.match(/ gains (\d+) loot/)[1];
        m = l.text.match(/ flips (.*) \((.*)\)\./);
        if (m) res.reached[m[2]] = (res.reached[m[2]] || 0) + 1;
      });
    } catch (e) {
      res.crashes++;
      if (res.crashes < 3) console.log(name, 'crash seed', seed0 + g, e.message, e.stack.split('\n')[1]);
    }
  }
  return res;
}

function pct(a, b) { return b ? Math.round(100 * a / b) + '%' : '-'; }
function med(a) { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : 0; }
function q(a, f) { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.floor(b.length * f)] : 0; }
function report(r) {
  const done = r.N - r.caps - r.crashes;
  const out = [];
  out.push(`== ${r.name}: ${r.N} games, ${r.crashes} crashed, ${r.caps} hit the 150-round cap`);
  out.push(`  Rounds (each player 1 turn): median ${med(r.rounds)}, 10th pct ${q(r.rounds, 0.1)}, 90th pct ${q(r.rounds, 0.9)}`);
  out.push(`  Win reasons: ${Object.entries(r.reasons).map(([k, v]) => `${k} ${pct(v, done)}`).join(', ')}`);
  out.push(`  First player wins ${pct(r.firstWins, done)}. P1 vs P2 wins ${r.wins[0]}-${r.wins[1]}`);
  out.push(`  Per game: Hero deaths ${(r.heroDeaths / done).toFixed(1)}, Flees ${(r.flees / done).toFixed(1)}, Boss kills ${(r.bossKills / done).toFixed(2)}, Heroes' Reward ${(r.heroesReward / done).toFixed(2)}, Stash hits ${(r.stashHits / done).toFixed(1)}`);
  out.push(`  Damage to Heroes and Companions (to Health): from Encounters ${(r.dmgEnc / done).toFixed(0)}, from player attacks ${(r.dmgCombat / done).toFixed(0)} per game. Stopped by Armor ${(r.absorbed / done).toFixed(0)}. Player hits ${(r.playerHits / done).toFixed(1)}, fully blocked ${pct(r.blankHits, r.playerHits)}`);
  out.push(`  Loot from monsters per game (both players) ${(r.monsterLoot / done).toFixed(1)}. Monsters killed for a Reward ${((r.kills || 0) / done).toFixed(1)}, finished by the player who dealt less of the damage ${pct(r.steals, r.kills || 0)}`);
  out.push(`  Rooms flipped per game: ${Object.entries(r.reached).map(([k, v]) => `${k} ${(v / done).toFixed(1)}`).join(', ')}`);
  if (r.hands) out.push(`  Opening hands with no Hero: ${pct(r.handsNoHero, r.hands)}. Mulligans per game ${(r.mulls / done).toFixed(2)} (games with any: ${pct(r.mullGames, done)}). Player who mulliganed more wins ${pct(r.moreMullWins, r.moreMullGames)} of ${r.moreMullGames}`);
  out.push(`  Cards played per player per game ${(r.plays / done / 2).toFixed(1)}. Last-Hero saves per game ${(r.revives / done).toFixed(2)} (offers ${(r.reviveOffers / done).toFixed(2)}). Reaction Phases skipped ${pct(r.skips, r.skips + r.reactions)}`);
  out.push(`  Players with a 0-Hero turn: ${pct(r.zeroHeroPlayers, r.players)}, and they win ${pct(r.zeroHeroWins, r.zeroHeroPlayers)}`);
  out.push(`  Loot flow per game (both players): ` + Object.entries(r.flow).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${(v / done).toFixed(1)}`).join(', '));
  return out.join('\n');
}

module.exports = { runSet, report, G, db, archDeck, ARCH };

if (require.main === module) {
  const N = parseInt(process.argv[2] || '400', 10);
  const sc = process.argv[3] || 'all';
  const B = { style: 'balanced' };
  const sets = {
    base: [{}, [B, B]],
    armorOn: [{ encounterIgnoresArmor: false }, [B, B]],
    aggroVsPve: [{}, [{ style: 'aggro' }, { style: 'pve' }]],
    pveVsAggro: [{}, [{ style: 'pve' }, { style: 'aggro' }]],
    balVsPve: [{}, [B, { style: 'pve' }]],
    pveVsPve: [{}, [{ style: 'pve' }, { style: 'pve' }]],
    aggroVsAggro: [{}, [{ style: 'aggro' }, { style: 'aggro' }]],
    r31quick: [{ R31_meleeIsMain: false }, [B, B]],
    r31noTurn1: [{ R31_startersActTurn1: false }, [B, B]],
    r32carry: [{ R32_revertCarriesDamage: true }, [B, B]],
    counterAny: [{ gap_counterOnlyAttackers: false }, [B, B]],
    win40: [{ winLoot: 40 }, [B, B]],
    start15: [{ startingLoot: 15 }, [B, B]],
    heroCost3: [{ blankHeroCost: 3 }, [B, B]],
    rewardsX2: [{}, [B, B], { rewardMult: 2 }],
    rewardsX2aggroVsPve: [{}, [{ style: 'aggro' }, { style: 'pve' }], { rewardMult: 2 }],
    rewardsX2pveVsAggro: [{}, [{ style: 'pve' }, { style: 'aggro' }], { rewardMult: 2 }],
    killGain1aggroVsPve: [{ heroKillGain: 1 }, [{ style: 'aggro' }, { style: 'pve' }]],
    killGain1pveVsAggro: [{ heroKillGain: 1 }, [{ style: 'pve' }, { style: 'aggro' }]],
    shortDungeon: [{}, [B, B], { mids: 4 }],
    shortDungeonX2: [{}, [B, B], { mids: 4, rewardMult: 2 }],
  };
  // Since 2.3 the data already has Mitch's test 3 numbers (2 loot per 5 Health, Hero swing 2), so the
  // old 2.2 'mitch' tests no longer apply (results kept in greed-2.2-sims.md). 'current' = the doc as is.
  // Run: node tests/balance.js 1000 current
  const S = { suspendedCards: 'beastman' };
  const mitch = {
    cur_mirror: [S, [B, B]],
    cur_pveVsAggro: [S, [{ style: 'pve' }, { style: 'aggro' }]],
    cur_aggroVsPve: [S, [{ style: 'aggro' }, { style: 'pve' }]],
  };
  // Proposed 2.4 setup (1 starting Hero picked from the deck) against the 2.3 setup (4 starters).
  // Run: node tests/balance.js 1000 setup
  const S4 = Object.assign({}, S, { startingHeroes: 4 });
  const setup = {
    start1_mirror: [S, [B, B]], start4_mirror: [S4, [B, B]],
    start1_aggroVsPve: [S, [{ style: 'aggro' }, { style: 'pve' }]], start4_aggroVsPve: [S4, [{ style: 'aggro' }, { style: 'pve' }]],
  };
  // Mulligan (Proposed 2.4, Pokemon style) on and off. Random test decks, and a Hero-light deck with only 4 Heroes.
  // Run: node tests/balance.js 1000 mulligan
  const M0 = Object.assign({}, S, { mulligan: false });
  const mulligan = {
    mull_off_random: [M0, [B, B]], mull_on_random: [S, [B, B]],
    mull_off_lean4: [M0, [B, B], { decks: ['lean4', 'lean4'] }], mull_on_lean4: [S, [B, B], { decks: ['lean4', 'lean4'] }],
    mull_off_warrior: [M0, [B, B], { decks: ['warrior', 'warrior'] }], mull_on_warrior: [S, [B, B], { decks: ['warrior', 'warrior'] }],
    mull_bonus0_lean4: [Object.assign({}, S, { mulliganBonus: 0 }), [B, B], { decks: ['lean4', 'lean4'] }],
  };
  // Round 2 of Proposed 2.4 (Nov 29 2026): 75 loot, rooms before the draw, mulligan +1 per mulligan,
  // higher card costs (costPlus) and paying to save your last Hero (reviveCost). Run: node tests/balance.js 400 round2
  const R0 = Object.assign({}, S, { costPlus: 0, lastHeroRevive: false });
  const W = { decks: ['warrior', 'warrior'] };
  const round2 = {
    r2_cost0_noRevive: [R0, [B, B]], r2_cost1_noRevive: [Object.assign({}, R0, { costPlus: 1 }), [B, B]], r2_cost2_noRevive: [Object.assign({}, R0, { costPlus: 2 }), [B, B]],
    r2_cost1_revive2: [Object.assign({}, S, { costPlus: 1, reviveCost: 2 }), [B, B]], r2_cost1_revive3: [Object.assign({}, S, { costPlus: 1, reviveCost: 3 }), [B, B]],
    r2_cost1_revive5: [Object.assign({}, S, { costPlus: 1, reviveCost: 5 }), [B, B]],
    r2w_cost0_noRevive: [R0, [B, B], W], r2w_cost1_noRevive: [Object.assign({}, R0, { costPlus: 1 }), [B, B], W], r2w_cost2_noRevive: [Object.assign({}, R0, { costPlus: 2 }), [B, B], W],
    r2w_cost1_revive3: [Object.assign({}, S, { costPlus: 1, reviveCost: 3 }), [B, B], W], r2w_cost1_revive5: [Object.assign({}, S, { costPlus: 1, reviveCost: 5 }), [B, B], W],
    r2_cost1_rev3_lim1: [Object.assign({}, S, { costPlus: 1, reviveCost: 3, reviveLimit: 1 }), [B, B]], r2_cost1_rev3_lim2: [Object.assign({}, S, { costPlus: 1, reviveCost: 3, reviveLimit: 2 }), [B, B]],
    r2w_cost1_rev3_lim1: [Object.assign({}, S, { costPlus: 1, reviveCost: 3, reviveLimit: 1 }), [B, B], W], r2w_cost1_rev3_lim2: [Object.assign({}, S, { costPlus: 1, reviveCost: 3, reviveLimit: 2 }), [B, B], W],
    r2w_cost1_rev2_lim1: [Object.assign({}, S, { costPlus: 1, reviveCost: 2, reviveLimit: 1 }), [B, B], W],
    r2_lean_cost1_rev3_lim1: [Object.assign({}, S, { costPlus: 1, reviveCost: 3, reviveLimit: 1 }), [B, B], { decks: ['lean4', 'lean4'] }],
    r2_lean_cost0_noRevive: [R0, [B, B], { decks: ['lean4', 'lean4'] }],
    r2_lean_cost1_noRevive: [Object.assign({}, R0, { costPlus: 1 }), [B, B], { decks: ['lean4', 'lean4'] }],
    r2_lean_cost0_rev3_lim1: [Object.assign({}, S, { costPlus: 0, reviveCost: 3, reviveLimit: 1 }), [B, B], { decks: ['lean4', 'lean4'] }],
    r2_aggroVsPve: [S, [{ style: 'aggro' }, { style: 'pve' }]], r2_pveVsAggro: [S, [{ style: 'pve' }, { style: 'aggro' }]],
  };
  // Guild hotfix (from Mitch, Nov 29 2026): 1 extra loot per 2 Guild Heroes in the Start Phase (new)
  // against the 2.3 rule, 1 loot per different Guild race at the end of the turn (old). Run: node tests/balance.js 400 guild
  const GO = Object.assign({}, S, { guildPerHeroes: 0 });
  const guild = {
    guild_old_random: [GO, [B, B]], guild_new_random: [S, [B, B]],
    guild_old_mirror: [GO, [B, B], { decks: ['guild', 'guild'] }], guild_new_mirror: [S, [B, B], { decks: ['guild', 'guild'] }],
    guild_old_vsWarrior: [GO, [B, B], { decks: ['guild', 'warrior'] }], guild_new_vsWarrior: [S, [B, B], { decks: ['guild', 'warrior'] }],
    guild_old_warriorVs: [GO, [B, B], { decks: ['warrior', 'guild'] }], guild_new_warriorVs: [S, [B, B], { decks: ['warrior', 'guild'] }],
  };
  // Backlog 8 (Nov 30 2026): how much Armor matters, and other ways it could work. Sim tests only.
  // Run: node tests/balance.js 400 armor
  const AG = { aggro: { style: 'aggro' }, pve: { style: 'pve' } };
  const armor = {
    a_now: [S, [B, B]], a_now_aggroVsPve: [S, [AG.aggro, AG.pve]],
    a_encHitsArmor: [Object.assign({}, S, { encounterIgnoresArmor: false }), [B, B]],
    a_encHitsArmor_aggroVsPve: [Object.assign({}, S, { encounterIgnoresArmor: false }), [AG.aggro, AG.pve]],
    a_noArmor: [S, [B, B], { armorMult: 0 }], a_noArmor_aggroVsPve: [S, [AG.aggro, AG.pve], { armorMult: 0 }],
    a_halfArmor: [S, [B, B], { armorMult: 0.5 }], a_halfArmor_aggroVsPve: [S, [AG.aggro, AG.pve], { armorMult: 0.5 }],
    a_noRefresh: [Object.assign({}, S, { armorRefresh: 'never' }), [B, B]], a_noRefresh_aggroVsPve: [Object.assign({}, S, { armorRefresh: 'never' }), [AG.aggro, AG.pve]],
    a_gearArmorVsEnc: [Object.assign({}, S, { encounterHitsGearArmor: true }), [B, B]], a_gearArmorVsEnc_aggroVsPve: [Object.assign({}, S, { encounterHitsGearArmor: true }), [AG.aggro, AG.pve]],
    a_refreshOppTurn: [Object.assign({}, S, { armorRefresh: 'oppTurn' }), [B, B]],
  };
  // Gear test: the same Warrior deck with 9 Armor Gear or 9 Weapon Gear (both 1 loot = 1 stat). The bot
  // values both stats the same here (armW 1.2) so it plays each deck's Gear. Both seats. Run: ... armorgear
  const EQ = { style: 'balanced', armW: 1.2 };
  const armorgear = {
    g_armorVsWeapon: [S, [EQ, EQ], { decks: ['gearArmor', 'gearWeapon'] }], g_weaponVsArmor: [S, [EQ, EQ], { decks: ['gearWeapon', 'gearArmor'] }],
    g_armorVsWeapon_encHits: [Object.assign({}, S, { encounterIgnoresArmor: false }), [EQ, EQ], { decks: ['gearArmor', 'gearWeapon'] }],
    g_weaponVsArmor_encHits: [Object.assign({}, S, { encounterIgnoresArmor: false }), [EQ, EQ], { decks: ['gearWeapon', 'gearArmor'] }],
    g_armorVsWeapon_aggro: [S, [{ style: 'aggro', armW: 1.2 }, { style: 'aggro', armW: 1.2 }], { decks: ['gearArmor', 'gearWeapon'] }], g_weaponVsArmor_aggro: [S, [{ style: 'aggro', armW: 1.2 }, { style: 'aggro', armW: 1.2 }], { decks: ['gearWeapon', 'gearArmor'] }],
    g_armorVsWeapon_gearEnc: [Object.assign({}, S, { encounterHitsGearArmor: true }), [EQ, EQ], { decks: ['gearArmor', 'gearWeapon'] }], g_weaponVsArmor_gearEnc: [Object.assign({}, S, { encounterHitsGearArmor: true }), [EQ, EQ], { decks: ['gearWeapon', 'gearArmor'] }],
    g_armorFreeVsWeapon: [S, [EQ, EQ], { decks: ['gearArmor', 'gearWeapon'], armorGearFree: true }], g_weaponVsArmorFree: [S, [EQ, EQ], { decks: ['gearWeapon', 'gearArmor'], armorGearFree: true }],
    g_armorX2VsWeapon: [S, [EQ, EQ], { decks: ['gearArmor', 'gearWeapon'], gearArmorMult: 2 }], g_weaponVsArmorX2: [S, [EQ, EQ], { decks: ['gearWeapon', 'gearArmor'], gearArmorMult: 2 }],
    g_armorX3VsWeapon: [S, [EQ, EQ], { decks: ['gearArmor', 'gearWeapon'], gearArmorMult: 3 }], g_weaponVsArmorX3: [S, [EQ, EQ], { decks: ['gearWeapon', 'gearArmor'], gearArmorMult: 3 }],
  };
  // Backlog 13 (Nov 30 2026): one shared Encounter in the middle for both players. Sim tests only.
  // Run: node tests/balance.js 400 shared
  const SH = Object.assign({}, S, { sharedEncounter: true });
  const sharedSets = {
    s_now: [S, [B, B]], s_now_aggroVsPve: [S, [AG.aggro, AG.pve]], s_now_pveVsAggro: [S, [AG.pve, AG.aggro]],
    s_shared8: [SH, [B, B]],
    s_shared16: [Object.assign({}, SH, { sharedMids: 16 }), [B, B]],
    s_shared8_hp15: [SH, [B, B], { healthMult: 1.5 }],
    s_shared8_hp2: [SH, [B, B], { healthMult: 2 }],
    s_shared8_hp15_rw15: [SH, [B, B], { healthMult: 1.5, rewardMult: 1.5 }],
    s_shared8_hp2_rw2: [SH, [B, B], { healthMult: 2, rewardMult: 2 }],
    s_shared16_hp15_rw15: [Object.assign({}, SH, { sharedMids: 16 }), [B, B], { healthMult: 1.5, rewardMult: 1.5 }],
    s_shared8_hp15_rw15_aggroVsPve: [SH, [AG.aggro, AG.pve], { healthMult: 1.5, rewardMult: 1.5 }],
    s_shared8_hp15_rw15_pveVsAggro: [SH, [AG.pve, AG.aggro], { healthMult: 1.5, rewardMult: 1.5 }],
    s_shared8_aggroVsPve: [SH, [AG.aggro, AG.pve]], s_shared8_pveVsAggro: [SH, [AG.pve, AG.aggro]],
    s_shared16_aggroVsPve: [Object.assign({}, SH, { sharedMids: 16 }), [AG.aggro, AG.pve]], s_shared16_pveVsAggro: [Object.assign({}, SH, { sharedMids: 16 }), [AG.pve, AG.aggro]],
    s_shared12: [Object.assign({}, SH, { sharedMids: 12 }), [B, B]],
    s_shared12_hp15_rw15: [Object.assign({}, SH, { sharedMids: 12 }), [B, B], { healthMult: 1.5, rewardMult: 1.5 }],
  };
  Object.assign(sets, mitch, setup, mulligan, round2, guild, armor, armorgear, sharedSets);
  const groups = { current: mitch, setup, mulligan, round2, guild, armor, armorgear, shared: sharedSets };
  Object.entries(sets).forEach(([k, [cfg, bo, variant]]) => {
    if (groups[sc] ? !(k in groups[sc]) : (sc !== 'all' && sc !== k)) return;
    if (sc === 'all' && (k in mitch || k in setup || k in mulligan || k in round2 || k in guild || k in armor || k in armorgear || k in sharedSets)) return;
    console.log(report(runSet(k, cfg, bo, N, 77000, variant && variant.decks, variant)));
  });
}

// Archetype matchups: node tests/balance.js 300 arch
if (require.main === module && process.argv[3] === 'arch') {
  const N = parseInt(process.argv[2] || '300', 10);
  const names = Object.keys(ARCH).concat(['random']);
  const B = { style: 'balanced' };
  for (const a of names) {
    const row = [];
    for (const b of names) {
      if (a === b) { row.push(`${b} -`); continue; }
      // play both seats so first-player edge cancels
      const r1 = runSet(a + 'v' + b, {}, [B, B], N / 2, 91000, [a === 'random' ? null : a, b === 'random' ? null : b]);
      const r2 = runSet(b + 'v' + a, {}, [B, B], N / 2, 93000, [b === 'random' ? null : b, a === 'random' ? null : a]);
      const w = r1.wins[0] + r2.wins[1], t = r1.wins[0] + r1.wins[1] + r2.wins[0] + r2.wins[1];
      row.push(`${b} ${Math.round(100 * w / t)}%`);
    }
    console.log(`${a} win rate vs: ${row.join(', ')}`);
  }
}
