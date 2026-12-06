// Greed online play: rooms, the host's game, and what each player is allowed to see. No DOM here.
// The host's browser runs the real game (the same engine as hot-seat). The guest never gets the
// full state: after every move the host sends the guest a redacted copy (viewFor) plus the moves
// the guest may make right now. The guest taps a move, the host checks it is legal and applies it.
// So the guest can't see the host's hand, Traps or either deck, or the dice seed, even in dev tools.
// (The host's own browser does hold everything, the same as a dealer. Fine between friends.)
(function (G) {
  const online = G.online = G.online || {};
  online.PROTO = 3; // 2: room chat. 3: code fingerprint in the hello, host checks guest fixes
  // Chat: the host keeps the room's messages (the last CHAT_KEEP), stamps each one with who sent
  // it and when, and sends it to both screens, so both see the same list in the same order. A
  // guest that comes back gets the whole list again. Plain text only, CHAT_MAX characters.
  online.CHAT_MAX = 200;
  online.CHAT_KEEP = 80;
  online.CHAT_RATE = { n: 6, ms: 8000 }; // more than n messages in ms from the guest are dropped
  online.cleanChat = t => String(t === null || t === undefined ? '' : t).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, online.CHAT_MAX);
  online.T = { ping: 2000, dead: 9000, backoff: [800, 1500, 2500, 4000] }; // ms; tests shorten these
  online.RATE = { n: 40, ms: 4000 }; // game messages (moves, sync, hints) from the guest past this are dropped
  online.cleanName = (t, dflt) => online.cleanChat(t).slice(0, 24) || dflt;

  // ---------- same game code on both screens ----------
  // The rules version alone isn't enough: most merges change the engine without a rules bump, and
  // for ~10 minutes after a merge a browser can still hold the old files. Both screens hash the
  // engine and every card/encounter handler (the source text of the functions, so the single-file
  // build and the src/ build of the same commit match) and the host turns a different copy away.
  // Card data needs no check: the host sends its card text with the start of every game.
  let fp = null;
  online.fingerprint = function () {
    if (fp) return fp;
    let h = 0x811c9dc5;
    const add = str => { for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } };
    const walk = (x, path) => {
      if (typeof x === 'function') { add(path + '=' + x.toString()); return; }
      if (x && typeof x === 'object') Object.keys(x).sort().forEach(k => walk(x[k], path + '.' + k));
    };
    add(String(G.RULES_VERSION));
    walk(G.createEngine, 'engine'); walk(G.moveKey, 'key'); walk(G.handlers, 'h');
    fp = (h >>> 0).toString(16).padStart(8, '0');
    return fp;
  };

  // ---------- what one seat may see ----------
  // Hidden from `seat`: the other player's hand and face-down Traps, both Main decks (a deck is
  // just a count), both Encounter decks, the other player's deck list, the seed and dice state,
  // and the other player's open choice. During the starting-Hero pick the other player's Party is
  // hidden too (it is face down until setup ends) and your own deck is open (you pick from it).
  // A forced mulligan shows that hand to both players, as the rules say.
  online.viewFor = function (engine, s, seat, extra) {
    extra = extra || {};
    const other = 1 - seat;
    const picking = s.phase === 'setup' && !(s.setup && s.setup.mull);
    const hidden = new Set();
    s.players.forEach((P, p) => {
      P.deck.forEach(u => hidden.add(u));
      if (p !== seat) { P.hand.forEach(u => hidden.add(u)); P.traps.forEach(u => hidden.add(u)); if (picking) P.party.forEach(u => hidden.add(u)); }
    });
    if (picking) s.players[seat].deck.forEach(u => hidden.delete(u));
    const pd = s.pending;
    if (pd && pd.handler === 'mulligan' && pd.ctx && pd.ctx.forced) s.players[pd.player].hand.forEach(u => hidden.delete(u));
    // cards your own moves name (a search of your own deck, say) are yours to see
    const refs = [];
    (extra.acts || []).forEach(a => ['id', 'uid', 'source', 'target'].forEach(k => { if (typeof a[k] === 'string') refs.push(a[k]); }));
    if (pd && pd.player === seat) (pd.options || []).forEach(o => { if (o && typeof o.id === 'string') refs.push(o.id); });
    refs.forEach(u => { const o = s.objs[u]; if (o && o.owner === seat) hidden.delete(u); });

    const v = JSON.parse(JSON.stringify(s));
    hidden.forEach(u => { delete v.objs[u]; });
    const mask = arr => arr.map(u => (hidden.has(u) ? null : u));
    v.players.forEach((P, p) => {
      P.deck = P.deck.map(u => (picking && p === seat ? u : null)); // order never leaks, even of cards you know
      P.encDeck = P.encDeck.map(() => null);
      if (p !== seat) { P.hand = mask(P.hand); P.traps = mask(P.traps); if (picking) P.party = mask(P.party); delete P.deckList; }
    });
    delete v.rng; v.seed = null;
    v.log = v.log.map(l => (/Seed \d+/.test(l.text) ? Object.assign({}, l, { text: l.text.replace(/\s*Seed \d+\.?/, '') }) : l));
    // a line only the other player may read (a look at their deck) arrives as its public version
    v.log = v.log.map(l => (l.only !== undefined && l.only !== null && l.only !== seat ? { turn: l.turn, p: l.p, text: l.pub || '', only: l.only, pub: l.pub || '' } : l));
    if (pd && pd.player !== seat) v.pending = { player: pd.player, prompt: online.safePrompt(engine, s, v, hidden, pd), handler: pd.handler, options: [], ctx: { forced: !!(pd.ctx && pd.ctx.forced) } };
    // no field anywhere (a card's last hit, a log event...) may still point at a face-down card
    scrub(v, hidden);
    v.view = seat;
    return v;
  };
  function scrub(x, hidden) {
    if (Array.isArray(x)) { for (let i = 0; i < x.length; i++) { if (typeof x[i] === 'string') { if (hidden.has(x[i])) x[i] = null; } else if (x[i] && typeof x[i] === 'object') scrub(x[i], hidden); } return; }
    for (const k in x) {
      const y = x[k];
      if (typeof y === 'string') { if (hidden.has(y) && k !== 'text' && k !== 'pub') x[k] = null; } else if (y && typeof y === 'object') scrub(y, hidden);
    }
  }
  // The other player's open choice shows its prompt ("Lillith Reward: remove all damage from one
  // of your Heroes."), unless the prompt names a card this seat can't see ("Floating Eye Reward:
  // you drew Ring Armor. Stash it?"). Then only the part before the colon is shown, if that is safe.
  online.safePrompt = function (engine, s, v, hidden, pd) {
    const text = String(pd.prompt || '');
    const seen = new Set();
    Object.keys(v.objs).forEach(u => { try { seen.add(engine.nameOf(v, u)); } catch (e) { /* not a card */ } });
    const secret = [];
    hidden.forEach(u => { const o = s.objs[u]; if (o && o.kind === 'card') { const n = engine.nameOf(s, u); if (n && n.length > 1 && !seen.has(n)) secret.push(n); } });
    const names = t => secret.some(n => new RegExp('(^|[^A-Za-z])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^A-Za-z])').test(t));
    if (!names(text)) return text;
    const head = text.split(':')[0];
    return head !== text && !names(head) ? head + ': choosing.' : 'Making a choice.';
  };

  // ---------- the guest's moves, checked on the host ----------
  // A guest's message is never trusted: it could come from a changed copy of the page. A normal
  // move must be one of the host's own legal moves right now (the host applies its own copy of
  // the move, not the guest's). A Manual fix is rebuilt from scratch with only the fields it needs:
  // whole numbers, a card the guest can see, a zone and condition from the list. A fix to the
  // guest's own cards, loot or dungeon goes through (the host is told). A fix that touches the
  // host's side waits for the host to allow it.
  // Returns { ok: false, why } or { ok: true, a, ask, text } (ask: the host must allow it first).
  online.FIX_CONDS = ['Slowed', 'Disarmed', 'Feared', 'Charmed', 'Poisoned']; // same list as the Manual fixes panel
  online.FIX_ZONES = ['hand', 'stash', 'exhausted', 'party', 'deck'];
  online.FIX_MAX = 10; // the panel sends 1 at a time; anything bigger than this is not a fix
  online.checkGuestAction = function (engine, s, a, seat) {
    const no = why => ({ ok: false, why });
    if (!a || typeof a !== 'object' || Array.isArray(a) || typeof a.type !== 'string') return no('That move could not be read.');
    if (!s || s.winner) return no('The game is over.');
    if (a.type !== 'manual') {
      if (engine.actor(s) !== seat) return no('It is not your move.');
      let key;
      try { key = G.moveKey(a); } catch (e) { return no('That move could not be read.'); }
      const legal = engine.legalActions(s).find(x => G.moveKey(x) === key);
      return legal ? { ok: true, a: legal, ask: false } : no('That move is not allowed right now.');
    }
    const whole = x => typeof x === 'number' && Number.isInteger(x) && x !== 0 && Math.abs(x) <= online.FIX_MAX;
    const seatOk = x => x === 0 || x === 1;
    const sign = d => (d > 0 ? '+' : '−') + Math.abs(d);
    const pn = p => s.players[p].name;
    const op = a.op, out = { type: 'manual', op, by: seat };
    if (op === 'loot' || op === 'draw') {
      if (!seatOk(a.player)) return no('That fix names a player who isn’t in the game.');
      out.player = a.player;
      if (op === 'loot') {
        if (!whole(a.delta)) return no(`Loot fixes are whole numbers from 1 to ${online.FIX_MAX}.`);
        out.delta = a.delta;
      }
      return { ok: true, a: out, ask: a.player !== seat, text: op === 'loot' ? `${sign(a.delta)} loot for ${pn(a.player)}` : `${pn(a.player)} draws a card` };
    }
    if (!['damage', 'armor', 'cond', 'move', 'killMonster'].includes(op)) return no('That fix isn’t one the game knows.');
    if (typeof a.uid !== 'string' || !s.objs[a.uid]) return no('That card isn’t in the game.');
    if (!online.viewFor(engine, s, seat).objs[a.uid]) return no('You can only fix cards you can see.');
    const o = s.objs[a.uid], name = engine.nameOf(s, a.uid);
    const side = o.owner === seat ? 'yours' : pn(o.owner) + '’s';
    out.uid = a.uid;
    if (op === 'damage' || op === 'armor') {
      if (!o.conds) return no('Only creatures take damage.');
      if (!whole(a.delta)) return no(`Fixes are whole numbers from 1 to ${online.FIX_MAX}.`);
      out.delta = a.delta;
      const what = op === 'armor' ? `Armor ${sign(a.delta)}` : a.delta > 0 ? `${a.delta} damage` : `heal ${-a.delta}`;
      return { ok: true, a: out, ask: o.owner !== seat, text: `${what} on ${name} (${side})` };
    }
    if (op === 'cond') {
      if (!o.conds) return no('Only creatures have conditions.');
      if (!online.FIX_CONDS.includes(a.name)) return no('That condition isn’t one the game knows.');
      out.name = a.name;
      const has = o.conds.some(c => c.name === a.name);
      return { ok: true, a: out, ask: o.owner !== seat, text: `${has ? 'remove' : 'add'} ${a.name} ${has ? 'from' : 'on'} ${name} (${side})` };
    }
    if (op === 'move') {
      if (o.kind !== 'card') return no('Only cards can be moved.');
      if (!online.FIX_ZONES.includes(a.zone)) return no('That zone isn’t one the game knows.');
      if (engine.zoneOf(s, a.uid) === a.zone) return no(`${name} is already there.`);
      out.zone = a.zone;
      return { ok: true, a: out, ask: o.owner !== seat, text: `move ${name} (${side}) to ${a.zone}` };
    }
    // killMonster: the monster's Rewards go to a.player
    if (o.kind !== 'monster') return no('Only monsters can be defeated that way.');
    if (!seatOk(a.player)) return no('That fix names a player who isn’t in the game.');
    out.player = a.player;
    return { ok: true, a: out, ask: o.owner !== seat || a.player !== seat, text: `defeat ${name} (${pn(o.owner)}’s room), Rewards to ${pn(a.player)}` };
  };

  // ---------- host ----------
  // hooks: onReady(), onStatus(kind, detail), onError(msg), onGuest(info), onGuestGone(why),
  //        onAction(action, n), onHints(on), onChat(msg)
  // opts.chat: messages from before a reload of the host's tab, to carry on with
  online.host = function (opts, hooks) {
    const T = Object.assign({}, online.T, opts.timing || {});
    const RATE = opts.rate || online.RATE;
    const tr = opts.transport || G.net.transport();
    const cache = { lobby: null, start: null, state: null, hint: null };
    let guest = opts.guest ? { token: opts.guest.token, name: opts.guest.name, link: null, alive: false } : null;
    let closed = false;
    const H = (k, ...a) => hooks[k] && hooks[k](...a);
    const chat = (opts.chat || []).slice(-online.CHAT_KEEP);
    let chatN = chat.reduce((n, m) => Math.max(n, m.id || 0), 0), recent = [], gameMsgs = [], dropped = 0;
    function addChat(from, name, text) {
      const m = { t: 'chat', id: ++chatN, from, name, text, at: Date.now() };
      chat.push(m); if (chat.length > online.CHAT_KEEP) chat.shift();
      return m;
    }
    const room = tr.listen(opts.code, {
      onReady: () => H('onReady'), onStatus: (k, d) => H('onStatus', k, d), onError: m => H('onError', m),
      onLink: link => {
        if (closed) { link.close(); return; }
        let bound = false, seen = Date.now();
        link.onmessage = m => {
          seen = Date.now();
          if (!m || typeof m !== 'object') return;
          if (m.t === 'ping') { link.send({ t: 'pong' }); return; }
          if (m.t === 'hello') {
            if (m.v !== online.PROTO || m.rules !== G.RULES_VERSION || m.build !== online.fingerprint()) { link.send({ t: 'reject', why: 'version' }); setTimeout(() => link.close(), 200); return; }
            if (guest && guest.alive && guest.link && guest.link.open && guest.token !== m.token) { link.send({ t: 'reject', why: 'full' }); setTimeout(() => link.close(), 200); return; }
            const rejoin = !!(guest && guest.token === m.token);
            if (guest && guest.link && guest.link !== link) { const old = guest.link; guest.link = null; old.onclose = null; old.close(); }
            guest = { token: String(m.token || '').slice(0, 64), name: online.cleanName(m.name, 'Player 2'), link, alive: true, hints: !!m.hints };
            bound = true;
            link.send({ t: 'welcome', seat: 1, hostName: opts.hostName, code: opts.code });
            if (cache.start) { link.send(cache.start); if (cache.state) link.send(cache.state); if (cache.hint) link.send(cache.hint); }
            else if (cache.lobby) link.send(cache.lobby);
            link.send({ t: 'chatlog', list: chat });
            H('onGuest', { name: guest.name, token: guest.token, rejoin, hints: guest.hints });
            return;
          }
          if (!bound) return;
          if (m.t === 'act' || m.t === 'sync' || m.t === 'hints') { // a flood of these would keep the host busy redrawing views
            const now = Date.now();
            gameMsgs = gameMsgs.filter(t => now - t < RATE.ms);
            if (gameMsgs.length >= RATE.n) { dropped++; return; }
            gameMsgs.push(now);
          }
          if (m.t === 'act') H('onAction', m.a, m.n);
          else if (m.t === 'hints') { guest.hints = !!m.on; H('onHints', guest.hints); }
          else if (m.t === 'chat') {
            const text = online.cleanChat(m.text), now = Date.now();
            recent = recent.filter(t => now - t < online.CHAT_RATE.ms);
            if (!text) return;
            if (recent.length >= online.CHAT_RATE.n) { link.send({ t: 'flash', msg: 'Slow down a little: chat waits a few seconds.', chat: true }); return; }
            recent.push(now);
            const c = addChat(1, guest.name, text);
            link.send(c); H('onChat', c);
          }
          else if (m.t === 'sync') { if (cache.start) { link.send(cache.start); if (cache.state) link.send(cache.state); } else if (cache.lobby) link.send(cache.lobby); }
          else if (m.t === 'bye') { guest.alive = false; guest.link = null; link.onclose = null; link.close(); H('onGuestGone', 'left'); }
        };
        link.onclose = () => { clearInterval(beat); if (bound && guest && guest.link === link) { guest.alive = false; guest.link = null; H('onGuestGone', 'lost'); } };
        const beat = setInterval(() => {
          if (!link.open) { clearInterval(beat); return; }
          if (Date.now() - seen > T.dead) { clearInterval(beat); link.kill(); return; }
          link.send({ t: 'ping' });
        }, T.ping);
      },
    });
    const live = () => guest && guest.alive && guest.link && guest.link.open;
    return {
      push(msg) {
        if (msg.t === 'lobby') { cache.lobby = msg; cache.start = null; cache.state = null; cache.hint = null; }
        if (msg.t === 'start') { cache.start = msg; cache.state = null; cache.hint = null; }
        if (msg.t === 'state') { cache.state = msg; cache.hint = null; }
        if (msg.t === 'hint') cache.hint = msg;
        if (live()) guest.link.send(msg);
      },
      say(msg) { if (live()) guest.link.send(msg); }, // not kept for a rejoin
      chat(text) { // the host's own message; returns it (or null if empty)
        const t = online.cleanChat(text);
        if (!t) return null;
        const c = addChat(0, opts.hostName || 'Host', t);
        if (live()) guest.link.send(c);
        return c;
      },
      chatLog: () => chat.slice(),
      dropped: () => dropped, // guest game messages dropped for coming too fast (tests)
      guest: () => (guest ? { name: guest.name, token: guest.token, online: !!live(), hints: !!guest.hints } : null),
      close() {
        closed = true;
        if (live()) { guest.link.send({ t: 'bye', why: 'closed' }); const l = guest.link; l.onclose = null; setTimeout(() => l.close(), 300); }
        setTimeout(() => room.close(), 350);
      },
    };
  };

  // ---------- guest ----------
  // hooks: onStatus(kind)  'connecting' | 'connected' | 'lost' | 'no-room' | 'server'
  //        onWelcome(m), onReject(why), onLobby(m), onStart(m), onState(m), onHint(m), onFlash(m), onBye(m),
  //        onChat(m), onChatLog(list)
  online.guest = function (opts, hooks) {
    const T = Object.assign({}, online.T, opts.timing || {});
    const tr = opts.transport || G.net.transport();
    let link = null, dialing = null, stopped = false, tries = 0, retry = null, beat = null, seen = 0, hints = !!opts.hints;
    const H = (k, ...a) => hooks[k] && hooks[k](...a);
    function dial() {
      if (stopped) return;
      if (!tries) H('onStatus', 'connecting', 0);
      dialing = tr.dial(opts.code, {
        onOpen: l => {
          if (stopped) { l.close(); return; }
          link = l; seen = Date.now();
          l.onmessage = m => {
            seen = Date.now();
            if (!m || typeof m !== 'object') return;
            if (m.t === 'ping') { l.send({ t: 'pong' }); return; }
            if (m.t === 'pong') return;
            if (m.t === 'welcome') { tries = 0; H('onStatus', 'connected'); H('onWelcome', m); return; }
            if (m.t === 'reject') { stopped = true; H('onReject', m.why); l.onclose = null; l.close(); return; }
            if (m.t === 'bye') { stopped = true; l.onclose = null; l.close(); H('onBye', m); return; }
            if (m.t === 'chatlog') { H('onChatLog', Array.isArray(m.list) ? m.list : []); return; }
            const k = { lobby: 'onLobby', start: 'onStart', state: 'onState', hint: 'onHint', flash: 'onFlash', chat: 'onChat' }[m.t];
            if (k) H(k, m);
          };
          l.onclose = () => { clearInterval(beat); if (link === l) link = null; H('onStatus', 'lost', tries + 1); again(); };
          l.send({ t: 'hello', v: online.PROTO, rules: G.RULES_VERSION, build: online.fingerprint(), token: opts.token, name: opts.name, hints });
          clearInterval(beat);
          beat = setInterval(() => {
            if (!l.open) { clearInterval(beat); return; }
            if (Date.now() - seen > T.dead) { clearInterval(beat); l.onclose = null; l.close(); if (link === l) link = null; H('onStatus', 'lost', tries + 1); again(); return; }
            l.send({ t: 'ping' });
          }, T.ping);
        },
        onFail: why => { if (stopped) return; H('onStatus', why === 'no-room' || why === 'server' ? why : 'lost', tries + 1); again(); },
      });
    }
    function again() {
      if (stopped) return;
      tries++;
      clearTimeout(retry);
      retry = setTimeout(dial, T.backoff[Math.min(tries - 1, T.backoff.length - 1)]);
    }
    dial();
    const send = m => !!(link && link.open && link.send(m));
    return {
      send,
      act: (a, n) => send({ t: 'act', a, n }),
      chat(text) { const t = online.cleanChat(text); return !!t && send({ t: 'chat', text: t }); }, // false: not connected right now
      setHints(on) { hints = !!on; send({ t: 'hints', on: hints }); },
      sync: () => send({ t: 'sync' }),
      connected: () => !!(link && link.open),
      close() {
        stopped = true; clearTimeout(retry); clearInterval(beat);
        if (dialing) dialing.close();
        if (link && link.open) { link.send({ t: 'bye' }); const l = link; l.onclose = null; setTimeout(() => l.close(), 300); }
        link = null;
      },
    };
  };
})(globalThis.Greed = globalThis.Greed || {});
