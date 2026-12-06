// Sims for rules 2.8: Mitch's big item patch and his R38 answers (from Mitch, Dec 2026). Test bot (src/smartbot.js) on
// random test decks. Point it at another checkout for the "before" numbers:
//   node tests/sims-2-8.js [games] [root]      root defaults to this repo
// With this repo it runs: the new cards with the 2.7 rules, then each 2.8 switch on its own,
// then everything on (the 2.8 defaults). With an older checkout it runs that build's defaults.
const fs = require('fs'), path = require('path');
const N = parseInt(process.argv[2] || '400', 10);
const root = path.resolve(process.argv[3] || path.join(__dirname, '..'));
['csv', 'data', 'config', 'engine', 'effects', 'bot', 'smartbot'].forEach(f => require(path.join(root, 'src', f + '.js')));
const G = globalThis.Greed;
const rd = f => fs.readFileSync(path.join(root, 'data', f), 'utf8');
const db = G.loadData({ cards: rd('cards.csv'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });
const isNew = (G.CONFIG_FLAGS || []).some(f => f.key === 'encounterDamage30');
const OLDR = { encounterDamage30: false, encounterIgnoresArmor: true, stashEquipFree: false, oneTrinket: false };
const SETS = isNew ? [
  ['New cards, 2.7 rules', OLDR],
  ['+ monsters hit Armor', Object.assign({}, OLDR, { encounterIgnoresArmor: false })],
  ['+ Encounter damage buffs', Object.assign({}, OLDR, { encounterDamage30: true })],
  ['+ 1 Trinket per Hero', Object.assign({}, OLDR, { oneTrinket: true })],
  ['2.8 (all on)', {}]
] : [['2.7 live (main)', {}]];
const CLS = ['Warrior', 'Rogue', 'Priest', 'Wizard', 'Neutral'];
const pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '-';
const q = (a, p) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : '-'; };

function run(name, cfg) {
  const e = G.createEngine(db, cfg);
  const bot = [G.makeSmartBot(e, {}), G.makeSmartBot(e, {})];
  const r = { name, games: 0, rounds: [], drain: 0, first: 0, crash: 0, caps: 0, deaths: 0, used: {}, springs: {}, reacts: {}, raid: 0,
    clsPlayed: {}, clsWon: {}, encDmg: 0 };
  for (let g = 0; g < N; g++) {
    let s;
    try {
      s = e.newGame({ seed: 5000 + g });
      let k = 0;
      while (!s.winner && k++ < 6000 && s.turn < 200) {
        const a = bot[e.actor(s)](s);
        if (a.type === 'play' || a.type === 'stashPlay') { const d = e.def(s, a.uid); if (d && d.type !== 'Hero' && d.type !== 'Companion') r.used[d.id] = (r.used[d.id] || 0) + 1; }
        if (a.type === 'spring') { const d = e.def(s, a.uid); r.springs[d.id] = (r.springs[d.id] || 0) + 1; }
        if (a.type === 'cardReaction') r.reacts[a.mode] = (r.reacts[a.mode] || 0) + 1;
        if (a.type === 'counter') r.reacts.counter = (r.reacts.counter || 0) + 1;
        s = e.apply(s, a);
      }
    } catch (err) { r.crash++; if (r.crash < 3) console.log(name, 'crash', 5000 + g, err.message); continue; }
    if (!s.winner) { r.caps++; continue; }
    r.games++;
    r.rounds.push(Math.ceil(s.turn / 2));
    if (/0 loot/.test(s.winReason)) r.drain++;
    if (s.winner.player === s.first) r.first++;
    const playedBy = [new Set(), new Set()];
    s.log.forEach(l => {
      let m = l.text.match(/\(Raid \(.*?\)\)/); if (m && / gains (\d+)/.test(l.text)) r.raid += +l.text.match(/ gains (\d+)/)[1];
      if (/Hero died/.test(l.text)) r.deaths++;
      m = l.text.match(/^(.*?) plays (.*?)(?: from| \(|\.$)/);
      if (m) { const c = Object.values(db.cards).find(x => x.name === m[2]); if (c && c.type === 'Hero') playedBy[s.players[0].name === m[1] ? 0 : 1].add(c.cls || 'Neutral'); }
    });
    s.players.forEach((P, p) => P.party.concat(P.exhausted || []).forEach(u => { const d = e.def(s, u); if (d && d.type === 'Hero') playedBy[p].add(d.cls || 'Neutral'); }));
    [0, 1].forEach(p => playedBy[p].forEach(c => { r.clsPlayed[c] = (r.clsPlayed[c] || 0) + 1; if (s.winner.player === p) r.clsWon[c] = (r.clsWon[c] || 0) + 1; }));
  }
  return r;
}
const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${(v / N).toFixed(2)}`).join(', ');
const out = [];
SETS.forEach(([name, cfg]) => {
  const t0 = Date.now(), r = run(name, cfg);
  const lines = [`## ${name} (${N} games, ${((Date.now() - t0) / 1000).toFixed(0)} s)`,
    `- finished ${r.games}, crashed ${r.crash}, hit the turn cap ${r.caps}`,
    `- rounds: median ${q(r.rounds, 0.5)}, p90 ${q(r.rounds, 0.9)}`,
    `- drain wins ${pct(r.drain, r.games)}, first player wins ${pct(r.first, r.games)}`,
    `- Hero deaths per game ${(r.deaths / Math.max(1, r.games)).toFixed(1)}, Raid loot per game ${(r.raid / Math.max(1, r.games)).toFixed(2)}`,
    `- class win rate when played: ${CLS.map(c => `${c} ${pct(r.clsWon[c] || 0, r.clsPlayed[c] || 0)}`).join(', ')}`,
    `- non-Hero cards played per game (top 12): ${top(r.used, 12)}`,
    `- Traps sprung per game: ${top(r.springs, 10) || 'none'}`,
    `- Reactions per game: ${top(r.reacts, 10) || 'none'}`];
  console.log(lines.join('\n')); out.push(lines.join('\n'));
});
if (process.env.SIMS_OUT) fs.appendFileSync(process.env.SIMS_OUT, out.join('\n\n') + '\n\n');
