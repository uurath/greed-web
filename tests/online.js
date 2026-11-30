// Online play checks (no browser). Run: node tests/online.js [games]
// 1. What the guest sees: over many bot games, every state is redacted for each seat and checked:
//    no hidden card (other hand, other Traps, any deck card) is in the view, no seed or dice state,
//    the open choice of the other player is blank, and the public numbers match the real game.
// 2. Host and guest over an in-memory network: full games where the guest only ever sees views,
//    with a dropped connection mid-game (the guest reconnects and carries on), a stale move,
//    a third player trying the same room code, and the guest leaving and coming back.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
['csv', 'data', 'config', 'engine', 'effects', 'bot', 'net', 'online'].forEach(f => require(path.join(root, 'src', f + '.js')));
const G = globalThis.Greed;
const rd = f => fs.readFileSync(path.join(root, 'data', f), 'utf8');
const db = G.loadData({ cards: rd('cards.csv'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });
const N = parseInt(process.argv[2] || '60', 10);
const fails = [];
const check = (ok, msg) => { if (!ok) { fails.push(msg); if (fails.length < 25) console.log('FAIL ' + msg); } };
const lcg = seed => { let r = seed >>> 0; return () => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return r / 4294967296; }; };

// ---------- 1. redaction ----------
function checkView(engine, s, seat, tag) {
  const acts = engine.actor(s) === seat ? engine.legalActions(s) : [];
  const v = G.online.viewFor(engine, s, seat, { acts });
  const other = 1 - seat, picking = s.phase === 'setup' && !(s.setup && s.setup.mull);
  const forced = s.pending && s.pending.handler === 'mulligan' && s.pending.ctx && s.pending.ctx.forced;
  const named = new Set();
  acts.forEach(a => ['id', 'uid', 'source', 'target'].forEach(k => named.add(a[k])));
  if (s.pending && s.pending.player === seat) (s.pending.options || []).forEach(o => named.add(o.id));
  const leak = [];
  s.players[other].hand.forEach(u => { if (v.objs[u] && !(forced && s.pending.player === other)) leak.push('hand ' + u); });
  s.players[other].traps.forEach(u => { if (v.objs[u]) leak.push('trap ' + u); });
  [0, 1].forEach(p => s.players[p].deck.forEach(u => { if (v.objs[u] && !(picking && p === seat) && !(p === seat && named.has(u))) leak.push(`deck${p} ${u}`); }));
  if (picking) s.players[other].party.forEach(u => { if (v.objs[u]) leak.push('picked ' + u); });
  check(!leak.length, `${tag} seat ${seat}: hidden cards in view: ${leak.slice(0, 4).join(', ')}`);
  check(v.rng === undefined && v.seed === null, `${tag} seat ${seat}: seed or dice state in view`);
  check(!v.log.some(l => /Seed \d/.test(l.text)), `${tag} seat ${seat}: seed in log`);
  check(!v.log.some((l, i) => l.only === other && l.text !== l.pub), `${tag} seat ${seat}: the other player's private look in the log`);
  check(v.log.length === s.log.length, `${tag} seat ${seat}: log lines dropped`);
  check(!v.players[other].deckList, `${tag} seat ${seat}: other deck list in view`);
  check(v.players.every((P, p) => P.encDeck.every(x => x === null) && P.encDeck.length === s.players[p].encDeck.length), `${tag}: Encounter deck order in view`);
  check(v.players.every((P, p) => P.deck.length === s.players[p].deck.length && P.hand.length === s.players[p].hand.length), `${tag}: pile counts differ`);
  if (!picking) check(v.players.every(P => P.deck.every(x => x === null)), `${tag} seat ${seat}: deck order in view`);
  if (s.pending && s.pending.player !== seat) check(!v.pending.options.length, `${tag} seat ${seat}: other player's choice options in view`);
  check(engine.actor(v) === engine.actor(s), `${tag}: actor differs in view`);
  // the board the guest draws: same numbers as the real game
  [0, 1].forEach(p => {
    check(v.players[p].loot === s.players[p].loot, `${tag}: loot differs`);
    if (picking && p === other) return;
    s.players[p].party.forEach(u => {
      if (!v.objs[u]) { check(false, `${tag}: party card ${u} missing`); return; }
      const a = engine.stats(s, u), b = engine.stats(v, u);
      check(a.attack === b.attack && a.maxHealth === b.maxHealth && engine.health(s, u) === engine.health(v, u) && engine.armorNow(s, u) === engine.armorNow(v, u), `${tag}: stats differ for ${u}`);
    });
  });
  s.players[seat].hand.forEach(u => { check(!!v.objs[u], `${tag}: own hand card ${u} missing`); try { check(engine.api.cost(s, u, seat) === engine.api.cost(v, u, seat), `${tag}: cost differs ${u}`); } catch (e) { check(false, `${tag}: cost crashed on view: ${e.message}`); } });
  JSON.stringify(v);
  return v;
}
const engine = G.createEngine(db, {});
const engineByChoice = G.createEngine(db, { mulliganByChoice: true });
let states = 0;
for (let g = 0; g < N; g++) {
  const eng = g % 3 === 2 ? engineByChoice : engine;
  const rnd = lcg(500 + g);
  let s = eng.newGame({ seed: 7000 + g });
  for (let step = 0; step < 4000 && !s.winner; step++) {
    if (step % 3 === 0 || s.phase === 'setup') { checkView(eng, s, 0, `game ${g} step ${step}`); checkView(eng, s, 1, `game ${g} step ${step}`); states++; }
    const a = G.randomBot(eng, s, rnd);
    if (!a) break;
    s = eng.apply(s, a);
  }
}
console.log(`redaction: ${states} states x 2 seats checked over ${N} games`);

