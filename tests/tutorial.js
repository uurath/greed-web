// Tutorial check (no browser). Plays the whole lesson the way the coach asks, with the AI on its
// script, and checks that every step comes up, only the taught move is allowed, and the numbers
// the lesson text quotes are what really happens. Then the game carries on with the normal AI
// to make sure it finishes. Run: node tests/tutorial.js
const path = require('path');
const { G, db } = require('./balance.js');
require(path.join(__dirname, '..', 'src', 'ai.js'));
require(path.join(__dirname, '..', 'src', 'tutorial.js'));
const T = G.tutorial;

const fails = [];
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails.push(msg); };

const e = G.createEngine(db, Object.assign({}, T.rules)); // the lessons play the live cards and rules (2.9)
const CHOICES = T.steps.filter(st => st.kind === 'choice').map(st => st.id);
// Play the lesson the way the coach asks. picks[id] = which option to take at each choice step.
function play(picks, quiet) {
  let s = e.newGame(T.startOpts('Jacob'));
  const seen = [], snaps = {};
  let i = 0, guard = 0;
  const hp = cardId => { const P = [0, 1].flatMap(q => s.players[q].party); const u = P.find(x => s.objs[x].id === cardId); return u ? { hp: e.health(s, u), arm: e.armorNow(s, u) } : null; };
  const say = (ok, msg) => { if (!ok || !quiet) check(ok, msg); };
  while (i < T.count && guard++ < 400) {
    const step = T.steps[i], actor = e.actor(s);
    if (T.showing(step, e, s)) {
      seen.push(step.id);
      snaps[step.id] = { turn: s.turn, phase: s.phase, loot: s.players.map(P => P.loot), bonnie: hp('bonnie-big-back'), rix: hp('rix-the-ready'), gutsmack: hp('gutsmack'), beastman: hp('beastman'), log: s.log.map(l => l.text).join('\n'), text: T.text(step, e, s), tip: T.tip(step, e, s), list: T.list(step, e, s) };
      if (step.kind !== 'do' && step.kind !== 'choice') { i = T.pass(i, e, s); continue; } // Next (or the reveal button)
      const all = e.legalActions(s), ok = T.filter(step, all, s);
      if (step.kind === 'do') {
        say(ok.length === 1, `step ${step.id}: exactly one move allowed (${ok.map(a => a.label).join(' / ') || 'none'})`);
        if (!ok.length) break;
        const a = ok[0], s0 = s;
        s = e.apply(s, a);
        i = T.after(i, a, s0, e, s);
        continue;
      }
      // a choice: every option with a move is legal, and nothing else is
      const withMove = step.options.filter(o => o.move).length;
      say(ok.length === withMove, `step ${step.id}: the ${withMove} option move(s) are the only moves allowed (${ok.map(a => a.label).join(' / ')})`);
      const k = picks[step.id] || 0, opt = step.options[k];
      if (!opt.move) { i = T.pass(i, e, s); continue; }
      const a = ok.find(x => T.option(step, x, s) === k);
      say(!!a, `step ${step.id}: option ${k} (${opt.label}) is a legal move`);
      if (!a) break;
      const s0 = s;
      s = e.apply(s, a);
      i = T.after(i, a, s0, e, s);
      continue;
    }
    if (actor === 1) {
      const a = T.aiMove(e, s);
      if (!a) { check(false, `AI has no scripted move on turn ${s.turn} ${s.phase} ${s.pending ? s.pending.prompt : ''}`); break; }
      s = e.apply(s, a);
      continue;
    }
    check(false, `[${JSON.stringify(picks)}] step ${step.id} never showed (turn ${s.turn}, ${s.phase}, ${s.pending ? s.pending.prompt : 'no choice'}): legal ${e.legalActions(s).map(a => a.label).join(' / ')}`);
    break;
  }
  return { s, seen, snaps, done: i === T.count };
}

// every path through the choices
const paths = [];
(function walk(k, picks) {
  if (k === CHOICES.length) { paths.push(Object.assign({}, picks)); return; }
  const st = T.steps[T.index(CHOICES[k])];
  st.options.forEach((o, j) => walk(k + 1, Object.assign({}, picks, { [CHOICES[k]]: j })));
})(0, {});
check(CHOICES.length >= 3 && paths.length === 2 ** CHOICES.length, `${CHOICES.length} choice steps, ${paths.length} paths through the lesson`);
let s;
const results = paths.map((picks, n) => {
  const r = play(picks, n > 0);
  const name = CHOICES.map(c => `${c}:${picks[c]}`).join(' ');
  const skipped = T.steps.filter(st => st.skip).map(st => st.id).filter(id => !r.seen.includes(id));
  check(r.done, `path ${name}: every step came up (${r.seen.length} shown, passed over: ${skipped.join(', ') || 'none'})`);
  T.steps.forEach(st => { if (!st.skip && !r.seen.includes(st.id)) check(false, `path ${name}: step ${st.id} never showed`); });
  return Object.assign(r, { picks, name });
});

