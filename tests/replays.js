// Replays from real games, kept as regression tests. Run: node tests/replays.js
// 2026-11-29-vs-ai-stash.json: Jacob vs the AI (seed 87564). The AI sat in Den of Scattered
// Bones until its End Phase killed its last Hero, then Jacob's Stash hits won it on turn 13.
// It also showed Ritual Knife's End Phase was left to be done by hand, which the AI can't do.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
['csv', 'data', 'config', 'keywords', 'engine', 'effects', 'bot', 'smartbot', 'ai'].forEach(f => require(path.join(root, 'src', f + '.js')));
const G = globalThis.Greed;
const rd = f => fs.readFileSync(path.join(root, 'data', f), 'utf8');
// Real games from Nov 29 2026, played on the 2.7-era cards: replay them on that card list (tests/fixtures).
const db = G.loadData({ cards: fs.readFileSync(path.join(__dirname, 'fixtures', 'cards-2.7.csv'), 'utf8'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });
const fails = [];
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails.push(msg); };

// A save made before a rules switch existed plays with the old rule, as the game's Load does (G.LEGACY_DEFAULTS).
const saved = c => { const o = Object.assign(G.defaultConfig(), c); Object.entries(G.LEGACY_DEFAULTS).forEach(([k, v]) => { if (c[k] === undefined) o[k] = v; }); return o; };
const R = JSON.parse(fs.readFileSync(path.join(__dirname, 'replays', '2026-11-29-vs-ai-stash.json'), 'utf8'));
const engine = G.createEngine(db, saved(R.config));
const name = (s, u) => engine.api.nameOf(s, u);
const play = n => { let s = engine.newGame(R.startOpts); for (let i = 0; i < n; i++) s = engine.apply(s, R.actions[i]); return s; };

// 1. The game plays back the same up to the Ritual Knife End Phase (turn 10)
let s;
try { s = play(81); check(true, 'replay plays back cleanly through turn 10 (81 moves)'); } catch (e) { check(false, 'replay plays back: ' + e.message); process.exit(1); }
check(s.turn === 10 && s.players[1].loot === 3, `turn 10 after Stash hits: AI on 3 loot (got turn ${s.turn}, ${s.players[1].loot})`);

// 2. Ritual Knife asks Jacob about his Zombie instead of "resolve by hand"
const pd = s.pending;
check(pd && pd.handler === 'knifeExhaust' && pd.player === 0, 'Ritual Knife End Phase asks Jacob (not "resolve by hand")');
check(pd && pd.options.length === 2 && pd.options.some(o => o.id === 'keep') && pd.options.some(o => /Zombie/.test(o.label)), 'options: exhaust Zombie, or keep it');
check(!s.log.some(l => /Ritual Knife.*Resolve by hand/.test(l.text)), 'no "Resolve by hand" line for the Knife');
const zombie = pd && pd.options.find(o => o.id !== 'keep').id;

const kept = engine.apply(s, { type: 'choose', id: 'keep' });
const knifeGain = st => st.log.filter(l => /^AI gains 2 loot \(Ritual Knife: Jacob kept 1 Companion\)/.test(l.text)).length;
check(knifeGain(kept) === 1, 'keep the Zombie: AI gains 2 loot (Ritual Knife)');
check(kept.players[1].loot === 6, `keep: AI starts turn 11 on 3 + 2 + 1 = 6 loot (got ${kept.players[1].loot})`);
check(kept.players[0].party.includes(zombie), 'keep: Zombie stays in play');
check(!kept.pending && kept.active === 1, 'keep: the turn passes to the AI');

const ex = engine.apply(s, { type: 'choose', id: zombie });
check(knifeGain(ex) === 0 && ex.players[1].loot === 4, `exhaust the Zombie: AI gains nothing, starts turn 11 on 3 + 1 = 4 (got ${ex.players[1].loot})`);
check(ex.players[0].exhausted.includes(zombie) && !ex.players[0].party.includes(zombie), 'exhaust: Zombie goes to the Exhausted pile');
check(!ex.pending && ex.active === 1, 'exhaust: AI has no Companions, so no prompt for it and the turn passes');

// the test bot (and so the AI) exhausts a Companion worth less than the 2 loot it gives away (Zombie 1/0)
const bot = G.makeSmartBot(engine, {});
const pick = bot(s);
check(pick && pick.id === zombie, `bot answer to the Knife: exhaust the Zombie (got ${pick && pick.label})`);

