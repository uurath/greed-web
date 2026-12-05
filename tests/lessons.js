// Lesson 2 check (no browser), and any later lesson that starts from a saved position.
// Plays every path through the lesson's choices the way the coach asks, with the AI on its
// script and then the normal AI, at each AI level. Checks that every step comes up, only the
// taught moves are allowed, the game is won, and the numbers the text quotes are real.
// Run: node tests/lessons.js
const path = require('path');
const { G, db } = require('./balance.js');
['ai', 'lesson-cards', 'tutorial', 'lesson-drain'].forEach(f => require(path.join(__dirname, '..', 'src', f + '.js')));

const fails = [];
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails.push(msg); };
const e = G.createEngine(db, Object.assign({}, G.LESSON_RULES)); // the lessons play the 2.7 rules and cards

function play(L, picks, level) {
  let s = e.newGame(L.startOpts('Jacob'));
  const ai = G.makeAI(e, level, { seed: 11, timeMs: 200 });
  const seen = [], snaps = {};
  let i = 0, guard = 0;
  while (i < L.count && guard++ < 600) {
    const step = L.steps[i];
    if (L.showing(step, e, s)) {
      if (!seen.includes(step.id)) { seen.push(step.id); snaps[step.id] = { turn: s.turn, loot: s.players.map(P => P.loot), text: L.text(step, e, s), tip: L.tip(step, e, s), list: L.list(step, e, s) }; }
      if (step.kind !== 'do' && step.kind !== 'choice') { i = L.pass(i, e, s); continue; }
      const ok = L.filter(step, e.legalActions(s), s);
      let a;
      if (step.kind === 'do') {
        if (ok.length !== 1) check(false, `${L.id} ${JSON.stringify(picks)} ${level}: step ${step.id} allows ${ok.length} moves (${ok.map(x => x.label).join(' / ')})`);
        a = ok[0];
      } else {
        const k = picks[step.id] || 0;
        if (ok.length !== step.options.filter(o => o.move).length) check(false, `${L.id}: step ${step.id} allows other moves`);
        a = ok.find(x => L.option(step, x, s) === k);
      }
      if (!a) break;
      const s0 = s; s = e.apply(s, a); i = L.after(i, a, s0, e, s);
      continue;
    }
    if (e.actor(s) === 1) { s = e.apply(s, L.aiMove(e, s) || ai(s)); continue; }
    check(false, `${L.id} ${JSON.stringify(picks)} ${level}: step ${step.id} never showed (turn ${s.turn} ${s.phase}): legal ${e.legalActions(s).map(a => a.label).join(' / ')}`);
    break;
  }
  return { s, seen, snaps, done: i === L.count };
}

const L = G.lessons.drain;
check(!!L && L.count > 10, `Lesson 2 has ${L && L.count} steps`);
// the position is Jacob's turn 17
const s0 = e.newGame(L.startOpts('Sarah'));
check(s0.turn === 17 && s0.phase === 'draw' && e.actor(s0) === 0, 'starts at your turn 17, Draw Phase');
check(s0.players[0].name === 'Sarah' && s0.players[1].name === 'AI', 'your name and the AI\'s are on the table');
check(s0.players[0].loot === 5 && s0.players[1].loot === 8, `you 5 loot, the AI 8 (${s0.players.map(P => P.loot)})`);
check(s0.players[1].party.length === 1 && e.nameOf(s0, s0.players[1].party[0]) === 'Rix the Ready', 'the AI has one Hero left: Rix the Ready');
check(s0.log.length === 1 && /Lesson 2/.test(s0.log[0].text), 'the log starts fresh');

// Draw Phase exhaust of Fireball: 1 loot in the real game (half of printed 3). With exhaustPlayCost (Proposed 2.7) it pays 2,
// so every loot number after it is 1 higher.
const X = e.api.exhaustValue(s0, 'u38') - 1;
const choice = L.steps[L.index('allin')];
for (const level of ['easy', 'normal', 'default', 'hard']) {
  [0, 1].forEach(k => {
    const r = play(L, { allin: k }, level), tag = `${level}, ${choice.options[k].label}`;
    check(r.done, `${tag}: every step came up (${r.seen.length})`);
    check(r.s.winner && r.s.winner.player === 0 && /0 loot/.test(r.s.winReason), `${tag}: you win by drain (${r.s.winReason}, turn ${r.s.turn})`);
    const sn = r.snaps;
    if (level !== 'normal') return;
    check(sn.laststand && sn.laststand.loot[0] === 10 + X && sn.laststand.loot[1] === 6 && new RegExp(`you have ${10 + X}, the AI has 6`).test(sn.laststand.text), `${tag}: Last stand text quotes ${10 + X} vs 6 (${sn.laststand && sn.laststand.loot})`);
    check(sn.allin && /5 Armor and 5 Health: 10 to get through/.test(sn.allin.text), `${tag}: Rix has 5 Armor and 5 Health (${sn.allin && sn.allin.text.slice(0, 60)})`);
    if (k === 0) {
      check(sn.after && sn.after.loot[0] === 4 + X && sn.after.loot[1] === 4, `${tag}: turn 19 you ${4 + X}, AI 4, after Hero kill and Zombie (${sn.after && sn.after.loot})`);
      check(r.s.turn === 20 && r.s.players[0].loot === 4 + X, `${tag}: won as turn 20 began, with ${4 + X} loot (${r.s.turn}, ${r.s.players[0].loot})`);
      check(!r.seen.includes('hunt') && r.seen.includes('counters'), `${tag}: the counter steps came up, the turn-19 hunt didn't`);
    } else {
      check(sn.after && sn.after.loot[0] === 10 + X, `${tag}: you kept ${10 + X} loot (${sn.after && sn.after.loot})`);
      check(r.s.turn === 22 && r.s.players[0].loot > 10, `${tag}: won as turn 22 began, with more loot (${r.s.turn}, ${r.s.players[0].loot})`);
      check(r.seen.includes('hunt') && !r.seen.includes('counters'), `${tag}: the hunt came up, the counter steps didn't`);
    }
    // short text for phones, no dashes
    Object.entries(sn).forEach(([id, x]) => {
      if (x.text.length > 260) check(false, `${id}: text is ${x.text.length} long`);
      if (x.tip.length > 150) check(false, `${id}: tip is ${x.tip.length} long`);
      if (/[–—]| - /.test(x.text + x.tip + x.list.join(' '))) check(false, `${id}: has a dash`);
    });
  });
}
choice.options.forEach(o => { check(o.note.length <= 120 && o.label.length <= 28, `option "${o.label}" fits a phone`); });
console.log(fails.length ? `\n${fails.length} failed` : '\nall lesson checks passed');
process.exit(fails.length ? 1 : 0);