// the numbers and facts the text quotes, on every path
results.forEach(({ snaps: L, picks, name, s: end }) => {
  const has = (k, re) => L[k] && re.test(L[k].log);
  const stashed = picks.stash === 0, helmet = picks.cost === 0, hunt = picks.kill === 0;
  const tag = m => `[${name}] ${m}`;
  check(L.table && L.table.turn === 2, tag('the AI went first; your first turn is turn 2 (no Hero attacks on turn 1)'));
  check(has('table', /AI plays Beastman/) && has('table', /Gutsmack takes 5 encounter damage \(3 to Armor\)/), tag('table: AI played Beastman, End Phase hit Gutsmack for 5, 3 to Armor'));
  check(!/--- Turn 1[\s\S]*declares Main Action[\s\S]*--- Turn 2/.test(L.table ? L.table.log : ''), tag('nobody attacks on turn 1 (steers around R34)'));
  check(L.goal && L.goal.text.includes(`you have ${L.goal.loot[0]}, the AI has ${L.goal.loot[1]}`), tag(`goal: quotes the loot (${L.goal && L.goal.loot})`));
  check(!has('reveal', /Battle Axe is stashed/) && has('stash2', /Battle Axe is stashed/) && has('stash2', /Iron Helmet is stashed/), tag('Lightfist Inn waits for your first turn, then stashes Battle Axe and Iron Helmet after your draw'));
  check(stashed ? has('stash2', /stashes Short Sword \(Draw Phase\)/) : has('stash2', /gains 1 loot \(exhausted a card\)/), tag(stashed ? 'draw choice: Short Sword stashed' : 'draw choice: Short Sword exhausted for 1 loot'));
  const bonnie = L.stash2 && L.stash2.bonnie && L.stash2.log && (L.stash2.log.match(/Bonnie Big Back gains 1 Attack/g) || []).length;
  check(bonnie === (stashed ? 3 : 2), tag(`stash: Bonnie got +1 Attack ${bonnie} time(s) from her Passive`));
  check(L.stash2 && new RegExp(`: ${stashed ? 6 : 5} now`).test(L.stash2.text), tag(`stash2 text quotes Bonnie's Attack (${L.stash2 && L.stash2.text.slice(-40)})`));
  check(has('trap', /loses 3 loot \(Battle Axe\)/) && /pay 3 loot for \+3 Attack/.test(L.onplay.text), tag('On Play: Equip (2) paid 3 loot for the Battle Axe (5 in this build), as the text says'));
  check(has('attacked', /Gutsmack declares Main Action, Melee on Bonnie Big Back/) && has('attacked', /Beastman declares Main Action, Melee on Rix the Ready/), tag('attacked: Gutsmack on Bonnie, Beastman on Rix'));
  check(has('springt', /loses 4 loot \(Trap\)/) && /for 4 loot/.test(L.spring.text), tag('Hidden Spike cost 4 loot to spring, as the text says'));
  check(has('armor', /Gutsmack takes 3 Piercing damage from Hidden Spike/), tag('Hidden Spike: 3 Piercing damage to Gutsmack'));
  check(L.armor && L.armor.bonnie.hp === 10 && L.armor.bonnie.arm === 3, tag(`armor: Bonnie lost no Health and her Armor refreshed (${JSON.stringify(L.armor && L.armor.bonnie)})`));
  check(has('armor', /Bonnie Big Back takes 3 combat damage \(3 to Armor\)/), tag('armor: Bonnie\'s 3 Armor took the whole hit'));
  check(L.armor && L.armor.gutsmack.arm === 0 && L.armor.gutsmack.hp === (stashed ? 2 : 3) && L.armor.text.includes(`${L.armor.gutsmack.hp} Health, no Armor`), tag(`armor: Gutsmack at ${L.armor && L.armor.gutsmack.hp} Health, no Armor, as the text says`));
  check(has('room', /flips Ambush at the Inn/), tag('room: Ambush at the Inn flipped'));
  check(has('room', /stashes Lynx Medic \(Draw Phase\)/) && L.kill && /Bonnie hits for 4, Rix for 6/.test(L.kill.text), tag('turn 4: stashing Lynx Medic put Bonnie at 4 Attack, Rix has 6 with the Battle Axe'));
  check(L.kill && L.kill.text.includes(`Gutsmack (${L.kill.gutsmack.hp} Health, no Armor)`) && L.kill.gutsmack.hp <= 4 && L.kill.gutsmack.arm === 0, tag('kill: Bonnie can kill Gutsmack, as the text says'));
  check(helmet ? (has('done3', /Iron Helmet is equipped to Bonnie/) && has('done3', /loses 1 loot \(Iron Helmet\)/)) : !has('done3', /Iron Helmet is equipped/), tag(helmet ? 'cost: Iron Helmet from the Stash cost 1 loot' : 'cost: saved the loot, no Iron Helmet'));
  const W = L.result && L.result.log;
  if (hunt) {
    check(/Gutsmack dies/.test(W) && /gains 2 loot \(killed a Hero\)/.test(W) && /AI loses 2 loot \(Hero died\)/.test(W), tag('hunt: Gutsmack died, you +2, the AI -2'));
    check(/Reward: Goblin 1/.test(W) && /Bonnie Big Back takes 3 encounter damage \(3 to Armor\)/.test(W) && /Rix the Ready takes 3 encounter damage \(3 to Armor\)/.test(W), tag('hunt: Goblin 1 paid 1, the Orc Brute lived and hit each Hero for 3, all to Armor'));
  } else {
    check(/gains 4 loot \(Reward: Orc Brute\)/.test(W) && /Bonnie Big Back takes 1 encounter damage/.test(W) && !/Gutsmack dies/.test(W), tag('farm: the Orc Brute paid 4, the room hit for 1, Gutsmack lived'));
  }
  check(L.result && L.result.list.some(x => x.includes(`you ${L.result.loot[0]}, the AI ${L.result.loot[1]}`)), tag(`result: quotes the race (${L.result && L.result.loot})`));
  check(L.result && L.result.list[1].includes(`Bonnie has ${L.result.bonnie.arm} Armor`) && L.result.bonnie.arm === (helmet ? 4 : 3) - (hunt ? 3 : 1), tag(`result: Bonnie's Armor for the AI's turn is quoted right (${L.result && L.result.bonnie.arm})`));
  check(L.win && L.win.turn === 5 && !/--- Turn 5[\s\S]*(plays|declares)/.test(L.win.log), tag('the wrap-up shows before the AI makes a move on turn 5'));
  if (!s) s = end;
});
// different picks really end in different games
const ends = new Set(results.map(r => JSON.stringify(r.snaps.result && r.snaps.result.loot)));
check(ends.size >= 4, `the choices change the score (${ends.size} different results: ${[...ends].join(' ')})`);

