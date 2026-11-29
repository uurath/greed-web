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
  if (/hits the Stash/.test(why)) return 'Stash hits (loss)';
  if (/Bellowing Pit/.test(why)) return 'Bellowing Pit (loss)';
  if (/exhausted a card/.test(why)) return 'Draw Phase exhaust';
  return 'card costs';
}

// Archetype decks (40 cards: 4 starters + 36). Encounter decks stay random.
const ARCH = {
  beastman: { start: ['beastman', 'gutsmack', 'rix-the-ready', 'bonnie-big-back'],
    main: ['beastman', 'beastman', ...rep(['whip', 'javelin', 'sickle', 'bow', 'one-handed-sword', 'spear', 'battle-axe', 'knife', 'crossbow', 'helmet'], 3), 'berserker', 'berserker', 'barbarian', 'fili-fireforge'] },
  guild: { start: ['fili-fireforge', 'bonnie-big-back', 'zed-the-ripper', 'morwen'],
    main: [...rep(['luva-lightfist', 'fili-fireforge', 'bonnie-big-back', 'zed-the-ripper', 'morwen'], 2), ...rep(['one-handed-sword', 'sickle', 'bow', 'helmet', 'ring-armor', 'spear', 'battle-axe', 'berserker'], 3), 'gladiator', 'barbarian'] },
  warrior: { start: ['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'],
    main: [...rep(['berserker', 'battle-axe', 'full-plate', 'tower-shield', 'one-handed-sword', 'ring-armor', 'spear', 'helmet', 'crossbow', 'sickle'], 3), 'gladiator', 'barbarian', 'wizard-slayer', 'gutsmack', 'rix-the-ready', 'bonnie-big-back'] },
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
  if (variant.rewardMult) { // test richer monsters without touching the CSV
    dbv = JSON.parse(JSON.stringify(db));
    Object.values(dbv.encounters).forEach(e => e.monsters.forEach(m => { m.reward = Math.round(m.reward * variant.rewardMult); }));
  }
  const engine = G.createEngine(dbv, cfg);
  const bots = [G.makeSmartBot(engine, botOpts[0]), G.makeSmartBot(engine, botOpts[1])];
  const res = { name, N, wins: [0, 0], firstWins: 0, reasons: {}, rounds: [], caps: 0, crashes: 0,
    flow: {}, heroDeaths: 0, bossKills: 0, heroesReward: 0, roomsCleared: 0, flees: 0, endLoot: [],
    dmgEnc: 0, dmgCombat: 0, reached: {}, lootAt: {} , stashHits: 0, idleTurns: 0, turnsTotal: 0, decisions: 0 };
  for (let g = 0; g < N; g++) {
    let s;
    try {
      s = engine.newGame({ seed: seed0 + g, decks: decks ? decks.map((d, i) => d ? archDeck(d, seed0 + g * 7 + i) : null) : undefined });
      if (variant.mids !== undefined) s.players.forEach(P => { P.encDeck = P.encDeck.slice(0, variant.mids).concat(P.encDeck.slice(-1)); });
      let n = 0;
      while (!s.winner && n++ < 6000 && s.turn < 200) {
        const p = engine.actor(s);
        const a = bots[p](s);
        if (!a) throw new Error('no action');
        if (engine.legalActions(s).length > 1) res.decisions++;
        s = engine.apply(s, a);
      }
      if (!s.winner) { res.caps++; continue; }
      res.wins[s.winner.player]++;
      if (s.winner.player === s.first) res.firstWins++;
      res.archWins = res.archWins || [0, 0]; res.archWins[s.winner.player]++;
      const why = /0 loot/.test(s.winReason) ? 'opponent at 0 loot' : /Boss/.test(s.winReason) ? 'Boss' : 'loot target';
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
        if (/ dies\./.test(l.text) && !/Human Soldier|token/.test(l.text)) res.heroDeaths++;
        if (/takes The Heroes' Reward/.test(l.text)) res.heroesReward++;
        if (/Huge Red Dragon is defeated/.test(l.text)) res.bossKills++;
        if (/ Flees /.test(l.text)) res.flees++;
        if (/hits the Stash/.test(l.text)) res.stashHits++;
        m = l.text.match(/^(.*?) takes (\d+) (encounter|combat) damage/);
        if (m && !MON.has(m[1].replace(/ \d+$/, ''))) { if (m[3] === 'encounter') res.dmgEnc += +m[2]; else res.dmgCombat += +m[2]; }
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
  out.push(`  Rounds (each player 1 turn): median ${med(r.rounds)}, 10th pct ${q(r.rounds, 0.1)}, 90th pct ${q(r.rounds, 0.9)}, in 8-12: ${pct(r.rounds.filter(x => x >= 8 && x <= 12).length, r.rounds.length)}`);
  out.push(`  Win reasons: ${Object.entries(r.reasons).map(([k, v]) => `${k} ${pct(v, done)}`).join(', ')}`);
  out.push(`  First player wins ${pct(r.firstWins, done)}. P1 vs P2 wins ${r.wins[0]}-${r.wins[1]}`);
  out.push(`  Per game: Hero deaths ${(r.heroDeaths / done).toFixed(1)}, Flees ${(r.flees / done).toFixed(1)}, Boss kills ${(r.bossKills / done).toFixed(2)}, Heroes' Reward ${(r.heroesReward / done).toFixed(2)}, Stash hits ${(r.stashHits / done).toFixed(1)}`);
  out.push(`  Damage to Heroes and Companions: from Encounters ${(r.dmgEnc / done).toFixed(0)}, from player attacks ${(r.dmgCombat / done).toFixed(0)} per game`);
  out.push(`  Rooms flipped per game: ${Object.entries(r.reached).map(([k, v]) => `${k} ${(v / done).toFixed(1)}`).join(', ')}`);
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
  // Game length ideas (Mitch's goal: 8-12 rounds). Run: node tests/balance.js 400 length
  const len = {
    L0_base: [S, [B, B]],
    L1_win75: [{ ...S, winLoot: 75 }, [B, B]],
    L2_win100: [{ ...S, winLoot: 100 }, [B, B]],
    L3_counterFree: [{ ...S, counterattackCost: 0 }, [B, B]],
    L4_counterFreeHeroes: [{ ...S, counterattackCost: 0, counterHeroesOnly: true }, [B, B]],
    L5_counterFreeHeroes_win75: [{ ...S, counterattackCost: 0, counterHeroesOnly: true, winLoot: 75 }, [B, B]],
    L6_bossWins_win100: [{ ...S, bossKillEnds: 1, winLoot: 100 }, [B, B]],
    L7_bossWins_win100_6rooms: [{ ...S, bossKillEnds: 1, winLoot: 100 }, [B, B], { mids: 4 }],
    L8_bossMostLoot_win100_6rooms: [{ ...S, bossKillEnds: 2, winLoot: 100 }, [B, B], { mids: 4 }],
    L9_noTurn1Limit: [{ ...S, firstTurnMonstersOnly: false }, [B, B]],
  };
  Object.assign(sets, len);
  Object.assign(sets, mitch);
  Object.entries(sets).forEach(([k, [cfg, bo, variant]]) => {
    if (sc === 'current' ? !(k in mitch) : sc === 'length' ? !(k in len) : (sc !== 'all' && sc !== k)) return;
    if (sc === 'all' && (k in mitch || k in len)) return;
    console.log(report(runSet(k, cfg, bo, N, 77000, null, variant)));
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
