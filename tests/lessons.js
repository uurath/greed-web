// Lesson 2 check (no browser), and any later lesson that starts from a saved position.
// Plays every path through the lesson's choices the way the coach asks, with the AI on its
// script and then the normal AI, at each AI level. Checks that every step comes up, only the
// taught moves are allowed, the game is won, and the numbers the text quotes are real.
// Run: node tests/lessons.js
const path = require('path');
const { G, db } = require('./balance.js');
['ai', 'tutorial', 'lesson-drain', 'lesson-gear'].forEach(f => require(path.join(__dirname, '..', 'src', f + '.js')));

const fails = [];
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails.push(msg); };
const e = G.createEngine(db, Object.assign({}, G.LESSON_RULES)); // the lessons play the live cards and rules (2.9)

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
    check(sn.allin && /3 Armor and 5 Health: 8 to get through/.test(sn.allin.text), `${tag}: Rix has 3 Armor and 5 Health (${sn.allin && sn.allin.text.slice(0, 60)})`);
    check(sn.stay && /Orc Brute \(7 Health, Reward 4 loot\)/.test(sn.stay.text), `${tag}: Stay quotes the Orc Brute's real Health (${sn.stay && sn.stay.text.slice(0, 50)})`);
    if (k === 0) {
      check(sn.done2 && /9 damage meets Rix's 8/.test(sn.done2.text) && sn.done2.loot[0] === 4 + X, `${tag}: 3 Counterattacks (6 loot) meet Rix's 8 (${sn.done2 && sn.done2.text}, ${sn.done2 && sn.done2.loot})`);
      check(sn.after && sn.after.loot[0] === 6 + X && sn.after.loot[1] === 4, `${tag}: turn 19 you ${6 + X}, AI 4, after Hero kill and Zombie (${sn.after && sn.after.loot})`);
      check(r.s.turn === 20 && r.s.players[0].loot === 6 + X, `${tag}: won as turn 20 began, with ${6 + X} loot (${r.s.turn}, ${r.s.players[0].loot})`);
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

// ---------- Lesson 3: Gear up (draft) ----------
const G3 = G.lessons.gear;
check(!!G3 && G.LESSONS.indexOf('gear') === 2, `Lesson 3 is third in the menu (${G.LESSONS})`);
const g0 = e.newGame(G3.startOpts('Sarah'));
check(g0.turn === 7 && g0.phase === 'draw' && e.actor(g0) === 0 && g0.players[0].name === 'Sarah', 'Lesson 3 starts at your turn 7, Draw Phase');
check(g0.players[0].loot === 18 && g0.players[1].loot === 22, `Lesson 3: you 18 loot, the AI 22 (${g0.players.map(P => P.loot)})`);
const pick3 = G3.steps[G3.index('hunt')];
for (const level of ['easy', 'normal', 'default', 'hard']) {
  [0, 1].forEach(k => {
    const r = play(G3, { hunt: k }, level), tag = `gear ${level}, ${pick3.options[k].label}`, sn = r.snaps;
    const log = r.s.log.map(l => l.text).join('\n'), died7 = r.s.log.some(l => l.turn === 7 && l.text === 'Gutsmack dies.');
    check(r.done, `${tag}: every step came up (${r.seen.length} of ${G3.count})`);
    if (level !== 'normal') return;
    check(/loses 4 loot \(Morning Star\)/.test(log) && /Morning Star is equipped to Beastman/.test(log) && /for 4 loot/.test(sn.weapon.text), `${tag}: Morning Star from hand cost 4, as the text says`);
    check(/loses 2 loot \(Short Sword\)/.test(log) && /Short Sword is equipped to Beastman/.test(log) && /2 loot, not 3/.test(sn.stashgear.text), `${tag}: Short Sword from the Stash cost 2 (Equip (1)), not 3, as a 2nd Gear the same turn`);
    check(/Beastman hits for 9, 11 on a target with Armor/.test(sn.hunt.text) && /3 Armor and 7 Health: 10 to get through/.test(sn.hunt.text), `${tag}: Beastman 9 Attack, 11 on Armor; Gutsmack 3 + 7 (${sn.hunt.text.slice(0, 80)})`);
    if (k === 0) check(/Gutsmack takes 11 combat damage \(3 to Armor\) from Beastman/.test(log) && died7, `${tag}: Morning Star's Armor bonus hit for 11 and killed Gutsmack on turn 7`);
    else check(/Zombie 2 is defeated/.test(log) && /Reward: Zombie 2/.test(log) && !died7, `${tag}: Beastman killed Zombie 2 for its Reward, Gutsmack lived`);
    check(/Guard 2 \(Steel Shield\): Bonnie Big Back now hits Beastman instead of Rix the Ready/.test(log) && /Beastman takes 4 combat damage/.test(log) && /4 damage, not 6/.test(sn.guarded.text), `${tag}: Guard 2 moved Bonnie's 6 onto Beastman for 4`);
    check(!/Rix the Ready dies/.test(log) && /Rix lived \(3 Health\)/.test(sn.guarded.text), `${tag}: Rix lived on 3 Health`);
    check(/loses 4 loot \(Ancient Doubloon\)/.test(log) && /gains 2 loot \(Raid \(Ancient Doubloon\)\)/.test(log) && /11 damage, Raid 2/.test(sn.raid.text), `${tag}: Ancient Doubloon cost 4 and Raided 2 on an 11-damage hit`);
    check(sn.result && /Raided 2/.test(sn.result.text) && sn.result.text.includes(`You ${sn.result.loot[0]}, the AI ${sn.result.loot[1]}`), `${tag}: result quotes the Raid and the race (${sn.result && sn.result.loot})`);
    Object.entries(sn).forEach(([id, x]) => {
      if (x.text.length > 260) check(false, `gear ${id}: text is ${x.text.length} long`);
      if (x.tip.length > 150) check(false, `gear ${id}: tip is ${x.tip.length} long`);
      if (/[–—]| - /.test(x.text + x.tip + x.list.join(' '))) check(false, `gear ${id}: has a dash`);
    });
  });
}
pick3.options.forEach(o => { check(o.note.length <= 120 && o.label.length <= 28, `Lesson 3 option "${o.label}" fits a phone`); });

// ---------- no lesson uses a retired or unknown card ----------
const ids = new Set();
G.LESSONS.forEach(id => {
  const Lx = G.lessons[id], st = e.newGame(Lx.startOpts('You'));
  Object.values(st.objs).forEach(o => { if (o.kind === 'card') ids.add(o.id); });
  st.players.forEach(P => [].concat(P.deckList.start || [], P.deckList.main || []).forEach(c => ids.add(c)));
});
const bad = [...ids].filter(id => !db.cards[id] || db.cards[id].retired);
check(bad.length === 0, `every card in every lesson is live in the current card data (${ids.size} cards${bad.length ? ', retired or unknown: ' + bad.join(', ') : ''})`);
console.log(fails.length ? `\n${fails.length} failed` : '\nall lesson checks passed');
process.exit(fails.length ? 1 : 0);
