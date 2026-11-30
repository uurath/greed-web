// Sims for Proposed 2.7 (Mitch and Jacob, Nov 30 2026) and Mitch's 11 Neutral Heroes.
// Turns each change on one at a time against the 2.6 rules, then all together, with the test bot
// (src/smartbot.js) on random test decks. Also a deck with 3 Banshees, the stack Mitch hit.
// Run: node tests/sims-2-7.js [games per set]
const { G, db } = require('./balance.js');
const N = parseInt(process.argv[2] || '400', 10);
const HERO_IDS = Object.values(db.cards).filter(c => c.type === 'Hero').map(c => c.id);
const HERO_NAMES = new Set(Object.values(db.cards).filter(c => c.type === 'Hero').map(c => c.name));
const NEUTRAL = Object.values(db.cards).filter(c => c.type === 'Hero' && c.cls === 'Neutral').map(c => c.id);
const OLD = { uniqueHeroes: false, heroesNoStash: false, exhaustPlayCost: false, neutralHeroes: false, suspendedCards: 'beastman' };
const NEW = { uniqueHeroes: true, heroesNoStash: true, exhaustPlayCost: true, neutralHeroes: true, suspendedCards: 'beastman' };
const MIDS = ['enc-ambush-at-the-inn', 'enc-local-graveyard', 'enc-watch-house-on-fire', 'enc-the-dark-gates', 'enc-castle-courtyard', 'enc-madman-s-pathway', 'enc-oozing-hallway', 'enc-slave-pens'];
const rep = (a, n) => a.flatMap(x => Array(n).fill(x));
// Banshee stack: 3 Banshees and 3 other Heroes, Mitch's game (Nov 30 2026)
const bansheeDeck = () => ({ start: ['banshee-of-lady-rose', 'banshee-of-lady-rose', 'banshee-of-lady-rose', 'phoenix'],
  main: [...rep(['phoenix', 'morwen', 'old-tombtongue'], 2), ...rep(['one-handed-sword', 'sickle', 'bow', 'helmet', 'ring-armor', 'spear', 'knife', 'crossbow', 'javelin', 'fireball'], 3)], ch1: 'enc-stockade', mids: MIDS, boss: 'enc-zayvrot-the-red-death' });

