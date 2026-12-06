// Structured events (l.ev) match what the screen used to read from the log text. Run: node tests/events.js [games]
// Until Dec 2026 the banner, sounds, Trap effect, recap and Lesson 2 matched English log lines with
// regexes. They now read l.ev (G.events in src/engine.js). This plays bot games and checks, line by line,
// that the events give the same answers the old regexes gave, so the switch changes nothing on screen.
// It also checks events never name a card in a hand or deck (online guests see the log).
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
['csv', 'data', 'config', 'engine', 'effects', 'bot', 'lesson-cards', 'tutorial', 'lesson-drain'].forEach(f => require(path.join(root, 'src', f + '.js')));
const G = globalThis.Greed;
const rd = f => fs.readFileSync(path.join(root, 'data', f), 'utf8');
const live = G.loadData({ cards: rd('cards.csv'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });
const old = G.loadData({ cards: fs.readFileSync(path.join(__dirname, 'fixtures', 'cards-2.7.csv'), 'utf8'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });
const N = parseInt(process.argv[2] || '120', 10);

// What the screen read before (src/ui.js banner and sounds, src/board.js Trap effect and recap, Lesson 2)
const BANNER_RE = / plays | declares | takes \d+ .*damage| dies\.| flips | Flees | springs | is saved with |Counterattack|Reaction Phase: .* skipped|draws \d+ extra/;
function oldSound(x) {
  const out = [];
  if (/ plays /.test(x)) out.push('card-play');
  if (/ flips /.test(x)) out.push('room-flip');
  if (/ Flees /.test(x)) out.push('flee');
  if (/springs/i.test(x)) out.push('trap');
  if (/ mulligans /.test(x)) out.push('shuffle');
  if (/ is saved with /.test(x)) out.push('save');
  if (/^--- Turn/.test(x)) out.push('turn');
  return out;
}
const flipped = {};
G.CONFIG_FLAGS.forEach(f => { if (typeof f.def === 'boolean') flipped[f.key] = !f.def; });

const bad = {}; let lines = 0, games = 0, leaks = 0, quoted = 0;
// The old regexes also matched an Encounter's or card's own rules text quoted in the log ("New Encounter: ... takes 3
// damage", "End Phase: ... the other player gains 2 loot"), which put rules text in the banner and counted
// loot nobody gained. Events fix that, so those quoted lines are left out of the comparison.
const quotes = l => !l.ev && (/^(New Encounter|End Phase): /.test(l.text) || /resolve by hand/i.test(l.text));
const miss = (k, l, why) => { bad[k] = bad[k] || []; if (bad[k].length < 4) bad[k].push(`"${l.text}" ${why} ev=${JSON.stringify(l.ev || null)}`); };
function check(e, s, prevHidden) {
  s.log.forEach(l => {
    lines++;
    const x = l.text;
    if (quotes(l)) { if (BANNER_RE.test(x) || / (gains|loses) (\d+) loot/.test(x)) quoted++; return; }
    if (BANNER_RE.test(x) !== G.events.banner(l)) miss('banner', l, `regex ${BANNER_RE.test(x)}`);
    const snd = G.events.sound(l), os = oldSound(x);
    if (os.length > 1 || (os[0] || null) !== snd) miss('sound', l, `regex ${os.join('+') || 'none'}`);
    if (/^--- Turn/.test(x) !== G.events.isTurn(l)) miss('turn', l, '');
    const m = x.match(/^(.+?) springs (.+?)(?: into play)?\./);
    const ev = l.ev || {};
    if (!!m !== (ev.t === 'spring') || (m && (m[2] !== e.nameOf(s, ev.u) || m[1] !== s.players[l.p].name))) miss('trap fx', l, m ? `regex ${m[1]} / ${m[2]}` : 'regex none');
    if (/ sets a Trap face down/.test(x) !== (ev.t === 'setTrap')) miss('set trap', l, '');
    const d = x.match(/^(.+?) dies\./);
    if (!!d !== (ev.t === 'dies')) miss('dies', l, '');
    const sv = x.match(/^(.+?) is saved with /);
    if (!!sv !== (ev.t === 'saved') || (sv && (sv[1] !== e.nameOf(s, ev.u) || l.p !== s.objs[ev.u].owner))) miss('saved', l, '');
    const lm = x.match(/ (gains|loses) (\d+) loot/);
    const ln = lm ? (lm[1] === 'gains' ? 1 : -1) * +lm[2] : 0;
    if ((ev.t === 'loot' ? ev.n : 0) !== ln) miss('loot', l, `regex ${ln}`);
    if (l.only !== undefined && l.only !== null && l.ev) miss('private line with an event', l, '');
    // no event names a card that was hidden in a hand, deck or face down when the line was written
    if (l.ev) ['u', 'target'].forEach(k => [].concat(l.ev[k] || []).forEach(u => { if (prevHidden.has(u)) { leaks++; miss('hidden card in an event', l, k); } }));
  });
}
function hidden(s) { const h = new Set(); s.players.forEach(P => P.deck.concat(P.hand).forEach(u => h.add(u))); return h; }
function lcg(seed) { let r = seed; return () => { r = (r * 1103515245 + 12345) % 2147483648; return r / 2147483648; }; }
function run(db, cfg, seed, opts) {
  const e = G.createEngine(db, cfg), rnd = lcg(seed);
  let s = e.newGame(Object.assign({ seed }, opts || {})), n = 0;
  while (!s.winner && n++ < 4000 && s.turn < 150) {
    const before = hidden(s), from = s.log.length;
    s = e.apply(s, G.randomBot(e, s, rnd));
    // a card played or sprung from hand this move is public now: only lines about cards still hidden count
    const after = hidden(s), still = new Set([...before].filter(u => after.has(u)));
    check(e, Object.assign({}, s, { log: s.log.slice(from) }), still);
  }
  games++;
}
for (let g = 0; g < N; g++) run(live, {}, 9000 + g);
for (let g = 0; g < N / 4; g++) run(live, flipped, 9500 + g);
for (let g = 0; g < N / 4; g++) run(old, {}, 9700 + g);
for (let g = 0; g < 10; g++) run(live, G.tutorial.rules, 9900 + g, G.tutorial.startOpts('You'));
for (let g = 0; g < 10; g++) run(live, G.LESSON_RULES || {}, 9950 + g, { scenario: 'drain', cardSet: G.LESSON_CARD_SET });

const keys = Object.keys(bad);
console.log(`${games} games, ${lines} log lines checked against the old text readers (${quoted} quoted Encounter text lines the old readers misread, left out).`);
keys.forEach(k => { console.log(`FAIL ${k}:`); bad[k].forEach(x => console.log('  ' + x)); });
if (!keys.length) console.log('ok   banner, sounds, Trap effect, recap, loot and turn lines all match their events; no hidden card in any event');
process.exitCode = keys.length ? 1 : 0;
