// Lesson 2 and Lesson 3 checks (no browser): the lessons that start from a saved position.
// Plays every path through the lesson's choices the way the coach asks, with the AI on its
// script and then the normal AI, at each AI level. Checks that every step comes up, only the
// taught moves are allowed, the game is won, and the numbers the text quotes are real.
// Run: node tests/lessons.js
const path = require('path');
const { G, db } = require('./balance.js');
['ai', 'lesson-cards', 'tutorial', 'lesson-drain', 'lesson-gear'].forEach(f => require(path.join(__dirname, '..', 'src', f + '.js')));

const fails = [];
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails.push(msg); };
const e = G.createEngine(db, Object.assign({}, G.LESSON_RULES)); // the lessons play the live rules and cards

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
        if (!step.options[k].move) { i = L.pass(i, e, s); continue; } // an option that makes no move (save the loot)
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

// Draw Phase exhaust of Fireball: 1 loot in the real game (half of printed 3). With exhaustPlayCost (rules 2.7) it pays 2,
// so every loot number after it is 1 higher.
const X = e.api.exhaustValue(s0, 'u38') - 1;
// no retired cards anywhere in the position (Dec 6 2026: the lessons play the live cards)
const retired = Object.values(s0.objs).filter(o => o.kind === 'card' && (!db.cards[o.id] || db.cards[o.id].retired || /Retired|Blank/.test(db.cards[o.id].status)));
check(!retired.length, `no retired or blank cards in the position (${retired.map(o => o.id).join(', ') || 'none'})`);
check(!s0.cardSet, 'the position plays the live cards (no pinned card set)');
const choice = L.steps[L.index('allin')];
for (const level of ['easy', 'normal', 'default', 'hard']) {
  [0, 1].forEach(k => {
    const r = play(L, { allin: k }, level), tag = `${level}, ${choice.options[k].label}`;
    check(r.done, `${tag}: every step came up (${r.seen.length})`);
    check(r.s.winner && r.s.winner.player === 0 && /0 loot/.test(r.s.winReason), `${tag}: you win by drain (${r.s.winReason}, turn ${r.s.turn})`);
    const sn = r.snaps;
    if (level !== 'normal') return;
    check(sn.laststand && sn.laststand.loot[0] === 10 + X && sn.laststand.loot[1] === 6 && new RegExp(`you have ${10 + X}, the AI has 6`).test(sn.laststand.text), `${tag}: Last stand text quotes ${10 + X} vs 6 (${sn.laststand && sn.laststand.loot})`);
    check(sn.allin && /3 Armor and 5 Health: 8 to get through/.test(sn.allin.text) && /It takes 3 to kill him now/.test(sn.allin.text), `${tag}: Rix has 3 Armor and 5 Health, 3 Counterattacks kill him (${sn.allin && sn.allin.text.slice(0, 60)})`);
    check(/drop to 5 loot/.test(choice.options[0].note) && /Stay at 11/.test(choice.options[1].note) && 10 + X === 11, `${tag}: the option notes quote 5 and 11 loot`);
    if (k === 0) {
      check(sn.after && sn.after.loot[0] === 6 + X && sn.after.loot[1] === 4, `${tag}: turn 19 you ${6 + X}, AI 4, after 3 Counterattacks, the Hero kill and the Zombie (${sn.after && sn.after.loot})`);
      check(r.s.turn === 20 && r.s.players[0].loot === 6 + X, `${tag}: won as turn 20 began, with ${6 + X} loot (${r.s.turn}, ${r.s.players[0].loot})`);
      check(sn.done2 && /9 damage meets Rix's 3 Armor and 5 Health/.test(sn.done2.text), `${tag}: done2 quotes 9 damage vs 3 Armor and 5 Health`);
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

// ---------- Lesson 3: Gear up (draft, Dec 6 2026) ----------
const L3 = G.lessons.gear;
check(!!L3 && G.LESSONS.join(',') === 'basics,drain,gear', `Lesson 3 is on the menu after Lessons 1 and 2 (${G.LESSONS})`);
const g0 = e.newGame(L3.startOpts('Sarah'));
check(g0.turn === 10 && g0.phase === 'draw' && e.actor(g0) === 0, 'Lesson 3 starts at your turn 10, Draw Phase');
const old3 = Object.values(g0.objs).filter(o => o.kind === 'card' && (!db.cards[o.id] || /Retired|Blank/.test(db.cards[o.id].status)));
check(!old3.length, `Lesson 3: no retired or blank cards (${old3.map(o => o.id).join(', ') || 'none'})`);
[0, 1].forEach(p => { const n = Object.values(g0.objs).filter(o => o.kind === 'card' && o.owner === p).length; check(n === 40, `Lesson 3: player ${p + 1} has a 40-card deck (${n})`); });
const c3 = L3.steps[L3.index('shield')];
for (const level of ['easy', 'normal', 'default', 'hard']) {
  [0, 1].forEach(k => {
    const r = play(L3, { shield: k }, level), tag = `Lesson 3 ${level}, ${c3.options[k].label}`;
    check(r.done, `${tag}: every step came up (${r.seen.length})`);
    const sn = r.snaps, log = r.s.log.map(l => l.text).join('\n');
    check(/stashes Knife \(replaced by Morning Star\)/.test(log), `${tag}: Morning Star pushed the Knife to the Stash`);
    check(/Gutsmack dies/.test(log), `${tag}: Gutsmack died to Rix and Bonnie`);
    check(sn.rix && /Rix hits for 7/.test(sn.rix.text) && /Gutsmack takes 7 combat damage \(3 to Armor\) from Rix/.test(log), `${tag}: Morning Star +4 against Armor, Rix hits for 7 as the text says`);
    check(sn.bonnie && /12 in all, through Gutsmack's 3 Armor and 8 Health/.test(sn.bonnie.text), `${tag}: Bonnie's step quotes 12 vs 3 Armor and 8 Health`);
    check(sn.shield && /You've played your 1 Item from hand/.test(sn.shield.text), `${tag}: the Stash choice comes after the hand Item`);
    if (k === 0) {
      check(/Steel Shield is equipped to Bonnie/.test(log) && r.seen.includes('guard') && !r.seen.includes('noguard'), `${tag}: Steel Shield from the Stash, then Guard`);
      check(/Bonnie Big Back takes 4 combat damage/.test(log) && !/Rix the Ready dies/.test(log), `${tag}: Bonnie took 4 (6, 2 less), Rix lived`);
    } else {
      check(r.seen.includes('noguard') && !r.seen.includes('guard') && /Rix the Ready dies/.test(log) && /Morning Star is Exhausted/.test(log), `${tag}: no Shield, Rix and his Morning Star died`);
    }
    if (level === 'normal') Object.entries(sn).forEach(([id, x]) => {
      if (x.text.length > 260) check(false, `Lesson 3 ${id}: text is ${x.text.length} long`);
      if (x.tip.length > 150) check(false, `Lesson 3 ${id}: tip is ${x.tip.length} long`);
      if (/[–—]| - /.test(x.text + x.tip + x.list.join(' '))) check(false, `Lesson 3 ${id}: has a dash`);
    });
  });
}
c3.options.forEach(o => { check(o.note.length <= 120 && o.label.length <= 28, `Lesson 3 option "${o.label}" fits a phone`); });
console.log(fails.length ? `\n${fails.length} failed` : '\nall lesson checks passed');
process.exit(fails.length ? 1 : 0);