// 3. Both players with Companions: the active player answers first, then the other player
{
  let t = play(80);
  // put 3 Zombies into the AI's Party Zone (test only)
  const comps = [0, 1, 2].map(() => engine.api.newObj(t, { kind: 'card', id: 'zombie', owner: 1 }));
  comps.forEach(u => { t.players[1].party.push(u); engine.api.creatureInit(t.objs[u]); t.objs[u].entered = 0; });
  t = engine.apply(t, R.actions[80]); // Done attacking: End Phase, Knife
  check(t.pending && t.pending.handler === 'knifeExhaust' && t.pending.player === 0, 'Jacob (active player) is asked first');
  t = engine.apply(t, { type: 'choose', id: 'keep' });
  check(t.pending && t.pending.handler === 'knifeExhaust' && t.pending.player === 1 && t.pending.options.length === 4, 'then the AI, with its 3 Companions and Keep');
  t = engine.apply(t, { type: 'choose', id: comps[0] });
  check(t.pending && t.pending.player === 1 && /up to 1 more/.test(t.pending.prompt), 'after 1 exhaust the AI may exhaust 1 more');
  t = engine.apply(t, { type: 'choose', id: comps[1] });
  check(!t.pending, 'after 2 exhausts the AI is not asked again');
  check(t.log.some(l => /^Jacob gains 2 loot \(Ritual Knife: AI kept 1 Companion\)/.test(l.text)), 'AI kept 1 of 3 Companions: Jacob gains 2');
  check(t.players[1].exhausted.includes(comps[0]) && t.players[1].exhausted.includes(comps[1]) && t.players[1].party.includes(comps[2]), 'the 2 exhausted Companions are in the AI Exhausted pile, the third stays in play');
}

// 4. The AI flees the Den on turn 7 instead of staying and losing Morwen to its End Phase
const t7 = play(52);
check(t7.phase === 'dungeon' && t7.active === 1, 'turn 7: AI Dungeon Update in Den of Scattered Bones');
const mor = engine.api.heroes(t7, 1)[0];
check(engine.api.health(t7, mor) === 5 && engine.api.aliveMonsters(t7, 1).length === 9, `Morwen on 5 Health, 9 Skeletons alive (${name(t7, mor)} ${engine.api.health(t7, mor)}, ${engine.api.aliveMonsters(t7, 1).length})`);
const sb = bot(t7);
check(sb && sb.type === 'dungeon' && sb.mode === 'flip', `test bot Flees (got ${sb && sb.label})`);
for (let k = 0; k < 5; k++) { // trust roll and look-ahead both: the flee is marked urgent so it always plays
  const m = G.makeAI(engine, 'default', { seed: 5 + k })(t7);
  check(m && m.type === 'dungeon' && m.mode === 'flip', `default AI (seed ${5 + k}) Flees`);
}
// but not when it can't afford it: the Flee would leave it on 0 loot
const poor = JSON.parse(JSON.stringify(t7)); poor.players[1].loot = engine.cfg.fleeLoss;
const sp = bot(poor);
check(sp && sp.mode === 'stay', `with only ${engine.cfg.fleeLoss} loot the bot stays (got ${sp && sp.label})`);
// and it stays when the room can't kill it (Morwen at full Health)
const healthy = JSON.parse(JSON.stringify(t7)); healthy.objs[mor].damage = 0;
const sh = bot(healthy);
check(sh && sh.mode === 'stay', `Morwen at full Health: the bot stays (got ${sh && sh.label})`);

// 5. Second game (seed 29232): plays back to the end. The 4 picks after the last Stash attacks are the
// AI choosing Bellowing Pit's Cave Troll hits (2 Trolls x 2 different creatures), not a repeated prompt.
{
  const R2 = JSON.parse(fs.readFileSync(path.join(__dirname, 'replays', '2026-11-29-vs-ai-bellowing-pit.json'), 'utf8'));
  const e2 = G.createEngine(db, saved(R2.config));
  let g = e2.newGame(R2.startOpts), ok = true, pits = [];
  for (const a of R2.actions) {
    if (g.pending && g.pending.handler === 'trollPick') pits.push({ player: g.pending.player, id: a.id });
    try { g = e2.apply(g, a); } catch (err) { ok = false; check(false, 'second replay plays back: ' + err.message); break; }
  }
  if (ok) check(true, `second replay plays back cleanly (${R2.actions.length} moves)`);
  check(g.winner && g.winner.player === 0 && /AI started their turn with 0 loot/.test(g.winReason) && g.turn === 28, 'second replay: Jacob wins on turn 28, AI at 0 loot');
  const last4 = pits.slice(-4);
  check(last4.length === 4 && last4.every(x => x.player === 1), 'last 4 picks are the AI choosing Cave Troll targets');
  check(last4.length === 4 && last4[0].id !== last4[1].id && last4[2].id !== last4[3].id, 'each Troll hits 2 different creatures');
  check(!g.pending, 'no prompt left hanging after the win');
}

console.log(fails.length ? `\n${fails.length} FAILED` : '\nAll replay checks passed');
process.exit(fails.length ? 1 : 0);
