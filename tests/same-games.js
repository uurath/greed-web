// Same games, same result: a guard for engine refactors that must not change how the game plays.
// Plays a fixed set of seeded games (random bot, test bot, AI) under several rule sets and both card
// lists (live cards and the 2.7 fixture), and prints one fingerprint per game. Each fingerprint
// covers every legal move list (with labels), every state after a move, the End Phase preview,
// the stat breakdowns and the "why can't I play this" lines. Structured log events (l.ev) are left
// out, so adding them doesn't count as a change.
//   node tests/same-games.js [root] > a.txt        fingerprints for one checkout (default: this repo)
//   node tests/same-games.js --compare <oldRoot>   runs both checkouts and lists games that differ
// Added Dec 6 2026 for the engine foundation PR (one equip, one hit pipeline, events).
const fs = require('fs'), path = require('path'), crypto = require('crypto'), cp = require('child_process');

if (process.argv[2] === '--compare') {
  const old = path.resolve(process.argv[3]), here = path.join(__dirname, '..');
  const run = r => cp.execFileSync(process.execPath, [__filename, r], { maxBuffer: 1 << 26 }).toString().trim().split('\n');
  const a = run(old), b = run(here);
  const diff = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) diff.push(`  before: ${a[i] || '(none)'}\n  after:  ${b[i] || '(none)'}`);
  console.log(`${b.length} games compared, ${diff.length} differ.`);
  diff.slice(0, 20).forEach(d => console.log(d));
  process.exitCode = diff.length || a.length !== b.length ? 1 : 0;
  return;
}

const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
['csv', 'data', 'config', 'keywords', 'engine', 'effects', 'bot', 'smartbot', 'ai', 'lesson-cards', 'tutorial', 'lesson-drain']
  .forEach(f => { const p = path.join(root, 'src', f + '.js'); if (fs.existsSync(p)) require(p); });
const G = globalThis.Greed;
const rd = f => fs.readFileSync(path.join(root, 'data', f), 'utf8');
const live = G.loadData({ cards: rd('cards.csv'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });
const fx = path.join(root, 'tests', 'fixtures', 'cards-2.7.csv');
const old = fs.existsSync(fx) ? G.loadData({ cards: fs.readFileSync(fx, 'utf8'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') }) : null;

// key order and structured events don't count
function canon(x) {
  if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
  if (x && typeof x === 'object') return '{' + Object.keys(x).filter(k => x[k] !== undefined && k !== 'ev').sort().map(k => JSON.stringify(k) + ':' + canon(x[k])).join(',') + '}';
  return JSON.stringify(x === undefined ? null : x);
}
function lcg(seed) { let r = seed; return () => { r = (r * 1103515245 + 12345) % 2147483648; return r / 2147483648; }; }

function play(name, db, cfg, seed, botKind, opts) {
  const e = G.createEngine(db, cfg);
  const h = crypto.createHash('sha1');
  const rnd = lcg(seed);
  const bots = botKind === 'smart' ? [G.makeSmartBot(e, {}), G.makeSmartBot(e, {})]
    : botKind === 'ai' ? [G.makeAI(e, G.AI_DEFAULT, { seed: seed * 3 + 1 }), G.makeAI(e, 'normal', { seed: seed * 3 + 2 })] : null;
  let s, steps = 0, err = '';
  try {
    s = e.newGame(Object.assign({ seed }, opts || {}));
    while (!s.winner && steps < (botKind === 'ai' ? 900 : 4000) && s.turn < 120) {
      const acts = e.legalActions(s);
      h.update(canon(acts));
      if (steps % 3 === 0) {
        const pv = e.previewEnd(s); if (pv) h.update(canon(pv));
        [0, 1].forEach(q => s.players[q].party.forEach(u => h.update(canon(e.statParts(s, u)))));
        const p = e.actor(s);
        if (p === 0 || p === 1) s.players[p].hand.concat(s.players[p].stash).forEach(u => h.update(e.whyNot(s, u)));
      }
      const a = bots ? bots[e.actor(s)](s) : G.randomBot(e, s, rnd);
      if (!a) break;
      s = e.apply(s, a); steps++;
      h.update(canon(s));
    }
  } catch (x) { err = ' CRASH ' + x.message; }
  return `${name} seed ${seed}: ${steps} moves, turn ${s ? s.turn : '-'}, ${s && s.winner ? 'P' + (s.winner.player + 1) + ' won' : 'no winner'} ${h.digest('hex').slice(0, 16)}${err}`;
}

const out = [];
const flipped = {};
(G.CONFIG_FLAGS || []).forEach(f => { if (typeof f.def === 'boolean') flipped[f.key] = !f.def; });
const OLDR = { encounterDamage30: false, encounterIgnoresArmor: true, stashEquipFree: false, oneTrinket: false };
const RULES = [['default', {}], ['flipped', flipped], ['2.7 rules', OLDR], ['4 starters', { startingHeroes: 4 }], ['stash equip free', { stashEquipFree: true }]];
RULES.forEach(([n, c]) => { for (let g = 0; g < 40; g++) out.push(play('random/' + n, live, c, 3000 + g)); });
RULES.forEach(([n, c]) => { for (let g = 0; g < 12; g++) out.push(play('smart/' + n, live, c, 4000 + g, 'smart')); });
if (old) {
  [['default', {}], ['flipped', flipped]].forEach(([n, c]) => { for (let g = 0; g < 30; g++) out.push(play('random 2.7 cards/' + n, old, c, 6000 + g)); });
  for (let g = 0; g < 10; g++) out.push(play('smart 2.7 cards', old, {}, 6500 + g, 'smart'));
}
for (let g = 0; g < 4; g++) out.push(play('ai', live, {}, 7000 + g, 'ai'));
if (G.tutorial) for (let g = 0; g < 6; g++) out.push(play('lesson 1 random', live, G.tutorial.rules, 8000 + g, null, G.tutorial.startOpts('You')));
if (G.lessonDrain || (G.scenarios && G.scenarios.drain)) {
  const L = G.lessonDrain;
  for (let g = 0; g < 6; g++) out.push(play('lesson 2 random', live, (L && L.rules) || (G.tutorial && G.tutorial.rules) || {}, 8100 + g, null, L ? L.startOpts('You') : { scenario: 'drain' }));
}
console.log(out.join('\n'));
