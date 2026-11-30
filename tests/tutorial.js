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

const e = G.createEngine(db, {});
let s = e.newGame(T.startOpts('Jacob'));
const seen = [];
let i = 0, guard = 0;
const id = u => s.objs[u] ? (s.objs[u].id || s.objs[u].base) : u;
const hp = cardId => { const P = [0, 1].flatMap(q => s.players[q].party); const u = P.find(x => s.objs[x].id === cardId); return u ? { hp: e.health(s, u), arm: e.armorNow(s, u) } : null; };
const snaps = {};
while (i < T.count && guard++ < 400) {
  const step = T.steps[i], actor = e.actor(s);
  if (T.showing(step, e, s)) {
    seen.push(step.id);
    snaps[step.id] = { turn: s.turn, phase: s.phase, loot: s.players.map(P => P.loot), bonnie: hp('bonnie-big-back'), rix: hp('rix-the-ready'), gutsmack: hp('gutsmack'), beastman: hp('beastman'), log: s.log.map(l => l.text).join('\n') };
    if (step.kind !== 'do') { i++; continue; } // Next (or the reveal button)
    const all = e.legalActions(s), ok = T.filter(step, all, s);
    check(ok.length === 1, `step ${step.id}: exactly one move allowed (${ok.map(a => a.label).join(' / ') || 'none'})`);
    if (!ok.length) break;
    const a = ok[0];
    i = T.after(i, a, s);
    s = e.apply(s, a);
    continue;
  }
  if (actor === 1) {
    const a = T.aiMove(e, s);
    if (!a) { check(false, `AI has no scripted move on turn ${s.turn} ${s.phase} ${s.pending ? s.pending.prompt : ''}`); break; }
    s = e.apply(s, a);
    continue;
  }
  check(false, `step ${step.id} never showed (turn ${s.turn}, ${s.phase}, ${s.pending ? s.pending.prompt : 'no choice'}): legal ${e.legalActions(s).map(a => a.label).join(' / ')}`);
  break;
}
check(i === T.count, `all ${T.count} steps came up in order (${seen.length} shown)`);

// the numbers and facts the text quotes
const L = snaps;
const has = (k, re) => L[k] && re.test(L[k].log);
check(L.table && L.table.turn === 2, 'the AI went first; your first turn is turn 2 (no Hero attacks on turn 1)');
check(has('table', /AI plays Beastman/) && has('table', /Gutsmack takes 3 encounter damage/), 'table: AI played Beastman, End Phase hit Gutsmack for 3');
check(!/--- Turn 1[\s\S]*declares Main Action[\s\S]*--- Turn 2/.test(L.table ? L.table.log : ''), 'nobody attacks on turn 1 (steers around R34)');
check(!has('reveal', /One-Handed Sword is stashed/) && has('stash2', /One-Handed Sword is stashed/), 'Lightfist Inn waits for your first turn, then stashes the One-Handed Sword after your draw');
check(has('stash2', /Bonnie Big Back gains 1 Attack/), 'stash: Bonnie gets +1 Attack from her Passive');
check(has('trap', /You loses 1 loot \(One-Handed Sword\)|Jacob loses 1 loot \(One-Handed Sword\)/), 'On Play: Equip (2) paid 1 loot for the One-Handed Sword');
check(has('attacked', /Gutsmack declares Main Action, Melee on Bonnie Big Back/) && has('attacked', /Beastman declares Main Action, Melee on Rix the Ready/), 'attacked: Gutsmack on Bonnie, Beastman on Rix');
check(has('springt', /loses 3 loot \(Trap\)/), 'Trap cost 3 loot to spring');
check(L.armor && L.armor.bonnie.hp === 10 && L.armor.bonnie.arm === 3, `armor: Bonnie lost no Health and her Armor refreshed (${JSON.stringify(L.armor && L.armor.bonnie)})`);
check(has('armor', /Bonnie Big Back takes 3 combat damage \(3 to Armor\)/), 'armor: Bonnie\'s 3 Armor took the whole hit');
check(L.armor && L.armor.gutsmack.hp === 2 && L.armor.gutsmack.arm === 0, `armor: Gutsmack at 2 Health, no Armor (${JSON.stringify(L.armor && L.armor.gutsmack)})`);
check(has('room', /flips Ambush at the Inn/), 'room: Ambush at the Inn flipped');
check(has('done3', /Helmet is equipped to Bonnie/) && has('done3', /loses 2 loot \(Helmet\)/), 'cost: Helmet cost 2 loot');
check(L.win && /Gutsmack dies/.test(L.win.log) && /gains 2 loot \(killed a Hero\)/.test(L.win.log), 'kill: Gutsmack died, +2 loot for the kill');
check(L.win && /Reward: Goblin/.test(L.win.log), 'goblin: Reward paid');
check(L.win && /Orc Brute is alive|Ambush at the Inn \(Jacob's\) hits/.test(L.win.log), 'End Phase: the Orc Brute hit your creatures');
check(L.win && L.win.turn === 5 && !/--- Turn 5[\s\S]*(plays|declares)/.test(L.win.log), 'the wrap-up shows before the AI makes a move on turn 5');

// text rules: short, no em dashes, doc terms
T.steps.forEach(st => {
  const t = typeof st.text === 'function' ? st.text(e, s) : st.text;
  check(!/—|–/.test(t + st.title), `step ${st.id}: no dashes`);
  check(t.length <= 240, `step ${st.id}: short enough for a phone (${t.length} chars)`);
});

// after the lesson the game goes on with the normal AI and ends
const ai = [G.makeAI(e, 'normal', { seed: 1 }), G.makeAI(e, 'default', { seed: 2 })];
let n = 0;
while (!s.winner && n++ < 4000 && s.turn < 200) s = e.apply(s, ai[e.actor(s)](s));
check(!!s.winner, `the game finishes after the lesson (${s.winner ? s.players[s.winner.player].name + ' won on turn ' + s.turn : 'stuck'})`);

// same lesson, same game: replay the moves from the start
console.log(fails.length ? `\n${fails.length} failed` : '\nall tutorial checks passed');
process.exit(fails.length ? 1 : 0);
