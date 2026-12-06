// Per-card and per-class sims with the test bot (src/smartbot.js) on random test decks.
//   node tests/sims-cards.js [games] [root] [--json out.json]
// For every playable card: how often a player drew it, how often they used it once drawn (played,
// equipped, cast, sprung as a Trap, or used as a Reaction), and the win rate of players who used it.
// Point [root] at another checkout to get "before" numbers from that build's bot.
// Also used by tests/coverage.js (require it and call run()).
const fs = require('fs'), path = require('path');

function load(root) {
  // a fresh copy of the Greed globals per root, so two checkouts can run in one process
  const saved = globalThis.Greed;
  globalThis.Greed = {};
  ['csv', 'data', 'config', 'keywords', 'engine', 'effects', 'bot', 'smartbot'].forEach(f => {
    const file = path.join(root, 'src', f + '.js');
    if (!fs.existsSync(file)) return;
    delete require.cache[require.resolve(file)];
    require(file);
  });
  const G = globalThis.Greed;
  globalThis.Greed = saved || G;
  const rd = f => fs.readFileSync(path.join(root, 'data', f), 'utf8');
  const db = G.loadData({ cards: rd('cards.csv'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });
  return { G, db };
}

// Which card a move "uses". A Reaction is credited to the Gear that gives it, or the creature.
function usedCards(e, s, a) {
  const d = u => e.def(s, u);
  const id = u => (d(u) || {}).id;
  switch (a.type) {
    case 'play': case 'stashPlay': return (d(a.uid) || {}).type === 'Trap' ? [] : [id(a.uid)]; // a Trap counts once sprung
    case 'spring': return [id(a.uid)];
    case 'attack': return a.mode === 'gauche' ? ['main-gauche'] : [];
    case 'ability': return [id(a.uid)];
    case 'counter': return [];
    case 'cardReaction': {
      if (a.gear) return [id(a.gear)];
      if (a.mode === 'deflect') return ['deflecting-orb'];
      if (a.mode === 'sabotage') return ['cloak-of-sabotage'];
      if (a.mode === 'hide') {
        const g = (s.objs[a.uid].gear || []).map(id).find(x => x === 'hide-armor' || x === 'hide');
        return [g || id(a.uid)];
      }
      return [id(a.uid)];
    }
    default: return [];
  }
}

function run(opts) {
  opts = Object.assign({ games: 400, seed: 5000, root: path.join(__dirname, '..'), cfg: {} }, opts || {});
  const { G, db } = load(opts.root);
  const e = G.createEngine(db, opts.cfg);
  const bots = [G.makeSmartBot(e, {}), G.makeSmartBot(e, {})];
  const card = {}; // id -> { decks, drawn, used, uses, wonUsed, wonDrawnUnused, drawnUnused }
  const C = id => card[id] || (card[id] = { decks: 0, drawn: 0, used: 0, uses: 0, fires: 0, wonUsed: 0, drawnUnused: 0, wonDrawnUnused: 0 });
  const cls = {}; // class -> { played, won }
  const moves = {}; // reaction / spring modes
  const r = { games: 0, crash: 0, caps: 0, rounds: [], drain: 0, first: 0, deaths: 0, card, cls, moves, crashes: [] };
  for (let g = 0; g < opts.games; g++) {
    let s;
    const drawn = [new Set(), new Set()], used = [new Set(), new Set()];
    const seen = [new Set(), new Set()];
    const note = st => [0, 1].forEach(p => st.players[p].hand.forEach(u => {
      if (seen[p].has(u)) return; seen[p].add(u);
      const dd = e.def(st, u); if (dd) drawn[p].add(dd.id);
    }));
    try {
      s = e.newGame({ seed: opts.seed + g });
      [0, 1].forEach(p => {
        // cards that start in play (starting Hero picks) count as drawn and used
        s.players[p].party.forEach(u => { const dd = e.def(s, u); if (dd) { drawn[p].add(dd.id); used[p].add(dd.id); } });
      });
      note(s);
      let k = 0;
      while (!s.winner && k++ < 6000 && s.turn < 200) {
        const p = e.actor(s);
        const a = bots[p](s);
        if (!a) break;
        if (a.type === 'cardReaction' || a.type === 'spring' || a.type === 'counter') {
          const m = a.type === 'spring' ? 'spring ' + e.def(s, a.uid).id : a.type === 'counter' ? 'counter' : a.mode;
          moves[m] = (moves[m] || 0) + 1;
        }
        if (s.pending && s.pending.handler === 'pickStarter') { const dd = e.def(s, a.id); if (dd) { drawn[p].add(dd.id); used[p].add(dd.id); } }
        if ((a.type === 'play' || a.type === 'stashPlay') && e.def(s, a.uid)) drawn[p].add(e.def(s, a.uid).id);
        usedCards(e, s, a).forEach(id => {
          if (!id) return; used[p].add(id); C(id).uses++;
          if (a.type === 'spring' || a.type === 'cardReaction' || a.type === 'attack') C(id).fires++; // Trap sprung, Reaction used, Main-Gauche swing
        });
        s = e.apply(s, a);
        note(s);
      }
    } catch (err) { r.crash++; if (r.crashes.length < 3) r.crashes.push(`seed ${opts.seed + g}: ${err.message}`); continue; }
    if (!s.winner) { r.caps++; continue; }
    r.games++;
    r.rounds.push(Math.ceil(s.turn / 2));
    if (/0 loot/.test(s.winReason)) r.drain++;
    if (s.winner.player === s.first) r.first++;
    r.deaths += s.log.filter(l => /Hero died/.test(l.text)).length;
    [0, 1].forEach(p => {
      const won = s.winner.player === p;
      const list = s.players[p].deckList;
      new Set(list.start.concat(list.main)).forEach(id => C(id).decks++);
      drawn[p].forEach(id => {
        const c = C(id); c.drawn++;
        if (used[p].has(id)) { c.used++; if (won) c.wonUsed++; } else { c.drawnUnused++; if (won) c.wonDrawnUnused++; }
      });
      // a class counts as played when one of its Heroes was in play for this player
      const cs = new Set();
      used[p].forEach(id => { const d = db.cards[id]; if (d && d.type === 'Hero') cs.add(d.cls || 'Neutral'); });
      cs.forEach(c => { const o = cls[c] || (cls[c] = { played: 0, won: 0 }); o.played++; if (won) o.won++; });
    });
  }
  r.pool = Object.values(db.cards).filter(c => c.playable && !c.retired).map(c => ({ id: c.id, name: c.name, type: c.type, cls: c.cls || 'Neutral', status: c.status }));
  return r;
}

function report(r, title) {
  const pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '-';
  const q = (a, p) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : '-'; };
  const L = [`## ${title}`,
    `- finished ${r.games}, crashed ${r.crash}, hit the turn cap ${r.caps}`,
    `- rounds: median ${q(r.rounds, 0.5)}, p90 ${q(r.rounds, 0.9)}; drain wins ${pct(r.drain, r.games)}; first player wins ${pct(r.first, r.games)}; Hero deaths per game ${(r.deaths / Math.max(1, r.games)).toFixed(1)}`,
    `- class win rate when played: ${Object.keys(r.cls).sort().map(c => `${c} ${pct(r.cls[c].won, r.cls[c].played)} (${r.cls[c].played})`).join(', ')}`,
    `- Reactions and Traps per game: ${Object.entries(r.moves).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${(v / Math.max(1, r.games)).toFixed(2)}`).join(', ')}`,
    '', '### Per card (use rate = used once drawn; win = win rate of players who used it)'];
  const types = ['Item', 'Trap', 'Spell', 'Subclass', 'Heroic Class', 'Companion', 'Hero'];
  types.forEach(t => {
    const list = r.pool.filter(c => c.type === t);
    if (!list.length) return;
    L.push(`- ${t}:`);
    list.map(c => Object.assign({}, c, r.card[c.id] || { drawn: 0, used: 0, uses: 0, fires: 0, wonUsed: 0 }))
      .sort((a, b) => (b.used / Math.max(1, b.drawn)) - (a.used / Math.max(1, a.drawn)))
      .forEach(c => L.push(`  - ${c.id}: use ${pct(c.used, c.drawn)} of ${c.drawn} drawn, win ${pct(c.wonUsed, c.used)}${c.fires ? `, fired ${(c.fires / Math.max(1, r.games)).toFixed(2)}/game` : ''}`));
  });
  return L.join('\n');
}

module.exports = { run, report, usedCards };

if (require.main === module) {
  const args = process.argv.slice(2);
  const ji = args.indexOf('--json');
  const jout = ji >= 0 ? args.splice(ji, 2)[1] : null;
  const games = parseInt(args[0] || '400', 10);
  const root = path.resolve(args[1] || path.join(__dirname, '..'));
  const t0 = Date.now();
  const r = run({ games, root });
  console.log(report(r, `${path.basename(root)} (${games} games, ${((Date.now() - t0) / 1000).toFixed(0)} s)`));
  if (r.crashes.length) console.log('crashes:', r.crashes.join(' | '));
  if (jout) fs.writeFileSync(jout, JSON.stringify(r));
}
