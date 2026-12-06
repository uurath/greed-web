// Board polish (Jacob's backlog, Nov 29 2026): the Stash box and its big view, the treasure
// chest loot counter, stat totals with a breakdown of every modifier, Hero frames, card draw
// and Trap effects, and the recap cards that pop up after combat (the Log keeps the detail).
// Display only: nothing here changes the game state. ui.js hands over its helpers with
// Greed.board.init(kit) before the first render.
(function (G) {
  const B = G.board = { recap: null, arriving: {} };
  let K = null;
  B.init = kit => { K = kit; };
  const S = () => K.S(), E = () => K.E();
  const esc = t => K.esc(t);
  const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Effects that last longer than one render live in their own layer outside #app.
  function layer() {
    let l = document.getElementById('fxl');
    if (!l) { l = document.createElement('div'); l.id = 'fxl'; l.setAttribute('aria-hidden', 'true'); document.body.appendChild(l); }
    return l;
  }
  const sgn = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);

  // ---------- loot: a treasure chest that fills up on the way to the win ----------
  // Original art in SVG. Levels: empty, a gold floor, a heap, spilling over, overflowing.
  const CHEST = `<svg class="chest-svg" viewBox="0 0 64 58" aria-hidden="true">
    <defs>
      <linearGradient id="gch-wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a4a26"/><stop offset="1" stop-color="#3b2010"/></linearGradient>
      <linearGradient id="gch-lid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5c361b"/><stop offset="1" stop-color="#2c170a"/></linearGradient>
      <radialGradient id="gch-gold" cx=".4" cy=".35" r=".75"><stop offset="0" stop-color="#fff0b8"/><stop offset=".45" stop-color="#f0c45a"/><stop offset="1" stop-color="#9a6a1c"/></radialGradient>
      <linearGradient id="gch-trim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6dc96"/><stop offset="1" stop-color="#a87a2a"/></linearGradient>
    </defs>
    <path class="ch-glow" d="M8 24 Q32 -6 56 24 Z" fill="#f1d28a" opacity=".0"/>
    <path d="M9 24 L13 7 Q32 0 51 7 L55 24 Z" fill="url(#gch-lid)" stroke="#1a0d05" stroke-width="1.2"/>
    <path d="M13 7 Q32 0 51 7" fill="none" stroke="url(#gch-trim)" stroke-width="2.2"/>
    <path d="M19.5 4.6 L17 24 M44.5 4.6 L47 24" stroke="#2a2420" stroke-width="2.4"/>
    <ellipse cx="32" cy="24" rx="23" ry="4.2" fill="#1a0e06"/>
    <g class="lv lv1"><ellipse cx="32" cy="23.6" rx="21" ry="3.4" fill="url(#gch-gold)"/></g>
    <g class="lv lv2"><path d="M12 24.5 Q32 12 52 24.5 Z" fill="url(#gch-gold)"/><circle cx="26" cy="19" r="2.6" fill="#f6dc96" stroke="#8a5f18" stroke-width=".7"/><circle cx="36" cy="18" r="2.6" fill="#f0c45a" stroke="#8a5f18" stroke-width=".7"/></g>
    <g class="lv lv3"><path d="M11 24.5 Q24 6 32 7 Q42 6 53 24.5 Z" fill="url(#gch-gold)"/><circle cx="22" cy="17" r="3" fill="#f6dc96" stroke="#8a5f18" stroke-width=".7"/><circle cx="31" cy="11.5" r="3" fill="#f0c45a" stroke="#8a5f18" stroke-width=".7"/><circle cx="41" cy="16" r="3" fill="#f6dc96" stroke="#8a5f18" stroke-width=".7"/><rect x="27" y="14.5" width="9" height="5" rx="1" fill="#d98a4e" stroke="#5a2a10" stroke-width=".6" transform="rotate(-14 31 17)"/></g>
    <rect x="7" y="24" width="50" height="30" rx="3" fill="url(#gch-wood)" stroke="#1a0d05" stroke-width="1.2"/>
    <path d="M9 31 H55 M9 40 H55" stroke="#2c180a" stroke-width="1" opacity=".7"/>
    <rect x="15.5" y="24" width="4" height="30" fill="#2a2420"/><rect x="44.5" y="24" width="4" height="30" fill="#2a2420"/>
    <circle cx="17.5" cy="28" r=".9" fill="#8f8a84"/><circle cx="17.5" cy="50" r=".9" fill="#8f8a84"/><circle cx="46.5" cy="28" r=".9" fill="#8f8a84"/><circle cx="46.5" cy="50" r=".9" fill="#8f8a84"/>
    <rect x="7" y="23" width="50" height="3.4" rx="1.4" fill="url(#gch-trim)" stroke="#5a3a10" stroke-width=".6"/>
    <rect x="23" y="29" width="18" height="17" rx="3" fill="#1d1109" stroke="url(#gch-trim)" stroke-width="1.6"/>
    <g class="lv lv3 spill"><circle cx="5" cy="52" r="3.2" fill="url(#gch-gold)" stroke="#8a5f18" stroke-width=".6"/><circle cx="10.5" cy="55" r="2.6" fill="#f0c45a" stroke="#8a5f18" stroke-width=".6"/><circle cx="59" cy="53" r="3" fill="url(#gch-gold)" stroke="#8a5f18" stroke-width=".6"/></g>
    <g class="lv lv4 spill"><path d="M55 25 Q60 34 58 46" stroke="#f0c45a" stroke-width="3.2" stroke-linecap="round" stroke-dasharray=".1 4.2" fill="none"/><path d="M9 25 Q4 33 6 44" stroke="#f6dc96" stroke-width="3" stroke-linecap="round" stroke-dasharray=".1 4.4" fill="none"/>
      <path class="spark" d="M50 3 l1 3 3 1 -3 1 -1 3 -1 -3 -3 -1 3 -1z" fill="#fff6d6"/><path class="spark s2" d="M12 6 l.8 2.2 2.2.8 -2.2.8 -.8 2.2 -.8 -2.2 -2.2 -.8 2.2 -.8z" fill="#fff6d6"/></g>
  </svg>`;
  B.lootHTML = function (p) {
    const s = S(), P = s.players[p], win = E().cfg.winLoot;
    const pct = Math.max(0, Math.min(100, 100 * P.loot / win));
    const lvl = P.loot <= 0 ? 0 : pct < 20 ? 1 : pct < 45 ? 2 : pct < 70 ? 3 : 4;
    const close = win - P.loot <= 10 && P.loot < win ? ' close' : '';
    return `<span class="purse lvl-${lvl}${close}" title="${P.loot} loot, ${win} to win" aria-label="${P.loot} loot of ${win} to win">
      <span class="chest">${CHEST}<b class="loot-n">${P.loot}</b></span>
      <span class="of"><span class="lbl">loot</span><b>/ ${win}</b><span class="bar"><i style="width:${pct.toFixed(1)}%"></i></span></span></span>`;
  };
  // A few coins jump out of the chest when loot comes in.
  B.coinBurst = function (rect, n) {
    if (!rect || !rect.width || calm()) return;
    const l = layer(), cx = rect.left + rect.width / 2, cy = rect.top + rect.height * 0.35;
    for (let i = 0; i < Math.min(8, Math.max(3, n)); i++) {
      const c = document.createElement('span');
      c.className = 'fx-coin';
      c.style.left = cx + 'px'; c.style.top = cy + 'px';
      l.appendChild(c);
      const dx = (Math.random() - 0.5) * 70, up = 30 + Math.random() * 30;
      const an = c.animate([
        { transform: 'translate(-50%,-50%) scale(.6)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx * 0.6}px), calc(-50% - ${up}px)) scale(1)`, opacity: 1, offset: 0.45 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + 10px)) scale(.8)`, opacity: 0 },
      ], { duration: 750 + Math.random() * 250, delay: i * 45, easing: 'cubic-bezier(.2,.7,.4,1)', fill: 'backwards' });
      an.onfinish = () => c.remove();
    }
  };

  // ---------- the Stash: a box of small face-up cards, bottom right of each plate ----------
  B.stashBoxHTML = function (p) {
    const s = S(), e = E(), app = K.app, P = s.players[p];
    const n = P.stash.length;
    const tgt = app.tgt.stash && p !== s.active ? ' tgt' : '';
    const can = P.stash.some(u => app.srcCount[u]) ? ' can' : '';
    const show = P.stash.slice(-6);
    const minis = show.map(u => {
      const d = e.def(s, u);
      if (!d) return '';
      const kind = K.kindOf(d), c = K.costOf(u, d);
      return `<span class="sb-card k-${kind}${app.srcCount[u] ? ' has' : ''}" data-zoom="${u}" data-sb="${u}" title="${esc(d.name)}">${K.artHTML(d.id, kind)}${c.now !== null && c.now !== undefined ? `<span class="sb-cost">${c.now}</span>` : ''}<span class="sb-name">${esc(d.name)}</span></span>`;
    }).join('');
    const names = P.stash.map(u => e.nameOf(s, u)).join(', ');
    return `<button class="stashbox${tgt}${can}${n ? '' : ' empty'}" data-ui="pile" data-zone="stash" data-p="${p}" data-stashp="${p}" title="Stash (face up). Tap to open"
      aria-label="${esc(P.name)}'s Stash, ${n} card${n === 1 ? '' : 's'} face up${n ? ': ' + esc(names) : ''}">
      <span class="sb-head">${K.ic('pack')}<b>${n}</b><span class="pl">Stash</span></span>
      <span class="sb-cards" data-n="${Math.min(n, 6)}">${minis || '<span class="sb-empty">empty</span>'}</span>
      ${n > show.length ? `<span class="sb-more">+${n - show.length}</span>` : ''}</button>`;
  };
  // Open Stash: the cards at a readable size, each with its moves right under it.
  B.stashViewHTML = function () {
    const app = K.app, p = app.stashView;
    if (p !== 0 && p !== 1) return '';
    const s = S(), e = E(), P = s.players[p];
    const items = P.stash.map(u => {
      const d = e.def(s, u);
      if (!d) return '';
      const acts = K.actsFor(u);
      return `<div class="sv-item"><button class="sv-card ${K.stateCls(u)}" data-sel="${u}" data-pile="1" aria-label="${esc(d.name)}: look at the card">${K.cardFace(d, { uid: u })}</button>
        ${acts ? `<div class="sv-acts">${acts}</div>` : ''}</div>`;
    }).join('');
    const mine = K.canAct(p);
    const note = !P.stash.length ? 'Empty.' : mine && P.stash.some(u => app.srcCount[u]) ? 'Face up. Pick a move under a card, or tap a card to read it.' : 'Face up, so both players can see these. Tap a card to read it.';
    return `<div class="scrim center sv-scrim" data-ui="closestash"><div class="stashview" role="dialog" aria-modal="true" aria-label="${esc(P.name)}'s Stash" data-stop="1">
      <div class="sv-head"><h2>${K.ic('pack')} ${esc(P.name)}'s Stash <small>${P.stash.length} card${P.stash.length === 1 ? '' : 's'}</small></h2>
        <button class="btn icon" data-ui="closestash" aria-label="Close">${K.ic('x')}</button></div>
      <p class="note">${note}</p><div class="sv-grid">${items}</div></div></div>`;
  };

  // ---------- stats: totals with every modifier spelled out ----------
  function parts(uid) { try { return E().statParts ? E().statParts(S(), uid) : null; } catch (e) { return null; } }
  // For a badge: 'up' or 'down' against the printed card, and a plain-text breakdown.
  B.badge = function (uid, key) {
    const sp = parts(uid);
    if (!sp) return { cls: '', title: '' };
    const k = key === 'health' ? 'health' : key;
    const base = sp.parts[0][k] || 0;
    const total = k === 'attack' ? sp.total.attack : k === 'armor' ? sp.total.armorMax : sp.total.maxHealth;
    const lines = sp.parts.filter((x, i) => i === 0 || x[k]).map(x => `${x.label} ${i0(x, k)}`);
    const name = { attack: 'Attack', armor: 'Armor', health: 'Max Health' }[k];
    return { cls: total > base ? ' up' : total < base ? ' down' : '', title: `${name} ${total}: ${lines.join(', ')}` };
  };
  const i0 = (x, k) => x.kind === 'base' ? String(x[k] || 0) : sgn(x[k] || 0);
  function rowHTML(sp, k, name, icon, now, max, extra) {
    const lines = sp.parts.filter((x, i) => i === 0 || x[k] || (x.kind === 'off' && k === 'attack'))
      .map(x => `<li class="sp-${x.kind}"><span>${esc(x.label)}</span><b>${x.kind === 'off' && !x[k] ? 'no bonus' : i0(x, k)}</b></li>`).join('');
    const head = max !== null && max !== undefined && now !== max ? `${now}<small> / ${max}</small>` : `${now}`;
    return `<div class="ss-row ss-${k}"><div class="ss-total">${K.ic(icon)}<span class="ss-name">${name}</span><b>${head}</b></div><ul>${lines}${extra || ''}</ul></div>`;
  }
  B.statSheet = function (uid) {
    const sp = parts(uid);
    if (!sp) return '';
    const s = S(), e = E(), o = s.objs[uid];
    const hp = Math.max(0, e.health(s, uid)), arm = e.armorNow(s, uid), T = sp.total;
    let atkExtra = '';
    if (sp.whenAttacking) atkExtra += `<li class="sp-when"><span>When it attacks</span><b>${sgn(sp.whenAttacking)}</b></li>`;
    if (sp.whenReacting && sp.whenReacting !== sp.whenAttacking) atkExtra += `<li class="sp-when"><span>In a Reaction</span><b>${sgn(sp.whenReacting)}</b></li>`;
    const armExtra = arm < T.armorMax ? `<li class="sp-hurt"><span>Broken this round (back at Armor Up)</span><b>−${T.armorMax - arm}</b></li>` : '';
    const hpExtra = hp < T.maxHealth ? `<li class="sp-hurt"><span>Damage taken</span><b>−${T.maxHealth - hp}</b></li>` : '';
    let h = `<div class="statsheet">${rowHTML(sp, 'attack', 'Attack', 'dagger', T.attack, null, atkExtra)}`;
    if (T.armorMax || sp.parts.some(x => x.armor)) h += rowHTML(sp, 'armor', 'Armor', arm < T.armorMax ? 'shieldBroken' : 'shield', arm, T.armorMax, armExtra);
    h += rowHTML(sp, 'health', 'Health', 'drop', hp, T.maxHealth, hpExtra);
    if (T.ranged) h += '<p class="ss-note">Ranged</p>';
    const att = [].concat(o.subclass ? [o.subclass] : [], o.gear || []);
    if (att.length) {
      h += `<div class="ss-att"><h4>Attached</h4>${att.map(g => {
        const gd = e.def(s, g);
        if (!gd) return '';
        const fx = K.fxList(gd.effects).map(([k, v]) => `<span><b class="k ${K.kslug(k)}">${esc(k)}:</b> ${esc(v)}</span>`).join(' ');
        const st = [gd.attack ? `+${gd.attack} Attack` : '', gd.armor ? `+${gd.armor} Armor` : ''].filter(Boolean).join(', ');
        return `<p><b>${esc(gd.name)}</b>${st ? ` <em>${st}</em>` : ''} ${fx}</p>`;
      }).join('')}</div>`;
    }
    if ((o.conds || []).length) h += `<div class="ss-att"><h4>Conditions</h4>${o.conds.map(c => `<p><b>${esc(c.name)}</b>${G.KEYWORDS && G.KEYWORDS[c.name] ? ': ' + esc(G.KEYWORDS[c.name]) : ''}</p>`).join('')}</div>`;
    return h + '</div>';
  };
  // One short line for the tray when a creature is selected: "Attack 5 (3 +2) · Armor 4/5 · Health 8/10"
  B.statLine = function (uid) {
    const sp = parts(uid);
    if (!sp) return '';
    const s = S(), e = E(), T = sp.total;
    const why = k => { const m = sp.parts.slice(1).filter(x => x[k]); return m.length ? ` (${sp.parts[0][k] || 0} ${m.map(x => sgn(x[k])).join(' ')})` : ''; };
    const bits = [`${K.ic('dagger')}${T.attack}${why('attack')}`];
    if (T.armorMax) { const an = e.armorNow(s, uid); bits.push(`${K.ic(an < T.armorMax ? 'shieldBroken' : 'shield')}${an}/${T.armorMax}${why('armor')}`); }
    bits.push(`${K.ic('drop')}${Math.max(0, e.health(s, uid))}/${T.maxHealth}${why('health')}`);
    return `<span class="t-stats">${bits.map(b => `<span>${b}</span>`).join('')}</span>`;
  };

  // ---------- Hero frames ----------
  // Companions keep the plain frame. Heroes get a gold winged frame, a Hero with a Subclass gets
  // a violet gem in its crest, and a Hero in a Heroic Class gets a burning frame. Original art.
  const CREST = {
    elite: '<svg viewBox="0 0 60 22" aria-hidden="true"><path d="M30 3 C24 10 14 11 3 8 C8 13 14 16 22 16 C18 18 13 19 8 19 C16 22 25 21 30 17 C35 21 44 22 52 19 C47 19 42 18 38 16 C46 16 52 13 57 8 C46 11 36 10 30 3Z" fill="url(#gcr-g)" stroke="#3a2608" stroke-width="1"/><path d="M30 6 L34 12 L30 18 L26 12Z" fill="#7d1d1b" stroke="#f6dc96" stroke-width="1"/><defs><linearGradient id="gcr-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0b8"/><stop offset=".5" stop-color="#e0b050"/><stop offset="1" stop-color="#8a5f18"/></linearGradient></defs></svg>',
    legend: '<svg viewBox="0 0 60 24" aria-hidden="true"><path d="M30 1 C33 6 38 6 39 1 C42 7 47 8 50 4 C50 11 55 13 58 11 C54 18 44 21 30 21 C16 21 6 18 2 11 C5 13 10 11 10 4 C13 8 18 7 21 1 C22 6 27 6 30 1Z" fill="url(#gcr-f)" stroke="#4a1a08" stroke-width="1"/><path d="M30 8 L34 14 L30 20 L26 14Z" fill="#fff0b8" stroke="#7d2a0c" stroke-width="1"/><defs><linearGradient id="gcr-f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd27a"/><stop offset=".55" stop-color="#e0702e"/><stop offset="1" stop-color="#7d1d0c"/></linearGradient></defs></svg>',
  };
  B.tier = function (uid) {
    const s = S(), e = E(), o = s.objs[uid], d = e.def(s, uid);
    if (!o || !d || d.type !== 'Hero') return '';
    return o.heroic ? 'legend' : 'elite';
  };
  B.frameHTML = function (uid) {
    const t = B.tier(uid);
    if (!t) return '';
    const sub = S().objs[uid].subclass ? ' sub' : '';
    return `<span class="frame f-${t}${sub}" aria-hidden="true"></span><span class="crest f-${t}${sub}" aria-hidden="true">${CREST[t]}</span>`;
  };

  // ---------- after each move: draw, Trap and recap effects ----------
  const inPlay = (st, u) => { const o = st.objs[u]; if (!o) return false; return o.kind === 'monster' ? !o.dead && (st.players[o.owner].encounter || { monsters: [] }).monsters.includes(u) : !!o.conds && st.players[o.owner].party.includes(u); };
  B.afterRender = function (prev, s) {
    if (!prev || prev === s) return;
    if (prev.seed !== s.seed || s.log.length < prev.log.length) { B.recap = null; B.arriving = {}; return; } // new game or undo
    const fresh = s.log.slice(prev.log.length);
    try { drawFx(prev, s); } catch (e) { console.error(e); }
    try { trapFx(fresh); } catch (e) { console.error(e); }
    try { recapFrom(prev, s, fresh); } catch (e) { console.error(e); }
  };
  B.isArriving = u => { const t = B.arriving[u]; if (t && t > Date.now()) return true; delete B.arriving[u]; return false; };

  // A drawn card rises from your deck, shows itself in the middle of the screen, then drops into your hand.
  function drawFx(prev, s) {
    if (calm() || s.phase === 'setup' || prev.phase === 'setup' || s.winner) return;
    const o = K.handOwner();
    if (!K.canSeeHand(o) || !prev.players[o] || prev.turn === 0) return;
    const before = new Set(prev.players[o].hand);
    const fromDeck = new Set(prev.players[o].deck);
    const fresh = s.players[o].hand.filter(u => !before.has(u) && fromDeck.has(u));
    if (!fresh.length) return;
    const deck = document.querySelector(`[data-plate="${o}"] [data-deck]`);
    const dr = deck ? deck.getBoundingClientRect() : { left: innerWidth - 60, top: innerHeight - 60, width: 30, height: 30 };
    const pop = fresh.length <= 3;
    const l = layer();
    // The hand stays where you scrolled it (Jacob, Dec 1 2026: jumping to the new card on every
    // draw was annoying). A card that lands off the edge of the view flies to that edge instead.
    const h = document.querySelector('.hand');
    const hr = h ? h.getBoundingClientRect() : null;
    fresh.slice(0, 4).forEach((u, i) => {
      const card = document.querySelector(`.hand [data-sel="${u}"]`);
      const d = E().def(s, u);
      if (!card || !d) return;
      const cr = card.getBoundingClientRect();
      const left = hr ? Math.max(hr.left, Math.min(hr.right - cr.width, cr.left)) : cr.left;
      const r = { left, top: cr.top, width: cr.width, height: cr.height };
      const dur = pop ? 1500 : 650, delay = i * (pop ? 380 : 140);
      B.arriving[u] = Date.now() + dur + delay + 60;
      card.classList.add('fx-arriving');
      const el = document.createElement('div');
      el.className = 'fx-draw';
      el.innerHTML = K.cardFace(d, { uid: u });
      el.style.left = r.left + 'px'; el.style.top = r.top + 'px'; el.style.width = r.width + 'px';
      l.appendChild(el);
      const ex = r.left + r.width / 2, ey = r.top + r.height / 2;
      const sx = dr.left + dr.width / 2 - ex, sy = dr.top + dr.height / 2 - ey;
      const mx = innerWidth / 2 - ex, my = innerHeight * 0.42 - ey;
      const big = Math.min(1.7, (innerHeight * 0.5) / Math.max(1, r.height));
      const frames = pop ? [
        { transform: `translate(${sx}px, ${sy}px) scale(.25) rotate(-10deg)`, opacity: 0, filter: 'brightness(1.6)' },
        { transform: `translate(${mx}px, ${my}px) scale(${big}) rotate(0deg)`, opacity: 1, filter: 'brightness(1.15)', offset: 0.28 },
        { transform: `translate(${mx}px, ${my}px) scale(${big}) rotate(0deg)`, opacity: 1, filter: 'brightness(1)', offset: 0.68 },
        { transform: 'translate(0, 0) scale(1) rotate(0deg)', opacity: 1, filter: 'brightness(1)' },
      ] : [
        { transform: `translate(${sx}px, ${sy}px) scale(.3) rotate(-10deg)`, opacity: 0 },
        { transform: 'translate(0, 0) scale(1) rotate(0deg)', opacity: 1 },
      ];
      if (pop) el.classList.add('pop');
      const an = el.animate(frames, { duration: dur, delay, easing: 'cubic-bezier(.25,.8,.35,1)', fill: 'both' });
      const done = () => { el.remove(); delete B.arriving[u]; const c = document.querySelector(`.hand [data-sel="${u}"]`); if (c) c.classList.remove('fx-arriving'); };
      an.onfinish = done; an.oncancel = done;
    });
    if (G.sfx) G.sfx.play('draw');
  }

  // Springing a Trap: the room goes dark for a moment and the jaws snap shut.
  // Setting one face down: a puff of shadow over the Trap row.
  function trapFx(fresh) {
    if (calm()) return;
    const sprung = fresh.filter(l => l.ev && l.ev.t === 'spring');
    if (sprung.length) {
      const ln = sprung[sprung.length - 1], S0 = S(), by = S0 && S0.players[ln.p] ? S0.players[ln.p].name : '', card = S0 ? E().nameOf(S0, ln.ev.u) : '';
      const l = layer();
      const el = document.createElement('div');
      el.className = 'fx-trap';
      el.innerHTML = `<div class="ft-shroud"></div><div class="ft-mid"><div class="ft-jaws">${K.ic('trap')}</div><div class="ft-title">Trap!</div><div class="ft-name">${esc(card)}</div><div class="ft-by">${esc(by)} springs it</div></div>`;
      l.appendChild(el);
      setTimeout(() => el.remove(), 1900);
      const b = document.querySelector('.board');
      if (b) b.classList.add('fx-quake');
    }
    fresh.forEach(x => {
      if (!x.ev || x.ev.t !== 'setTrap' || (x.p !== 0 && x.p !== 1)) return;
      const t = document.querySelector(`[data-plate="${x.p}"] .traps`) || document.querySelector(`[data-plate="${x.p}"]`);
      if (!t) return;
      const r = t.getBoundingClientRect(), el = document.createElement('div');
      el.className = 'fx-puff';
      el.style.left = (r.left + r.width / 2) + 'px'; el.style.top = (r.top + r.height / 2) + 'px';
      layer().appendChild(el);
      setTimeout(() => el.remove(), 1300);
    });
  }

  // ---------- recap cards after combat ----------
  // What left play, what was saved and the loot that changed hands, as cards.
  function recapFrom(prev, s, fresh) {
    if (K.app.tut) return; // the coach explains these in the lesson
    const combatish = prev.turn !== s.turn || ['combat', 'reaction', 'end'].includes(prev.phase) || s.winner;
    if (!combatish) return;
    const e = E(), evs = [];
    // by uid, from the log's events: two cards with one name (two Soldiers) are told apart
    const died = new Set(fresh.filter(l => l.ev && l.ev.t === 'dies').map(l => l.ev.u));
    Object.keys(prev.objs).forEach(u => {
      if (!inPlay(prev, u) || inPlay(s, u)) return;
      const po = prev.objs[u];
      if (po.kind === 'monster') {
        evs.push({ kind: 'mon', name: po.name, owner: po.owner, reward: po.reward || 0, label: 'Slain' });
        return;
      }
      const d = e.def(prev, u);
      if (!d) return;
      const zone = s.objs[u] ? e.zoneOf(s, u) : null;
      const label = died.has(u) ? 'Died' : zone === 'exhausted' ? 'Exhausted' : zone === 'stash' ? 'Stashed' : zone === 'hand' ? 'Back to hand' : zone === 'deck' ? 'Back in the deck' : 'Removed';
      evs.push({ kind: 'card', id: d.id, uid: u, name: d.name, owner: po.owner, label, bad: label === 'Died' });
    });
    fresh.forEach(l => {
      if (l.ev && l.ev.t === 'saved') evs.push({ kind: 'save', name: e.nameOf(s, l.ev.u), owner: l.p, label: 'Last stand' });
    });
    if (!evs.length) return;
    const loot = [0, 1].map(q => s.players[q].loot - prev.players[q].loot);
    const r = B.recap && B.recap.turn === s.turn && !B.recap.done ? B.recap : (B.recap = { turn: s.turn, evs: [], loot: [0, 0], at: Date.now() });
    r.evs = r.evs.concat(evs);
    r.loot = r.loot.map((n, q) => n + loot[q]);
    r.key = (r.key || 0) + 1; r.at = Date.now();
    // it steps aside on its own after a while (a tap closes it sooner)
    const key = r.key;
    clearTimeout(B.recapTimer);
    B.recapTimer = setTimeout(() => { if (B.recap === r && r.key === key && !r.done) { r.done = true; if (K.render) K.render(); } }, B.RECAP_MS);
  }
  B.RECAP_MS = 8000;
  B.recapHTML = function () {
    const r = B.recap;
    if (!r || r.done || !S()) return '';
    const s = S(), e = E();
    const shown = r.evs.slice(0, 8);
    const cards = shown.map((x, i) => {
      const who = s.players[x.owner] ? s.players[x.owner].name : '';
      let face;
      if (x.kind === 'card') {
        const d = e.db.cards[x.id];
        face = d ? K.cardFace(d, { cls: 'mini' }) : '';
      } else if (x.kind === 'mon') {
        face = `<div class="rc-mon">${K.ic('skull')}<span>${esc(x.name)}</span>${x.reward ? `<span class="bdg loot">${x.reward}</span>` : ''}</div>`;
      } else {
        face = `<div class="rc-mon save">${K.ic('shield')}<span>${esc(x.name)}</span></div>`;
      }
      const tone = x.label === 'Died' || x.label === 'Slain' ? 'dead' : x.kind === 'save' ? 'save' : 'gone';
      return `<div class="rc-card rc-${tone}" style="--i:${i}">${face}<span class="rc-tag">${esc(x.label)}</span><span class="rc-who">${esc(x.kind === 'mon' ? who + "'s room" : who)}</span></div>`;
    }).join('');
    const loot = [0, 1].filter(q => r.loot[q]).map(q => `<span class="rc-loot ${r.loot[q] > 0 ? 'gain' : 'loss'}">${esc(s.players[q].name)} ${sgn(r.loot[q])} loot</span>`).join('');
    const more = r.evs.length > shown.length ? `<p class="note">+${r.evs.length - shown.length} more in the Log.</p>` : '';
    const still = Date.now() - r.at > 900 ? ' still' : ''; // the board redraws often: pop in once, not on every redraw
    return `<div class="recap${still}" role="status" aria-label="What happened" data-ui="recapok" data-k="${r.key}">
      <div class="rc-box" data-ui="recapok"><div class="rc-head"><b>${r.turn !== S().turn ? 'Last turn' : 'What happened'}</b>${loot}</div>
      <div class="rc-row">${cards}</div>${more}
      <div class="rc-foot"><span class="note">Full detail in the Log</span><button class="btn small gold" data-ui="recapok">Got it</button></div></div></div>`;
  };
  // Clicks the board module answers itself. Returns true when handled.
  B.onUi = function (u) {
    if (u === 'recapok') { if (B.recap) B.recap.done = true; return true; }
    if (u === 'closestash') { K.app.stashView = null; return true; }
    return false;
  };
})(globalThis.Greed = globalThis.Greed || {});
