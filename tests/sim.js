// Bot-vs-bot smoke test. Run: node tests/sim.js [games]
// Checks every game ends, no crashes, loot never negative, no cards lost, no two legal moves share a key.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
['csv', 'data', 'config', 'engine', 'effects', 'bot'].forEach(f => require(path.join(root, 'src', f + '.js')));
const G = globalThis.Greed;
const rd = f => fs.readFileSync(path.join(root, 'data', f), 'utf8');
const db = G.loadData({ cards: rd('cards.csv'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });
const engine = G.createEngine(db, {});
const N = parseInt(process.argv[2] || '300', 10);

function countCards(s, p) {
  const P = s.players[p];
  let n = P.deck.length + P.hand.length + P.stash.length + P.exhausted.length + P.traps.length;
  P.party.forEach(u => { const o = s.objs[u]; if (o.kind === 'card') n++; n += (o.gear || []).filter(g => s.objs[g] && s.objs[g].kind !== 'token').length + (o.subclass ? 1 : 0) + (o.heroic ? 1 : 0); });
  return n;
}
let fails = 0; const reasons = {}; const turns = []; let stalls = 0; let actionsTotal = 0;
for (let g = 0; g < N; g++) {
  let seed = 1000 + g, r = seed;
  const rnd = () => { r = (r * 1103515245 + 12345) % 2147483648; return r / 2147483648; };
  let s;
  try {
    s = engine.newGame({ seed });
    let steps = 0;
    while (!s.winner && steps < 20000 && s.turn < 400) {
      const a = G.randomBot(engine, s, rnd);
      if (!a) throw new Error('No legal actions in phase ' + s.phase + (s.pending ? ' pending ' + s.pending.handler : ''));
      // every legal move has its own key, or tapping one could play another (Worm, Nov 30 2026)
      const keys = new Map();
      engine.legalActions(s).forEach(x => { const k = G.moveKey(x), y = keys.get(k); if (y) throw new Error(`Two moves share a key: "${y.label}" and "${x.label}"`); keys.set(k, x); });
      s = engine.apply(s, a); steps++;
      for (const p of [0, 1]) {
        if (s.players[p].loot < 0 || !Number.isInteger(s.players[p].loot)) throw new Error('Bad loot ' + s.players[p].loot);
        const c = countCards(s, p);
        if (c !== 40) throw new Error(`Card count ${c} for player ${p} after ${JSON.stringify(a)}`);
      }
      Object.values(s.objs).forEach(o => { if (o.damage !== undefined && isNaN(o.damage)) throw new Error('NaN damage'); });
    }
    actionsTotal += steps;
    if (!s.winner) { stalls++; continue; }
    const why = s.winReason.replace(/\d+/g, 'N').replace(/^.*started their turn with N loot$/, 'opponent at 0 loot');
    reasons[why] = (reasons[why] || 0) + 1;
    turns.push(s.turn);
  } catch (e) {
    fails++;
    if (fails <= 5) { console.log(`Game seed ${seed} crashed: ${e.message}`); if (s) console.log(s.log.slice(-8).map(l => '  ' + l.text).join('\n')); console.log(e.stack.split('\n').slice(1, 4).join('\n')); }
  }
}
turns.sort((a, b) => a - b);
console.log(`${N} games, ${fails} crashed, ${stalls} hit the 400-turn cap.`);
console.log('Win reasons:', reasons);
if (turns.length) console.log(`Turns: median ${turns[Math.floor(turns.length / 2)]}, min ${turns[0]}, max ${turns[turns.length - 1]}. Avg actions/game ${Math.round(actionsTotal / N)}.`);
process.exitCode = fails ? 1 : 0;

// Also run a few games with every open-ruling switch flipped, so each flag stays crash-free.
const flipped = {};
G.CONFIG_FLAGS.forEach(f => { if (typeof f.def === 'boolean') flipped[f.key] = !f.def; });
const e2 = G.createEngine(db, flipped);
let f2 = 0;
for (let g = 0; g < 50; g++) {
  let s = e2.newGame({ seed: 5000 + g }), n = 0;
  try { while (!s.winner && n++ < 20000 && s.turn < 400) s = e2.apply(s, G.randomBot(e2, s)); }
  catch (e) { f2++; if (f2 < 3) console.log('Flipped-flags crash:', e.message); }
}
console.log(`Flipped flags: 50 games, ${f2} crashed.`);
if (f2) process.exitCode = 1;

// Starting Heroes: 2.3 setup (4 starters) and 2 picks, so every setup path stays crash-free and keeps 40 cards.
let f3 = 0;
for (const n of [4, 2]) {
  const e3 = G.createEngine(db, { startingHeroes: n });
  for (let g = 0; g < 30; g++) {
    let s = e3.newGame({ seed: 7000 + g }), k = 0;
    try {
      while (!s.winner && k++ < 20000 && s.turn < 400) {
        s = e3.apply(s, G.randomBot(e3, s));
        if (s.turn === 1 && s.phase !== 'setup' && s.players.some(P => P.party.length < Math.min(n, 4) && P.exhausted.length === 0)) throw new Error('missing starting Heroes');
        for (const p of [0, 1]) if (countCards(s, p) !== 40) throw new Error('card count ' + countCards(s, p));
      }
    } catch (e) { f3++; if (f3 < 3) console.log(`startingHeroes ${n} crash:`, e.message); }
  }
}
console.log(`Starting Heroes 4 and 2: 60 games, ${f3} crashed.`);
if (f3) process.exitCode = 1;