// text rules: short, no em dashes, doc terms
results.forEach(r => T.steps.forEach(st => {
  const L = r.snaps[st.id];
  if (!L) return;
  const all = [L.text, L.tip, ...L.list, st.title, ...(st.options || []).flatMap(o => [o.label, o.note])].join(' ');
  if (/—|–/.test(all)) check(false, `step ${st.id}: no dashes`);
  if (L.text.length > 260) check(false, `[${r.name}] step ${st.id}: text short enough for a phone (${L.text.length} chars)`);
  if (L.tip.length > 150) check(false, `step ${st.id}: tip short enough (${L.tip.length} chars)`);
  (st.options || []).forEach(o => { if (o.note.length > 120 || o.label.length > 28) check(false, `step ${st.id}: option "${o.label}" short enough`); });
}));
check(true, 'step text: no dashes, short enough for a phone (every path)');

// after the lesson the game goes on with the normal AI and ends
const ai = [G.makeAI(e, 'normal', { seed: 1 }), G.makeAI(e, 'default', { seed: 2 })];
let n = 0;
while (!s.winner && n++ < 4000 && s.turn < 200) s = e.apply(s, ai[e.actor(s)](s));
check(!!s.winner, `the game finishes after the lesson (${s.winner ? s.players[s.winner.player].name + ' won on turn ' + s.turn : 'stuck'})`);

// same lesson, same game: replay the moves from the start
console.log(fails.length ? `\n${fails.length} failed` : '\nall tutorial checks passed');
process.exit(fails.length ? 1 : 0);
