// AI opponent check. Run: node tests/ai.js [games] [levelA] [levelB]
// Plays levelA against levelB with seats swapped every game (so going first evens out)
// and prints levelA's win rate, game length and how long the AI takes per move.
// With no levels it runs the standard ladder: the in-game AI (default) against Normal (the test
// bot) and Hard, and Normal against Random.
// Exits non-zero on a crash, an illegal move or a stuck game.
const path = require('path');
const root = path.join(__dirname, '..');
const { G, db } = require('./balance.js');
require(path.join(root, 'src', 'ai.js'));

function match(N, la, lb, cfg, seed0) {
  const engine = G.createEngine(db, cfg || {});
  const r = { la, lb, N, wins: 0, losses: 0, stuck: 0, rounds: [], ms: 0, moves: 0, firstWins: 0 };
  for (let g = 0; g < N; g++) {
    const seed = (seed0 || 52000) + g;
    // seat A alternates so first-player edge cancels
    const seatA = g % 2;
    const bots = [];
    bots[seatA] = G.makeAI(engine, la, { seed: seed * 3 + 1 });
    bots[1 - seatA] = G.makeAI(engine, lb, { seed: seed * 3 + 2 });
    let s = engine.newGame({ seed, names: ['A', 'B'] });
    let n = 0;
    while (!s.winner && n++ < 6000 && s.turn < 200) {
      const p = engine.actor(s);
      const t0 = Date.now();
      const a = bots[p](s);
      if (p === seatA) { const ms = Date.now() - t0; r.ms += ms; r.moves++; r.maxMs = Math.max(r.maxMs || 0, ms); }
      if (!a) throw new Error(`${la} vs ${lb} seed ${seed}: no move`);
      s = engine.apply(s, a); // throws on an illegal move
    }
    if (!s.winner) { r.stuck++; continue; }
    if (s.winner.player === seatA) r.wins++; else r.losses++;
    if (s.winner.player === s.first) r.firstWins++;
    r.rounds.push(Math.ceil(s.turn / 2));
  }
  return r;
}
function line(r) {
  const done = r.wins + r.losses;
  const med = r.rounds.slice().sort((x, y) => x - y)[Math.floor(r.rounds.length / 2)] || 0;
  // 95% margin on a win rate from done games
  const p = done ? r.wins / done : 0, m = done ? 1.96 * Math.sqrt(p * (1 - p) / done) : 0;
  return `${r.la} vs ${r.lb}: ${r.la} wins ${Math.round(100 * p)}% (+/- ${Math.round(100 * m)}) of ${done} games, ` +
    `${r.stuck} stuck, median ${med} rounds, first player wins ${done ? Math.round(100 * r.firstWins / done) : 0}%, ` +
    `${r.la} takes ${(r.ms / Math.max(1, r.moves)).toFixed(1)} ms per move (slowest ${r.maxMs || 0} ms)`;
}
// Fair play: Hard must pick the same move whatever the hidden cards really are. Swap the
// opponent's hand and deck cards around, reshuffle Hard's own deck, the Encounter decks and
// the dice, and check Hard's pick doesn't change.
function fairness(N) {
  const engine = G.createEngine(db, {});
  let checked = 0, differ = 0;
  for (let g = 0; g < N; g++) {
    const seed = 71000 + g;
    let s = engine.newGame({ seed });
    const normal = G.makeAI(engine, 'normal');
    let n = 0, rs = seed;
    const rnd = () => { rs = (rs * 1103515245 + 12345) % 2147483648; return rs / 2147483648; };
    const shuf = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    while (!s.winner && n++ < 3000 && s.turn < 30) {
      const p = engine.actor(s);
      if (p === 1 && s.phase !== 'setup' && engine.legalActions(s).length > 1 && rnd() < 0.3) {
        const alt = JSON.parse(JSON.stringify(s));
        const Q = alt.players[0];
        const hid = Q.hand.concat(Q.deck), ids = shuf(hid.map(u => alt.objs[u].id));
        hid.forEach((u, i) => { alt.objs[u].id = ids[i]; });
        shuf(alt.players[1].deck);
        alt.players.forEach(P => { if (P.encDeck.length > 2) { const b = P.encDeck.pop(); shuf(P.encDeck); P.encDeck.push(b); } });
        alt.rng = (alt.rng * 7 + 12345) >>> 0;
        const k = a => JSON.stringify(a);
        const x = G.makeAI(engine, 'hard', { seed: 5, samples: 2 })(s), y = G.makeAI(engine, 'hard', { seed: 5, samples: 2 })(alt);
        checked++; if (k(x) !== k(y)) differ++;
      }
      s = engine.apply(s, normal(s));
    }
  }
  return { checked, differ };
}
module.exports = { match, line, fairness };

if (require.main === module) {
  const N = parseInt(process.argv[2] || '40', 10);
  const pairs = process.argv[3] ? [[process.argv[3], process.argv[4] || 'normal']]
    : [['default', 'normal'], ['default', 'hard'], ['normal', 'random']];
  let bad = 0;
  if (!process.argv[3]) {
    const f = fairness(Math.max(4, Math.round(N / 10)));
    console.log(`Fair play: Hard picked the same move in ${f.checked - f.differ} of ${f.checked} positions when the hidden cards were swapped`);
    if (f.differ) bad++;
  }
  pairs.forEach(([a, b]) => {
    const r = match(N, a, b, {}, parseInt(process.argv[5] || '52000', 10));
    console.log(line(r));
    if (r.stuck) bad++;
  });
  process.exit(bad ? 1 : 0);
}