function run(name, cfg, opts) {
  opts = opts || {};
  const e = G.createEngine(db, cfg);
  const bot = [G.makeSmartBot(e, {}), G.makeSmartBot(e, {})];
  const r = { name, games: 0, rounds: [], drain: 0, first: 0, stackTurns: 0, turns: 0, heroStash: 0, exhaustLoot: 0, exhausts: 0,
    fb: 0, fbDmg: 0, ashe: 0, abil: 0, played: {}, won: {}, seatWins: [0, 0], caps: 0, crash: 0 };
  for (let g = 0; g < N; g++) {
    let s;
    try {
      s = e.newGame({ seed: 5000 + g, decks: opts.decks ? opts.decks(g) : undefined });
      let k = 0;
      while (!s.winner && k++ < 6000 && s.turn < 200) {
        if (s.phase === 'precombat' && !s.pending && s.attacks.length === 0) {
          r.turns++;
          const ids = e.api.heroes(s, s.active).map(u => e.def(s, u).id);
          if (ids.length !== new Set(ids).size) r.stackTurns++;
        }
        const a = bot[e.actor(s)](s);
        if (a.type === 'ability') r.abil++;
        if (a.type === 'draw' && a.mode === 'exhaust') { r.exhausts++; r.exhaustLoot += e.api.exhaustValue(s, a.uid); }
        s = e.apply(s, a);
      }
    } catch (err) { r.crash++; if (r.crash < 3) console.log(name, 'crash', 5000 + g, err.message); continue; }
    if (!s.winner) { r.caps++; continue; }
    r.games++;
    r.rounds.push(Math.ceil(s.turn / 2));
    if (/0 loot/.test(s.winReason)) r.drain++;
    if (s.winner.player === s.first) r.first++;
    r.seatWins[s.winner.player]++;
    const playedBy = [new Set(), new Set()];
    s.log.forEach(l => {
      let m = l.text.match(/^(.*?) stashes (.*?)(?: \(|\.$)/);
      if (m && HERO_NAMES.has(m[2])) r.heroStash++;
      m = l.text.match(/^Fireball: .* every Hero takes (\d+)/);
      if (m) { r.fb++; r.fbDmg += +m[1]; }
      if (/loses \d+ loot \(Ashe Nightshade\)/.test(l.text) && l.p === s.active) r.ashe += 0.5;
      m = l.text.match(/^(.*?) plays (.*?)(?: from| \(|\.$)/);
      if (m) { const id = Object.values(db.cards).find(c => c.name === m[2]); if (id && id.type === 'Hero') playedBy[s.players[0].name === m[1] ? 0 : 1].add(id.id); }
    });
    [0, 1].forEach(p => playedBy[p].forEach(id => { r.played[id] = (r.played[id] || 0) + 1; if (s.winner.player === p) r.won[id] = (r.won[id] || 0) + 1; }));
  }
  return r;
}
const med = a => { const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length / 2)] || 0; };
const pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '-';
function show(r) {
  const n = r.games;
  console.log(`== ${r.name}: ${n} games (${r.crash} crashed, ${r.caps} capped)`);
  console.log(`  rounds median ${med(r.rounds)}, drain wins ${pct(r.drain, n)}, first player wins ${pct(r.first, n)}, seat 1 wins ${pct(r.seatWins[0], n)}`);
  console.log(`  turns with 2+ copies of one Hero in play ${pct(r.stackTurns, r.turns)}, Heroes stashed per game ${(r.heroStash / n).toFixed(2)}`);
  console.log(`  Draw Phase exhausts per game ${(r.exhausts / n).toFixed(2)}, loot from them ${(r.exhaustLoot / n).toFixed(2)} (${r.exhausts ? (r.exhaustLoot / r.exhausts).toFixed(2) : 0} each)`);
  console.log(`  Fireballs that hit per game ${(r.fb / n).toFixed(2)} (avg ${r.fb ? (r.fbDmg / r.fb).toFixed(1) : 0} to every Hero), Hero ability uses per game ${(r.abil / n).toFixed(2)}`);
  return r;
}
const sets = [
  ['2.6 as is (before)', OLD],
  ['+ 1 copy of each Hero', Object.assign({}, OLD, { uniqueHeroes: true })],
  ['+ Heroes can\'t be stashed', Object.assign({}, OLD, { heroesNoStash: true })],
  ['+ exhaust pays half the play cost', Object.assign({}, OLD, { exhaustPlayCost: true })],
  ['+ the 11 Neutral Heroes', Object.assign({}, OLD, { neutralHeroes: true })],
  ['all of 2.7 (after)', NEW],
];
const out = sets.map(([n, c]) => show(run(n, c)));
const bOld = show(run('Banshee stack deck vs Banshee stack, 2.6', OLD, { decks: () => [bansheeDeck(), bansheeDeck()] }));
const bNew = show(run('Banshee stack deck vs Banshee stack, 1 copy of each Hero', Object.assign({}, OLD, { uniqueHeroes: true }), { decks: () => [bansheeDeck(), bansheeDeck()] }));
const all = out[out.length - 1];
console.log('\n== Neutral Heroes in the "after" games: how often a player played it, and how often that player won');
const rows = HERO_IDS.filter(id => all.played[id]).map(id => [id, all.played[id], all.won[id] || 0]).sort((a, b) => b[2] / b[1] - a[2] / a[1]);
rows.forEach(([id, p, w]) => console.log(`  ${NEUTRAL.includes(id) ? '*' : ' '} ${id}: played in ${p} games, won ${pct(w, p)}`));
console.log('  (* = Neutral Hero. A Hero that wins much more than 50% is a lead to look at, not proof: the bot plays every card the same simple way.)');
