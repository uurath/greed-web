// Greed room chat: the panel, the unread badge and the pop-up for a new message. Online only.
// The messages themselves travel through src/online.js (the host keeps the list and stamps each
// message, so both players see the same order). ui.js connects it to a room with attach() and
// draws the Chat button in the top bar with buttonHTML(). The panel lives outside #app, so a
// new game state redrawing the board never wipes a half-typed message.
(function (G) {
  const esc = t => String(t === null || t === undefined ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem('greed.' + k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('greed.' + k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } },
  };
  const ICON = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/></svg>';
  const X = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.6 4.2L12 10.6l6.4-6.4 1.4 1.4-6.4 6.4 6.4 6.4-1.4 1.4-6.4-6.4-6.4 6.4-1.4-1.4 6.4-6.4-6.4-6.4z"/></svg>';
  // one tap messages, the usual set for a card game
  const QUICK = ['Good luck!', 'Nice play!', 'Thinking...', 'Oops', 'Well played', 'Good game'];

  const C = G.chatUI = { msgs: [], open: false, unread: 0, api: null, el: null, toastTimer: null, quiet: store.get('chatquiet') === true };
  const fmtTime = at => { try { return new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };

  // api: { seat, send(text) -> true | false (not connected) }
  C.attach = function (api) {
    C.api = api; C.msgs = []; C.unread = 0; C.open = false;
    if (C.el) C.el.remove();
    const el = C.el = document.createElement('section');
    el.className = 'chat'; el.hidden = true;
    el.setAttribute('aria-label', 'Room chat');
    el.innerHTML = `<header class="chat-head"><h2>Room chat</h2>
        <label class="chat-quiet" title="No pop-ups for new messages"><input type="checkbox" ${C.quiet ? 'checked' : ''}> Quiet</label>
        <button class="btn small icon" data-chat="close" aria-label="Close chat">${X}</button></header>
      <div class="chat-log" role="log" aria-live="polite" aria-relevant="additions"></div>
      <div class="chat-quick" role="group" aria-label="Quick messages">${QUICK.map(q => `<button class="chip" data-chat="quick" data-t="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <form class="chat-form" autocomplete="off"><label class="sr" for="chat-in">Message</label>
        <input id="chat-in" type="text" maxlength="${(G.online && G.online.CHAT_MAX) || 200}" placeholder="Say something..." enterkeyhint="send" autocomplete="off">
        <button class="btn gold" type="submit">Send</button></form>`;
    document.body.appendChild(el);
    el.addEventListener('click', ev => {
      const t = ev.target.closest('[data-chat]');
      if (!t) return;
      if (t.dataset.chat === 'close') C.toggle(false);
      if (t.dataset.chat === 'quick') C.send(t.dataset.t);
    });
    el.addEventListener('change', ev => { if (ev.target.closest('.chat-quiet')) { C.quiet = ev.target.checked; store.set('chatquiet', C.quiet); } });
    el.querySelector('form').addEventListener('submit', ev => {
      ev.preventDefault();
      const inp = el.querySelector('#chat-in');
      if (C.send(inp.value)) inp.value = '';
    });
    el.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.stopPropagation(); C.toggle(false); } });
    draw(); badge();
  };
  C.detach = function () {
    if (C.el) C.el.remove();
    C.el = null; C.api = null; C.msgs = []; C.unread = 0; C.open = false;
    const t = document.getElementById('chat-toast'); if (t) t.remove();
  };
  C.active = () => !!C.api;
  C.send = function (text) {
    if (!C.api) return false;
    const ok = C.api.send(text);
    if (!ok && C.api.onFail) C.api.onFail();
    return !!ok;
  };
  // the whole list (a guest joining or coming back gets it from the host)
  C.setLog = function (list) {
    C.msgs = (list || []).slice();
    draw();
  };
  C.add = function (m) {
    if (!m || C.msgs.some(x => x.id === m.id)) return;
    C.msgs.push(m);
    if (C.msgs.length > 200) C.msgs.shift();
    draw();
    if (C.api && m.from !== C.api.seat) {
      if (!C.open) { C.unread++; badge(); if (!C.quiet) toast(m); }
      if (G.sfx) G.sfx.play('chat');
    }
  };
  C.toggle = function (on) {
    if (!C.el) return;
    C.open = on === undefined ? !C.open : !!on;
    C.el.hidden = !C.open;
    if (C.open) {
      C.unread = 0; badge(); hideToast();
      const log = C.el.querySelector('.chat-log'); log.scrollTop = log.scrollHeight;
      // a phone keyboard popping up over the board is annoying: only focus the box with a mouse
      if (matchMedia('(hover: hover) and (pointer: fine)').matches) C.el.querySelector('#chat-in').focus();
      else C.el.querySelector('[data-chat=close]').focus({ preventScroll: true });
    } else {
      const b = document.querySelector('.chat-btn'); if (b) b.focus({ preventScroll: true });
    }
    badge();
  };
  // the Chat button for a top bar; ui.js handles data-ui="chat"
  C.buttonHTML = function () {
    if (!C.api) return '';
    const n = C.unread;
    return `<button class="btn small chat-btn${C.open ? ' on' : ''}" data-ui="chat" aria-pressed="${C.open}" aria-label="Room chat${n ? `, ${n} unread` : ''}">${ICON}<span class="lbl">Chat</span><span class="chat-unread"${n ? '' : ' hidden'}>${n}</span></button>`;
  };
  function badge() {
    document.querySelectorAll('.chat-btn').forEach(b => {
      const u = b.querySelector('.chat-unread');
      if (u) { u.hidden = !C.unread; u.textContent = C.unread; }
      b.classList.toggle('on', C.open); b.setAttribute('aria-pressed', String(C.open));
      b.setAttribute('aria-label', 'Room chat' + (C.unread ? `, ${C.unread} unread` : ''));
    });
  }
  function draw() {
    if (!C.el) return;
    const log = C.el.querySelector('.chat-log');
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const me = C.api ? C.api.seat : -1;
    log.innerHTML = C.msgs.length ? C.msgs.map(m => `<div class="chat-msg ${m.from === me ? 'me' : 'them'}"><span class="chat-meta"><b>${esc(m.from === me ? 'You' : m.name)}</b> ${esc(fmtTime(m.at))}</span><span class="chat-text">${esc(m.text)}</span></div>`).join('')
      : '<p class="chat-empty">No messages yet. Say hi, or tap a quick message.</p>';
    if (atEnd || C.msgs.length && C.msgs[C.msgs.length - 1].from === me) log.scrollTop = log.scrollHeight;
  }
  function toast(m) {
    let t = document.getElementById('chat-toast');
    if (!t) {
      t = document.createElement('button'); t.id = 'chat-toast'; t.type = 'button';
      t.addEventListener('click', () => C.toggle(true));
      document.body.appendChild(t);
    }
    t.innerHTML = `${ICON}<span><b>${esc(m.name)}</b> ${esc(m.text)}</span>`;
    t.setAttribute('aria-label', `New chat message from ${m.name}: ${m.text}. Open chat`);
    t.hidden = false;
    clearTimeout(C.toastTimer); C.toastTimer = setTimeout(hideToast, 4500);
  }
  function hideToast() { const t = document.getElementById('chat-toast'); if (t) t.hidden = true; clearTimeout(C.toastTimer); }
})(globalThis.Greed = globalThis.Greed || {});