// ---------- 2. host and guest over a network ----------
const T = { ping: 40, dead: 260, backoff: [20, 40, 60] };
function match(seed, opts) {
  opts = opts || {};
  return new Promise(resolve => {
    const mem = G.net.memory();
    const eng = G.createEngine(db, opts.config || {});
    const rnd = lcg(seed);
    let s = eng.newGame({ seed, names: ['Host', 'Guest'] }), actions = [], gameId = 'g' + seed;
    const res = { guestMoves: 0, hostMoves: 0, rejoins: 0, stale: 0, staleFixed: false, rejected: null, leaks: 0, cut: false, left: false, done: false, views: 0 };
    let host, guest, finished = false, lastView = null;
    function push() {
      const acts = eng.actor(s) === 1 ? eng.legalActions(s) : [];
      host.push({ t: 'state', gameId, n: actions.length, view: G.online.viewFor(eng, s, 1, { acts }), acts });
    }
    function hostTurn() {
      if (finished) return;
      if (s.winner || actions.length > 3000) { finish(); return; }
      if (eng.actor(s) !== 0) return;
      const a = G.randomBot(eng, s, rnd);
      s = eng.apply(s, a); actions.push(a); res.hostMoves++;
      push();
      setTimeout(hostTurn, 0);
    }
    function finish() { if (finished) return; finished = true; res.done = !!s.winner; res.turns = s.turn; setTimeout(() => { guest.close(); host.close(); resolve(res); }, 30); }
    host = G.online.host({ code: 'ROOM1', transport: mem, hostName: 'Host', timing: T }, {
      onGuest: info => { if (info.rejoin) res.rejoins++; },
      onGuestGone: why => { if (why === 'left') res.left = true; },
      onAction: (a, n) => {
        if (n !== actions.length) { res.stale++; push(); return; }
        if (a.type !== 'manual' && eng.actor(s) !== 1) { push(); return; }
        try { s = eng.apply(s, a); actions.push(a); res.guestMoves++; } catch (e) { host.say({ t: 'flash', msg: e.message }); }
        push(); setTimeout(hostTurn, 0);
      },
    });
    host.push({ t: 'start', gameId, config: eng.cfg });
    push();
    const token = 'tok-' + seed;
    function makeGuest() {
      return G.online.guest({ code: 'ROOM1', transport: mem, name: 'Guest', token, timing: T }, {
        onState: m => {
          res.views++;
          lastView = m.view;
          // the guest's copy never holds the host's hand
          if (m.view.players[0].hand.some(u => u && m.view.objs[u]) && !(m.view.pending && m.view.pending.ctx.forced)) res.leaks++;
          if (m.view.pending && m.view.pending.handler === 'mulligan' && m.view.pending.player === 1 && m.acts.some(a => a.id === 'keep')) res.choice = (res.choice || 0) + 1;
          if (finished || !m.acts.length) return;
          // once, send a move with an old number: the host must ignore it and resend
          if (!res.stale && m.n > 4) { guest.act(m.acts[0], m.n - 1); return; }
          if (res.stale && !res.staleFixed) res.staleFixed = true;
          // drop the connection once mid-game, the guest should come back on its own
          if (!res.cut && m.n > 30) { res.cut = true; mem.cut(); return; }
          // leave and come back once (like closing the tab and opening the link again)
          if (opts.leave && !res.left && m.n > 60) { guest.close(); setTimeout(() => { guest = makeGuest(); }, 80); return; }
          const a = m.acts[Math.floor(rnd() * m.acts.length)];
          setTimeout(() => guest.act(a, m.n), 0);
        },
      });
    }
    guest = makeGuest();
    // a third browser with the same code is turned away while the guest is connected
    setTimeout(() => {
      G.online.guest({ code: 'ROOM1', transport: mem, name: 'Intruder', token: 'other', timing: T }, { onReject: why => { res.rejected = why; } });
    }, 50);
    setTimeout(hostTurn, 10);
    setTimeout(() => { if (!finished) { res.timeout = true; finish(); } }, 60000);
  });
}
(async () => {
  const M = Math.max(3, Math.min(8, Math.ceil(N / 10)));
  for (let i = 0; i < M; i++) {
    const r = await match(900 + i, { leave: i % 2 === 1, config: i % 3 === 2 ? { mulliganByChoice: true } : {} });
    const tag = `match ${i}`;
    check(r.done, `${tag}: game did not finish (${r.timeout ? 'timed out' : 'stopped'}, turn ${r.turns})`);
    check(r.guestMoves > 5 && r.hostMoves > 5, `${tag}: both sides moved (host ${r.hostMoves}, guest ${r.guestMoves})`);
    check(r.choice >= 1, `${tag}: guest was not offered Keep or Mulligan over the network`);
    check(r.leaks === 0, `${tag}: guest saw the host's hand ${r.leaks} times`);
    check(r.stale >= 1 && r.staleFixed, `${tag}: stale move not ignored and resent`);
    check(r.rejected === 'full', `${tag}: third player not turned away (${r.rejected})`);
    check(r.cut && r.rejoins >= 1, `${tag}: guest did not reconnect after the drop (rejoins ${r.rejoins})`);
    if (i % 2 === 1) check(r.left && r.rejoins >= 2, `${tag}: guest did not come back after leaving`);
    console.log(`${tag}: turn ${r.turns}, host ${r.hostMoves} moves, guest ${r.guestMoves} moves, ${r.rejoins} rejoins, ${r.views} views${r.left ? ', left and came back' : ''}`);
  }
  // the framer cuts big messages into pieces and puts them back together
  const got = [];
  const f = G.net._framer(raw => f.feed(raw), o => got.push(o));
  const big = { t: 'x', s: 'y'.repeat(100000), n: [1, 2, 3] };
  f.send(big); f.send({ t: 'small' });
  check(got.length === 2 && got[0].s.length === 100000 && got[1].t === 'small', 'framer: big message did not survive');
  check(/^[A-Z2-9]{5}$/.test(G.net.makeCode()) && !/[01OIL]/.test(G.net.makeCode()), 'room code alphabet');
  console.log(fails.length ? `\n${fails.length} FAILED` : '\nall online checks passed');
  process.exit(fails.length ? 1 : 0);
})();
