// Greed online transport: how two browsers find each other and pass messages. No game rules here.
// Two kinds with the same shape, picked by G.net.kind():
//  - peerjs (default): a direct WebRTC link between the two browsers. The free PeerJS cloud
//    server only introduces them (no account, no key). PeerJS's own defaults add Google's STUN
//    server and PeerJS's free TURN relay for strict networks (some work and school Wi-Fi).
//  - local (?net=local): BroadcastChannel between two tabs of the same browser. For the tests,
//    and for trying a room alone on one computer.
// listen(code, h) hosts a room; dial(code, h) joins one. Both hand back links:
//   link.send(obj), link.close(), link.onmessage = obj => {}, link.onclose = () => {}
// Messages are JSON strings, cut into 15 KB pieces so big game states pass on every browser.
(function (G) {
  const PREFIX = 'greed-tcg-';
  const CHUNK = 15000;
  const params = () => { try { return new URLSearchParams(location.search); } catch (e) { return new URLSearchParams(''); } };
  const net = G.net = G.net || {};
  net.kind = () => (params().get('net') === 'local' ? 'local' : 'peerjs');
  // Room codes: 5 letters/digits, no look-alikes (no 0/O, 1/I/L).
  const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  net.makeCode = (rnd) => { rnd = rnd || Math.random; let c = ''; for (let i = 0; i < 5; i++) c += ALPHA[Math.floor(rnd() * ALPHA.length)]; return c; };
  net.cleanCode = t => String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  net.randomId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  // Splits and joins messages. sendRaw(string) does the actual send.
  // A message from the other browser is never trusted, so pieces are capped: at most MAX_PARTS
  // pieces a message (a full game view is well under 1 MB) and MAX_OPEN unfinished messages at
  // once (the oldest is dropped). Otherwise a changed copy of the page could fill the host's memory.
  const MAX_PARTS = 400, MAX_OPEN = 4; // 400 x 15,000 characters = 6 MB
  function framer(sendRaw, deliver) {
    let nextId = 1;
    const parts = new Map();
    return {
      send(obj) {
        const s = JSON.stringify(obj);
        if (s.length <= CHUNK) { sendRaw('M' + s); return; }
        const id = nextId++, n = Math.ceil(s.length / CHUNK);
        for (let i = 0; i < n; i++) sendRaw(`C${id}:${i}:${n}:` + s.slice(i * CHUNK, (i + 1) * CHUNK));
      },
      feed(raw) {
        if (typeof raw !== 'string' || !raw.length || raw.length > CHUNK + 64) return;
        let text = null;
        if (raw[0] === 'M') text = raw.slice(1);
        else if (raw[0] === 'C') {
          const m = /^C(\d+):(\d+):(\d+):/.exec(raw);
          if (!m) return;
          const id = m[1], i = +m[2], n = +m[3];
          if (!(n >= 1 && n <= MAX_PARTS && i < n)) return;
          let p = parts.get(id);
          if (!p) {
            if (parts.size >= MAX_OPEN) parts.delete(parts.keys().next().value);
            p = { n, got: 0, list: new Array(n) }; parts.set(id, p);
          }
          if (p.n !== n) return;
          if (p.list[i] === undefined) p.got++;
          p.list[i] = raw.slice(m[0].length);
          if (p.got < n) return;
          text = p.list.join(''); parts.delete(id);
        } else return;
        let obj;
        try { obj = JSON.parse(text); } catch (e) { return; }
        deliver(obj);
      },
    };
  }
  function makeLink(sendRaw, closeRaw) {
    const link = { onmessage: null, onclose: null, open: true };
    const f = framer(sendRaw, obj => { if (link.open && link.onmessage) link.onmessage(obj); });
    link.send = obj => { if (!link.open) return false; try { f.send(obj); return true; } catch (e) { link.drop(); return false; } };
    link.feed = raw => f.feed(raw);
    link.drop = () => { if (!link.open) return; link.open = false; if (link.onclose) link.onclose(); };
    link.close = () => { if (!link.open) return; link.open = false; try { closeRaw(); } catch (e) { /* already gone */ } };
    link.kill = () => { const was = link.open; link.open = false; try { closeRaw(); } catch (e) { /* already gone */ } if (was && link.onclose) link.onclose(); }; // close and tell our side
    return link;
  }

  // ---------- PeerJS (WebRTC) ----------
  function peerOpts() {
    const o = { debug: 1 };
    const q = params().get('peer'); // ?peer=localhost:9000 points at your own PeerJS server (tests)
    if (q) { const [host, port] = q.split(':'); Object.assign(o, { host, port: +port || 9000, path: '/', secure: false }); }
    return o;
  }
  function needPeer() { if (typeof G.Peer === 'function') return G.Peer; if (typeof globalThis.Peer === 'function') return globalThis.Peer; throw new Error('Online play could not load (PeerJS missing).'); }
  function wrapConn(conn) {
    const link = makeLink(raw => conn.send(raw), () => conn.close());
    conn.on('data', d => link.feed(d));
    conn.on('close', () => link.drop());
    conn.on('error', () => link.drop());
    const pc = conn.peerConnection;
    if (pc) pc.addEventListener('iceconnectionstatechange', () => { if (['failed', 'closed'].includes(pc.iceConnectionState)) link.drop(); });
    return link;
  }
  const peerjs = {
    // h: { onReady(), onLink(link), onStatus(kind, detail), onError(msg) }
    listen(code, h) {
      const Peer = needPeer();
      let peer = null, stopped = false, busyTries = 0, timer = null;
      const later = (fn, ms) => { clearTimeout(timer); timer = setTimeout(() => { if (!stopped) fn(); }, ms); };
      function start() {
        peer = new Peer(PREFIX + code, peerOpts());
        peer.on('open', () => { busyTries = 0; h.onReady && h.onReady(); });
        peer.on('connection', conn => {
          conn.on('open', () => h.onLink(wrapConn(conn)));
        });
        peer.on('disconnected', () => { // lost the PeerJS server (links already made keep working)
          if (stopped || peer.destroyed) return;
          h.onStatus && h.onStatus('server-lost');
          later(() => { try { peer.reconnect(); } catch (e) { restart(); } }, 1500);
        });
        peer.on('error', err => {
          if (stopped) return;
          const t = err && err.type;
          if (t === 'unavailable-id') { // the room's old tab still holds the code; the server frees it within a minute
            h.onStatus && h.onStatus('code-busy', busyTries);
            if (busyTries++ < 40) { peer.destroy(); later(start, 3000); } else h.onError && h.onError('That room code is still in use. Leave the room and make a new one.');
          } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(t)) {
            h.onStatus && h.onStatus('server-lost');
            later(restart, 3000);
          } else if (t === 'browser-incompatible') {
            h.onError && h.onError('This browser does not support online play (WebRTC). Try Chrome, Safari or Firefox.');
          } else if (t !== 'peer-unavailable') {
            h.onStatus && h.onStatus('error', t);
          }
        });
      }
      function restart() { try { peer.destroy(); } catch (e) { /* gone */ } start(); }
      start();
      return { close() { stopped = true; clearTimeout(timer); try { peer.destroy(); } catch (e) { /* gone */ } } };
    },
    // h: { onOpen(link), onFail(why) }  why: 'no-room' | 'timeout' | 'server' | message
    dial(code, h) {
      const Peer = needPeer();
      let done = false, peer = null;
      const fail = why => { if (done) return; done = true; clearTimeout(t); try { peer.destroy(); } catch (e) { /* gone */ } h.onFail && h.onFail(why); };
      const t = setTimeout(() => fail('timeout'), 15000);
      try { peer = new Peer(peerOpts()); } catch (e) { fail(e.message); return { close() {} }; }
      peer.on('open', () => {
        const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'raw' });
        conn.on('open', () => {
          if (done) return;
          done = true; clearTimeout(t);
          const link = wrapConn(conn);
          const close0 = link.close;
          link.close = () => { close0(); setTimeout(() => { try { peer.destroy(); } catch (e) { /* gone */ } }, 300); };
          const drop0 = link.drop;
          link.drop = () => { drop0(); try { peer.destroy(); } catch (e) { /* gone */ } };
          h.onOpen(link);
        });
      });
      peer.on('error', err => fail(err && err.type === 'peer-unavailable' ? 'no-room' : ['network', 'server-error', 'socket-error', 'socket-closed'].includes(err && err.type) ? 'server' : (err && err.type) || 'error'));
      return { close() { fail('closed'); } };
    },
  };

  // ---------- BroadcastChannel (same browser, for tests) ----------
  const local = {
    listen(code, h) {
      const bc = new BroadcastChannel('greed-net-' + code), me = 'host', links = {};
      bc.onmessage = ev => {
        const m = ev.data || {};
        if (m.to !== me && m.k !== 'hello') return;
        if (m.k === 'hello') {
          const id = m.from;
          if (links[id]) links[id].drop();
          const link = links[id] = makeLink(raw => bc.postMessage({ k: 'm', from: me, to: id, raw }), () => bc.postMessage({ k: 'bye', from: me, to: id }));
          bc.postMessage({ k: 'welcome', from: me, to: id });
          h.onLink(link);
        } else if (m.k === 'm' && links[m.from]) links[m.from].feed(m.raw);
        else if (m.k === 'bye' && links[m.from]) { links[m.from].drop(); delete links[m.from]; }
      };
      setTimeout(() => h.onReady && h.onReady(), 0);
      return { close() { Object.values(links).forEach(l => l.close()); bc.close(); } };
    },
    dial(code, h) {
      const bc = new BroadcastChannel('greed-net-' + code), me = net.randomId();
      let link = null, done = false;
      const t = setTimeout(() => { if (!done) { done = true; bc.close(); h.onFail && h.onFail('no-room'); } }, 1500);
      bc.onmessage = ev => {
        const m = ev.data || {};
        if (m.to !== me) return;
        if (m.k === 'welcome' && !done) {
          done = true; clearTimeout(t);
          link = makeLink(raw => bc.postMessage({ k: 'm', from: me, to: 'host', raw }), () => { bc.postMessage({ k: 'bye', from: me, to: 'host' }); bc.close(); });
          h.onOpen(link);
        } else if (m.k === 'm' && link) link.feed(m.raw);
        else if (m.k === 'bye' && link) { link.drop(); bc.close(); }
      };
      bc.postMessage({ k: 'hello', from: me });
      return { close() { if (!done) { done = true; clearTimeout(t); bc.close(); } } };
    },
  };

  // ---------- in-memory (node tests) ----------
  // net.memory() makes a little switchboard: memory.listen / memory.dial work like the others,
  // and memory.cut() drops every open link (a lost connection).
  net.memory = function () {
    const rooms = {}, open = new Set();
    const pair = () => {
      let a, b;
      a = makeLink(raw => setTimeout(() => b.open && b.feed(raw), 0), () => setTimeout(() => b.drop(), 0));
      b = makeLink(raw => setTimeout(() => a.open && a.feed(raw), 0), () => setTimeout(() => a.drop(), 0));
      open.add(a); open.add(b);
      return [a, b];
    };
    return {
      listen(code, h) { rooms[code] = h; setTimeout(() => h.onReady && h.onReady(), 0); return { close() { delete rooms[code]; } }; },
      dial(code, h) {
        setTimeout(() => {
          const room = rooms[code];
          if (!room) { h.onFail && h.onFail('no-room'); return; }
          const [hostSide, guestSide] = pair();
          room.onLink(hostSide); h.onOpen(guestSide);
        }, 0);
        return { close() {} };
      },
      cut() { open.forEach(l => l.drop()); open.clear(); },
    };
  };

  net.transport = () => (net.kind() === 'local' ? local : peerjs);
  net._peerjs = peerjs; net._local = local; net._framer = framer;
})(globalThis.Greed = globalThis.Greed || {});
