// The board's stat breakdown (engine.statParts) must add up to the real stats for every
// creature in play, and name every change (no "Other effects" line). Plays bot games and
// checks after every move. Run: node tests/board.js [games]
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
['csv', 'data', 'config', 'engine', 'effects', 'bot'].forEach(f => require(path.join(root, 'src', f + '.js')));
const G = globalThis.Greed;
const rd = f => fs.readFileSync(path.join(root, 'data', f), 'utf8');
const db = G.loadData({ cards: rd('cards.csv'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });
const engine = G.createEngine(db, {});
const N = parseInt(process.argv[2] || '120', 10);
let checked = 0, other = 0, fails = 0;
const labels = {};
for (let g = 0; g < N && fails < 5; g++) {
  let r = 7000 + g;
  const rnd = () => { r = (r * 1103515245 + 12345) % 2147483648; return r / 2147483648; };
  let s = engine.newGame({ seed: 7000 + g });
  for (let steps = 0; !s.winner && steps < 6000 && s.turn < 200; steps++) {
    s = engine.apply(s, G.randomBot(engine, s, rnd));
    for (const P of s.players) for (const u of P.party) {
      const sp = engine.statParts(s, u);
      if (!sp) continue;
      checked++;
      const st = engine.stats(s, u), sum = k => sp.parts.reduce((n, x) => n + (x[k] || 0), 0);
      if (sum('attack') !== st.attack || sum('armor') !== st.armorMax || sum('health') !== st.maxHealth) {
        fails++; console.log('FAIL sums', JSON.stringify({ st, parts: sp.parts }));
      }
      sp.parts.forEach(x => { labels[x.kind + ': ' + x.label] = (labels[x.kind + ': ' + x.label] || 0) + 1; });
      if (sp.parts.some(x => x.kind === 'other' && x.label !== 'Can\'t go below 0')) { other++; if (other < 4) console.log('unnamed change', JSON.stringify(sp.parts)); }
    }
  }
}
console.log(`${checked} creature checks over ${N} games, ${fails} wrong sums, ${other} unnamed changes`);
console.log('Lines seen:', Object.keys(labels).filter(k => !k.startsWith('base') && !k.startsWith('gear')).sort().join(' | '));
if (fails || other) { console.log('FAILED'); process.exit(1); }
console.log('All stat breakdowns add up.');
