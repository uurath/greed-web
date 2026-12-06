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
let states = 0, movesChecked = 0;
for (let g = 0; g < N; g++) {
  const eng = g % 3 === 2 ? engineByChoice : engine;
  const rnd = lcg(500 + g);
  let s = eng.newGame({ seed: 7000 + g });
  for (let step = 0; step < 4000 && !s.winner; step++) {
    if (step % 3 === 0 || s.phase === 'setup') { checkView(eng, s, 0, `game ${g} step ${step}`); checkView(eng, s, 1, `game ${g} step ${step}`); states++; }
    const a = G.randomBot(eng, s, rnd);
    if (!a) break;
    if (step % 3 === 0) { // the host takes every legal move back from the network (new fields like 'was' included)
      const r = G.online.checkGuestAction(eng, s, JSON.parse(JSON.stringify(a)), eng.actor(s));
      check(r.ok && G.moveKey(r.a) === G.moveKey(a), `game ${g} step ${step}: host refused a legal move ${G.moveKey(a)}: ${r.why}`);
      movesChecked++;
    }
    s = eng.apply(s, a);
  }
}
console.log(`redaction: ${states} states x 2 seats checked over ${N} games, ${movesChecked} legal moves passed the host's check`);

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
    host = G.online.host({ code: 'ROOM1', transport: mem, hostName: 'Host', timing: T, rate: { n: 1e6, ms: 1000 } }, { // bots move far faster than people
      onGuest: info => { if (info.rejoin) res.rejoins++; },
      onGuestGone: why => { if (why === 'left') res.left = true; },
      onAction: (a, n) => {
        if (n !== actions.length) { res.stale++; push(); return; }
        const r = G.online.checkGuestAction(eng, s, a, 1); // the same check the host's screen uses
        if (!r.ok) { res.refused = (res.refused || 0) + 1; host.say({ t: 'flash', msg: r.why }); push(); return; }
        try { s = eng.apply(s, r.a); actions.push(r.a); res.guestMoves++; } catch (e) { host.say({ t: 'flash', msg: e.message }); }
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
// ---------- 3. room chat ----------
// The host stamps every message and sends it to both screens; the guest gets the whole list again
// when it comes back; a flood from the guest is cut off; a reloaded host keeps the conversation.
function chatChecks() {
  return new Promise(resolve => {
    const mem = G.net.memory();
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const hostGot = [], guestGot = [], logs = [], flashes = [];
    const rate = G.online.CHAT_RATE; G.online.CHAT_RATE = { n: rate.n, ms: 300 }; // a short window so the test doesn't wait 8 s
    const host = G.online.host({ code: 'CHAT1', transport: mem, hostName: 'Jacob', timing: T, chat: [{ t: 'chat', id: 3, from: 0, name: 'Jacob', text: 'from before the reload', at: 1 }] }, { onChat: m => hostGot.push(m) });
    const hooks = { onChat: m => guestGot.push(m), onChatLog: l => logs.push(l), onFlash: m => flashes.push(m) };
    let guest = G.online.guest({ code: 'CHAT1', transport: mem, name: 'Mitch', token: 'chat-tok', timing: T }, hooks);
    (async () => {
      await wait(80);
      check(logs.length === 1 && logs[0].length === 1 && logs[0][0].text === 'from before the reload', 'chat: guest gets the saved list when it joins');
      check(guest.chat('  hello\n there  '), 'chat: guest send reports success while connected');
      await wait(40);
      check(hostGot.length === 1 && hostGot[0].text === 'hello there' && hostGot[0].from === 1 && hostGot[0].name === 'Mitch', 'chat: host gets the guest message, cleaned and stamped');
      check(guestGot.length === 1 && guestGot[0].id === hostGot[0].id, 'chat: guest sees its own message come back with the same id');
      check(hostGot[0].id === 4, 'chat: ids carry on after the saved list (' + hostGot[0].id + ')');
      const hm = host.chat('gl hf');
      await wait(40);
      check(hm && hm.from === 0 && guestGot.some(m => m.id === hm.id && m.text === 'gl hf'), 'chat: guest gets the host message');
      check(host.chat('   ') === null && !guest.chat(''), 'chat: empty messages are not sent');
      const long = 'x'.repeat(500);
      guest.chat(long); await wait(40);
      check(hostGot[hostGot.length - 1].text.length === G.online.CHAT_MAX, 'chat: long messages are cut to ' + G.online.CHAT_MAX);
      const before = hostGot.length;
      for (let i = 0; i < 12; i++) guest.chat('spam ' + i);
      await wait(60);
      const through = hostGot.length - before;
      check(through < 12 && through <= G.online.CHAT_RATE.n && flashes.some(f => f.chat), `chat: a flood is cut off (${through} of 12 went through) and the guest is told`);
      await wait(320); // the flood window passes
      check(guest.chat('<b>hi</b>'), 'chat: html-looking text can be sent');
      await wait(40);
      check(hostGot[hostGot.length - 1].text === '<b>hi</b>', 'chat: text is kept as typed (escaped only when drawn)');
      // the guest drops and comes back: it gets the full list again
      const n = host.chatLog().length;
      guest.close(); await wait(30);
      check(!guest.chat('while gone'), 'chat: sending while disconnected reports failure');
      guest = G.online.guest({ code: 'CHAT1', transport: mem, name: 'Mitch', token: 'chat-tok', timing: T }, hooks);
      await wait(80);
      const last = logs[logs.length - 1];
      check(logs.length === 2 && last.length === n && last[last.length - 1].text === '<b>hi</b>', 'chat: a guest that comes back gets the whole list again');
      check(host.chatLog().length <= G.online.CHAT_KEEP, 'chat: the host keeps at most ' + G.online.CHAT_KEEP);
      check(G.online.cleanChat('a\u0000b\tc') === 'a b c', 'chat: control characters are removed');
      guest.close(); host.close(); G.online.CHAT_RATE = rate;
      await wait(400);
      console.log('chat: ' + host.chatLog().length + ' messages in the room log, all chat checks run');
      resolve();
    })();
  });
}

// ---------- 4. the host checks every guest move and Manual fix ----------
// A changed copy of the page can send anything. Moves must be legal now; fixes are rebuilt from
// whole numbers, cards the guest can see and known zones; fixes on the host's side need the host.
function fixChecks() {
  const eng = G.createEngine(db, {});
  const rnd = lcg(4242);
  let s = eng.newGame({ seed: 4242 });
  // play on until both players have a creature out and the host holds cards
  for (let i = 0; i < 3000 && !s.winner; i++) {
    if (s.phase !== 'setup' && !s.pending && s.players.every(P => P.party.length) && s.players[0].hand.length) break;
    s = eng.apply(s, G.randomBot(eng, s, rnd));
  }
  const C = G.online.checkGuestAction;
  const ok = (a, why) => { const r = C(eng, s, a, 1); check(r.ok, 'fix: should pass: ' + why + (r.why ? ' (' + r.why + ')' : '')); return r; };
  const bad = (a, why) => { const r = C(eng, s, a, 1); check(!r.ok, 'fix: should be refused: ' + why); return r; };
  const L = (player, delta) => ({ type: 'manual', op: 'loot', player, delta });
  bad(L(1, '5'), 'loot delta "5" (text)');
  bad(L(1, 'abc'), 'loot delta "abc"');
  bad(L(1, 2.5), 'loot delta 2.5');
  bad(L(1, 0), 'loot delta 0');
  bad(L(1, 11), 'loot delta 11');
  bad(L(1, NaN), 'loot delta NaN');
  bad(L(7, 1), 'player 7');
  bad(L('1', 1), 'player "1"');
  let r = ok(L(1, 1), 'own +1 loot');
  check(r.ask === false, 'fix: own loot goes straight through');
  r = ok(L(0, -1), 'host -1 loot');
  check(r.ask === true, 'fix: host loot asks the host');
  const before = s.players[1].loot;
  const after = eng.apply(s, C(eng, s, L(1, 1), 1).a).players[1].loot;
  check(after === before + 1, `fix: +1 loot adds 1 (${before} -> ${after})`);
  // junk fields never reach the engine, and the fix is stamped as the guest's
  r = C(eng, s, Object.assign(L(1, 1), { by: 0, junk: 'x'.repeat(1000), uid: 'u1' }), 1);
  check(r.ok && r.a.by === 1 && !('junk' in r.a) && !('uid' in r.a), 'fix: only the fields a fix needs are kept');
  bad(null, 'null'); bad('act', 'a string'); bad([1], 'an array'); bad({ type: 'manual', op: 'nuke' }, 'unknown op');
  // cards
  const hostHand = s.players[0].hand[0], hostHero = s.players[0].party[0], myHero = s.players[1].party[0], myDeck = s.players[1].deck[0];
  bad({ type: 'manual', op: 'damage', uid: hostHand, delta: 1 }, "damage to a card in the host's hand");
  bad({ type: 'manual', op: 'move', uid: hostHand, zone: 'exhausted' }, "moving a card in the host's hand");
  if (myDeck) bad({ type: 'manual', op: 'move', uid: myDeck, zone: 'hand' }, 'moving a card out of your own deck (face down)');
  bad({ type: 'manual', op: 'damage', uid: 'u99999', delta: 1 }, 'a card that does not exist');
  bad({ type: 'manual', op: 'damage', uid: myHero, delta: '1' }, 'damage "1" (text)');
  r = ok({ type: 'manual', op: 'damage', uid: myHero, delta: 1 }, 'damage on your own Hero');
  check(!r.ask, 'fix: your own Hero goes straight through');
  r = ok({ type: 'manual', op: 'damage', uid: hostHero, delta: 1 }, "damage on the host's Hero");
  check(r.ask && /Hero|damage/.test(r.text), "fix: the host's Hero asks the host");
  bad({ type: 'manual', op: 'cond', uid: myHero, name: 'Banana' }, 'an unknown condition');
  ok({ type: 'manual', op: 'cond', uid: myHero, name: 'Slowed' }, 'Slowed on your own Hero');
  bad({ type: 'manual', op: 'move', uid: myHero, zone: 'void' }, 'an unknown zone');
  bad({ type: 'manual', op: 'move', uid: myHero, zone: 'party' }, 'moving to the zone it is already in');
  r = ok({ type: 'manual', op: 'move', uid: hostHero, zone: 'exhausted' }, "moving the host's Hero");
  check(r.ask, "fix: moving the host's Hero asks the host");
  const mon = Object.keys(s.objs).find(u => s.objs[u].kind === 'monster' && eng.zoneOf(s, u) !== null && G.online.viewFor(eng, s, 1).objs[u]);
  if (mon) {
    const own = s.objs[mon].owner === 1;
    r = ok({ type: 'manual', op: 'killMonster', uid: mon, player: 1 }, 'defeat a monster');
    check(r.ask === !own, 'fix: defeating a monster asks the host unless it is in your room and the Rewards are yours');
    r = ok({ type: 'manual', op: 'killMonster', uid: mon, player: 0 }, 'defeat a monster, Rewards to the host');
    check(r.ask, 'fix: Rewards to the host ask the host');
  }
  bad({ type: 'manual', op: 'killMonster', uid: myHero, player: 1 }, 'defeating a Hero as if it were a monster');
  // normal moves: only on your turn, only legal ones, and the host keeps its own copy
  const t = s;
  let k = 0;
  while (eng.actor(s) !== 1 && k++ < 500 && !s.winner) s = eng.apply(s, G.randomBot(eng, s, rnd));
  const legal = eng.legalActions(s)[0];
  const sent = Object.assign(JSON.parse(JSON.stringify(legal)), { extra: 'y' });
  r = C(eng, s, sent, 1);
  check(r.ok && r.a !== sent && !('extra' in r.a), 'move: the host applies its own copy of a legal move');
  check(!C(eng, s, legal, 0).ok, "move: a move for the other seat's turn is refused");
  check(!C(eng, s, { type: 'attack', uid: 'u1', target: 'u2' }, 1).ok || eng.legalActions(s).some(x => G.moveKey(x) === G.moveKey({ type: 'attack', uid: 'u1', target: 'u2' })), 'move: a made-up attack is refused');
  check(!C(eng, s, { type: 'endTurn', mode: { toString: null } }, 1).ok, 'move: a move that cannot be read is refused');
  void t;
  console.log('fixes: guest move and Manual fix checks run');
}
// ---------- 5. no log line or prompt names a card the reader can't see ----------
// Over bot games, every new log line (as each seat reads it) and the other player's open prompt
// are searched for the name of a face-down card the seat has never seen. A line that has to name
// one must be a private line (logPrivate, with a public version). The few lines below name cards
// the rules make public (a forced mulligan, a reveal, cards milled to the face-up Exhausted pile).
const PUBLIC_BY_RULE = [/mulligans and reveals/, /^Exhausts /, /^Reveals /, /^Revealed next Encounter/, /goes to .*'s hand\.$/, /: no .* in your hand or deck\./, /^End Phase: /, /joins .*'s Party Zone/, /^Watch House on Fire: add 1/, /defeated: both players may play/];
function leakHunt(games) {
  const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let lines = 0;
  for (let g = 0; g < games; g++) {
    const eng = g % 3 === 2 ? engineByChoice : engine;
    const rnd = lcg(800 + g);
    let s = eng.newGame({ seed: 9100 + g }), prev = 0;
    const known = [new Set(), new Set()];
    for (let step = 0; step < 4000 && !s.winner; step++) {
      for (const seat of [0, 1]) {
        const v = G.online.viewFor(eng, s, seat, { acts: eng.actor(s) === seat ? eng.legalActions(s) : [] });
        Object.keys(v.objs).forEach(u => { known[seat].add(eng.nameOf(v, u)); if (v.objs[u].base) known[seat].add(v.objs[u].base); });
        s.players.forEach(P => { if (P.encounter) known[seat].add(db.encounters[P.encounter.id].name); });
        const secret = new Set();
        Object.keys(s.objs).forEach(u => { if (!v.objs[u] && s.objs[u].kind === 'card') { const n = eng.nameOf(s, u); if (n.length > 2 && !known[seat].has(n)) secret.add(n); } });
        if (!secret.size) continue;
        const texts = v.log.slice(prev).map(l => l.text);
        if (v.pending && v.pending.player !== seat) texts.push(v.pending.prompt);
        const longest = [...known[seat]].filter(x => x && x.length > 2).sort((a, b) => b.length - a.length);
        texts.forEach(text => {
          if (!text || PUBLIC_BY_RULE.some(re => re.test(text))) return;
          lines++;
          let t2 = text; longest.forEach(x => { if (t2.includes(x)) t2 = t2.split(x).join('#'); });
          secret.forEach(n => { if (new RegExp('(^|[^A-Za-z-])' + esc(n) + '($|[^A-Za-z-])').test(t2)) check(false, `leak: seat ${seat} reads "${text}" (names ${n}, face down) in game ${g} step ${step}`); });
        });
      }
      prev = s.log.length;
      const a = G.randomBot(eng, s, rnd);
      if (!a) break;
      s = eng.apply(s, a);
    }
  }
  console.log(`leaks: ${lines} log lines and prompts over ${games} games searched for face-down card names`);
}
// ---------- 6. the network layer ----------
function netChecks() {
  // pieces: too many, out of range, or too many messages open at once are dropped, not stored
  const got = [];
  const f = G.net._framer(() => {}, o => got.push(o));
  f.feed('C1:0:999999:x'); f.feed('C2:5:3:x'); f.feed('C3:-1:3:x');
  for (let i = 0; i < 20; i++) f.feed(`C${100 + i}:0:2:{"t":`); // 20 half messages: only the newest few are kept
  f.feed('C119:1:2:"late"}');
  check(got.length === 1 && got[0].t === 'late', 'framer: the newest open message still completes');
  f.feed('C100:1:2:"old"}');
  check(got.length === 1, 'framer: an old open message was dropped, not kept forever');
  f.feed('M' + 'z'.repeat(40000));
  check(got.length === 1, 'framer: an oversized single piece is ignored');
  // a copy of the game with different code is turned away, with the reload message
  return new Promise(resolve => {
    const mem = G.net.memory();
    const T2 = { ping: 40, dead: 260, backoff: [20, 40, 60] };
    let rejected = null, acts = 0;
    const host = G.online.host({ code: 'VERS1', transport: mem, hostName: 'Host', timing: T2, rate: { n: 5, ms: 1000 } }, { onAction: () => { acts++; } });
    const fpReal = G.online.fingerprint;
    // the guest's copy reports a different build
    const tr = mem;
    const g1 = { send: null };
    tr.dial('VERS1', {
      onOpen: l => {
        l.onmessage = m => { if (m.t === 'reject') rejected = m.why; };
        l.send({ t: 'hello', v: G.online.PROTO, rules: G.RULES_VERSION, build: 'deadbeef', token: 'x', name: 'Old copy' });
      },
      onFail: () => {},
    });
    setTimeout(() => {
      check(rejected === 'version', `fingerprint: a guest with different game code is turned away (${rejected})`);
      check(/^[0-9a-f]{8}$/.test(fpReal()) && fpReal() === fpReal(), 'fingerprint: stable 8-hex hash');
      // a flood of moves: only the rate limit's worth reach the host's game
      const guest = G.online.guest({ code: 'VERS1', transport: mem, name: 'Flood', token: 'f', timing: T2 }, {
        onWelcome: () => { for (let i = 0; i < 50; i++) guest.act({ type: 'endTurn' }, 0); },
      });
      setTimeout(() => {
        check(acts === 5 && host.dropped() === 45, `rate: a flood of 50 moves is cut to 5 (${acts} reached the game, ${host.dropped()} dropped)`);
        const nm = G.online.cleanName('  Mi\u0000tch\n<b>  ', 'P2');
        check(nm === 'Mi tch <b>' && G.online.cleanName('', 'P2') === 'P2' && G.online.cleanName('x'.repeat(99), 'P2').length === 24, `names: guest names are cleaned (${nm})`);
        guest.close(); host.close(); g1.send = null;
        console.log('network: piece limits, version check, move flood and name checks run');
        setTimeout(resolve, 400);
      }, 150);
    }, 120);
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
  await chatChecks();
  fixChecks();
  leakHunt(Math.max(6, Math.ceil(N / 4)));
  await netChecks();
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
