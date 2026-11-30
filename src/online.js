// Greed online play: rooms, the host's game, and what each player is allowed to see. No DOM here.
// The host's browser runs the real game (the same engine as hot-seat). The guest never gets the
// full state: after every move the host sends the guest a redacted copy (viewFor) plus the moves
// the guest may make right now. The guest taps a move, the host checks it is legal and applies it.
// So the guest can't see the host's hand, Traps or either deck, or the dice seed, even in dev tools.
// (The host's own browser does hold everything, the same as a dealer. Fine between friends.)
(function (G) {
  const online = G.online = G.online || {};
  online.PROTO = 2; // 2: room chat
  // Chat: the host keeps the room's messages (the last CHAT_KEEP), stamps each one with who sent
  // it and when, and sends it to both screens, so both see the same list in the same order. A
  // guest that comes back gets the whole list again. Plain text only, CHAT_MAX characters.
  online.CHAT_MAX = 200;
  online.CHAT_KEEP = 80;
  online.CHAT_RATE = { n: 6, ms: 8000 }; // more than n messages in ms from the guest are dropped
  online.cleanChat = t => String(t === null || t === undefined ? '' : t).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, online.CHAT_MAX);
  online.T = { ping: 2000, dead: 9000, backoff: [800, 1500, 2500, 4000] }; // ms; tests shorten these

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
    if (pd && pd.player !== seat) v.pending = { player: pd.player, prompt: pd.prompt, handler: pd.handler, options: [], ctx: { forced: !!(pd.ctx && pd.ctx.forced) } };
    v.view = seat;
    return v;
  };

  // ---------- host ----------
  // hooks: onReady(), onStatus(kind, detail), onError(msg), onGuest(info), onGuestGone(why),
  //        onAction(action, n), onHints(on), onChat(msg)
  // opts.chat: messages from before a reload of the host's tab, to carry on with
  online.host = function (opts, hooks) {
    const T = Object.assign({}, online.T, opts.timing || {});
    const tr = opts.transport || G.net.transport();
    const cache = { lobby: null, start: null, state: null, hint: null };
    let guest = opts.guest ? { token: opts.guest.token, name: opts.guest.name, link: null, alive: false } : null;
    let closed = false;
    const H = (k, ...a) => hooks[k] && hooks[k](...a);
    const chat = (opts.chat || []).slice(-online.CHAT_KEEP);
    let chatN = chat.reduce((n, m) => Math.max(n, m.id || 0), 0), recent = [];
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
            if (m.v !== online.PROTO || m.rules !== G.RULES_VERSION) { link.send({ t: 'reject', why: 'version' }); setTimeout(() => link.close(), 200); return; }
            if (guest && guest.alive && guest.link && guest.link.open && guest.token !== m.token) { link.send({ t: 'reject', why: 'full' }); setTimeout(() => link.close(), 200); return; }
            const rejoin = !!(guest && guest.token === m.token);
            if (guest && guest.link && guest.link !== link) { const old = guest.link; guest.link = null; old.onclose = null; old.close(); }
            guest = { token: String(m.token || ''), name: String(m.name || 'Player 2').slice(0, 24), link, alive: true, hints: !!m.hints };
            bound = true;
            link.send({ t: 'welcome', seat: 1, hostName: opts.hostName, code: opts.code });
            if (cache.start) { link.send(cache.start); if (cache.state) link.send(cache.state); if (cache.hint) link.send(cache.hint); }
            else if (cache.lobby) link.send(cache.lobby);
            link.send({ t: 'chatlog', list: chat });
            H('onGuest', { name: guest.name, token: guest.token, rejoin, hints: guest.hints });
            return;
          }
          if (!bound) return;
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
          l.send({ t: 'hello', v: online.PROTO, rules: G.RULES_VERSION, token: opts.token, name: opts.name, hints });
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
