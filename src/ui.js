// Greed UI: renders the engine state as a card table and turns taps into actions.
// It never changes the state itself; every change goes through engine.apply.
// Layout: opponent on top, you at the bottom, your hand as a fanned carousel.
// Tap a glowing card to see what it can do; tap a red-ringed target to aim at it.
(function (G) {
  const $ = sel => document.querySelector(sel);
  const esc = t => String(t === null || t === undefined ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem('greed.' + k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('greed.' + k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } },
  };
  const CONDS = ['Slowed', 'Disarmed', 'Feared', 'Charmed', 'Poisoned'];
  const PHASE_ORDER = ['start', 'draw', 'dungeon', 'precombat', 'combat', 'reaction', 'end'];
  const FX_ORDER = ['Passive', 'Free Action', 'Quick Action', 'Main Action', 'Reaction', 'On Play', 'On Death', 'When Attacking', 'Other Effects'];

  const app = {
    texts: null, db: null, engine: null, state: null, history: [], actions: [], startOpts: null,
    config: null, solo: true, bot: false, botType: 'default', sel: null, inspect: null, drawer: null, tgtFilter: null,
    shownActor: null, overlay: 'setup', botTimer: null, scroll: {},
    reveal: null, hints: true, hint: null, hintTimer: null, fxState: null, seen: { 0: 0, 1: 0 },
  };

  // ---------- icons (simple original glyphs) ----------
  const DAG = '<path d="M12 1.5l2.2 3.2v9.8H9.8V4.7z"/><path d="M6.5 14.5h11v2h-11z"/><path d="M11 16.5h2v4.2h-2z"/><circle cx="12" cy="21.6" r="1.4"/>';
  const ICONS = {
    dagger: DAG,
    swords: `<g transform="rotate(40 12 12)">${DAG}</g><g transform="rotate(-40 12 12)">${DAG}</g>`,
    drop: '<path d="M12 2.2c-.4.6-7 8.4-7 13.1A7 7 0 0 0 19 15.3c0-4.7-6.6-12.5-7-13.1z"/>',
    shield: '<path d="M12 2l8 3v6.2c0 5-3.4 8.9-8 10.8-4.6-1.9-8-5.8-8-10.8V5z"/>',
    skull: '<path fill-rule="evenodd" d="M12 2.5c-4.7 0-8 3.3-8 7.6 0 2.6 1.2 4.4 3 5.5v3.2c0 .9.7 1.7 1.6 1.7h6.8c.9 0 1.6-.8 1.6-1.7v-3.2c1.8-1.1 3-2.9 3-5.5 0-4.3-3.3-7.6-8-7.6zm-3.2 6.7a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm6.4 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM12 14l-1.2 2.2h2.4z"/>',
    chest: '<path d="M3 10.5h18v9c0 .8-.7 1.5-1.5 1.5h-15c-.8 0-1.5-.7-1.5-1.5z"/><path opacity=".7" d="M5 4h14a2 2 0 0 1 2 2v3.5H3V6a2 2 0 0 1 2-2z"/>',
    deck: '<rect x="7" y="2.5" width="13" height="17" rx="2" opacity=".5"/><rect x="4" y="4.5" width="13" height="17" rx="2"/>',
    ash: '<path d="M6 2h12v2c0 3-2.5 5.2-4.4 8 1.9 2.8 4.4 5 4.4 8v2H6v-2c0-3 2.5-5.2 4.4-8C8.5 9.2 6 7 6 4z"/>',
    door: '<path fill-rule="evenodd" d="M5 22V9a7 7 0 0 1 14 0v13zm9.5-8.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"/>',
    hand: '<rect x="2.5" y="6" width="10" height="14" rx="1.5" transform="rotate(-12 7.5 13)" opacity=".6"/><rect x="11" y="4.5" width="10" height="14" rx="1.5" transform="rotate(10 16 11.5)"/>',
    trap: '<path d="M2 15h20v3H2z"/><path d="M2.5 15l2.4-7 2.4 7 2.4-7 2.3 7 2.4-7 2.4 7 2.4-7 2.4 7z"/>',
    helm: '<path d="M12 2C7 2 4 6 4 11v6l3 4h3v-7H8v-3h8v3h-2v7h3l3-4v-6c0-5-3-9-8-9z"/>',
    flame: '<path d="M12 1.5c1 4.2 6.5 6.3 6.5 12.5a6.5 6.5 0 0 1-13 0c0-3.2 1.6-4.8 3.2-6.4 0 2.1 1 3.3 2.2 3.3 0-3.2-1-5.5 1.1-9.4z"/>',
    rune: '<path opacity=".35" d="M12 1.5l8.5 10.5L12 22.5 3.5 12z"/><path d="M11 6h2v12h-2zM7.6 9.4l8.8 5.8-1.1 1.6-8.8-5.8zM16.4 9.4l-8.8 5.8 1.1 1.6 8.8-5.8z"/>',
    paw: '<circle cx="5.8" cy="10" r="2.2"/><circle cx="9.8" cy="5.8" r="2.2"/><circle cx="14.4" cy="5.8" r="2.2"/><circle cx="18.4" cy="10" r="2.2"/><path d="M12 11c3 0 6 4 6 7 0 2-2 3-3.5 2.4-1.5-.6-3.5-.6-5 0C8 21 6 20 6 18c0-3 3-7 6-7z"/>',
    pouch: '<path d="M9 2.5h6l-1.5 3h-3z"/><path d="M8.5 6.5h7C19 9 21 12.8 21 16.3 21 19.4 18.8 22 16 22H8c-2.8 0-5-2.6-5-5.7C3 12.8 5 9 8.5 6.5z"/>',
    star: '<path d="M12 2l2.2 7.2L22 12l-7.8 2.8L12 22l-2.2-7.2L2 12l7.8-2.8z"/>',
    sound: '<path d="M3 9h4l5-4.5v15L7 15H3z"/><path d="M15.5 8.2a5 5 0 0 1 0 7.6l-1.2-1.3a3.3 3.3 0 0 0 0-5z"/><path d="M18 5.5a8.6 8.6 0 0 1 0 13l-1.2-1.3a6.9 6.9 0 0 0 0-10.4z"/>',
    mute: '<path d="M3 9h4l5-4.5v15L7 15H3z"/><path d="M15 9.4l1.2-1.2 2.4 2.4 2.4-2.4 1.2 1.2-2.4 2.4 2.4 2.4-1.2 1.2-2.4-2.4-2.4 2.4-1.2-1.2 2.4-2.4z"/>',
    bulb: '<path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/><path d="M9 18.5h6V20H9zM10 21h4v1.5h-4z"/>',
    scroll: '<path d="M5 4h14v2H5zM5 9h14v2H5zM5 14h14v2H5zM5 19h9v2H5z"/>',
    menu: '<path d="M3 5h18v2.2H3zM3 10.9h18v2.2H3zM3 16.8h18V19H3z"/>',
    undo: '<path d="M9.5 4.5L3 10l6.5 5.5V12c4.6 0 8 1.4 10.5 5.5C19.4 11.6 16.3 8 9.5 8z"/>',
    wrench: '<path d="M21 7.2a5.2 5.2 0 0 1-6.8 4.9l-8.1 8.1a2 2 0 0 1-2.9-2.9l8.1-8.1A5.2 5.2 0 0 1 16.8 3l-3 3 .9 3.2 3.2.9z"/>',
    eye: '<path fill-rule="evenodd" d="M12 5C6.5 5 2.6 9.8 1.5 12c1.1 2.2 5 7 10.5 7s9.4-4.8 10.5-7C21.4 9.8 17.5 5 12 5zm0 3.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6z"/>',
    x: '<path d="M5.6 4.2L12 10.6l6.4-6.4 1.4 1.4-6.4 6.4 6.4 6.4-1.4 1.4-6.4-6.4-6.4 6.4-1.4-1.4 6.4-6.4-6.4-6.4z"/>',
  };
  const ic = (n, cls) => `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
  const KIND = { 'Hero': 'hero', 'Heroic Class': 'heroic', 'Subclass': 'subclass', 'Companion': 'companion', 'Item': 'item', 'Spell': 'spell', 'Trap': 'trap' };
  const KIND_ICON = { hero: 'helm', heroic: 'flame', subclass: 'rune', companion: 'paw', item: 'pouch', spell: 'star', trap: 'trap', enc: 'door', mon: 'skull', other: 'star' };
  const kindOf = d => (d && KIND[d.type]) || 'other';

  // ---------- data ----------
  function embedded(id) { const el = document.getElementById(id); return el ? el.textContent.split('<\\/').join('</') : null; }
  async function loadTexts() {
    const t = { cards: embedded('csv-cards'), encounters: embedded('csv-encounters'), monsters: embedded('csv-monsters') };
    if (t.cards && t.encounters && t.monsters) return t;
    const get = f => fetch('data/' + f).then(r => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.text(); });
    return { cards: await get('cards.csv'), encounters: await get('encounters.csv'), monsters: await get('monsters.csv') };
  }
  function useTexts(t) { app.texts = t; app.db = G.loadData(t); }

  // ---------- game flow ----------
  function newGame(opts) {
    app.engine = G.createEngine(app.db, app.config);
    app.startOpts = opts;
    app.state = app.engine.newGame(opts);
    app.history = []; app.actions = []; clearSel(); app.shownActor = null; app.drawer = null;
    app.overlay = null; app.reveal = 'pending'; app.hint = null; app.fxState = null; app.seen = { 0: 0, 1: 0 };
    save(); render();
  }
  function clearSel() { app.sel = null; app.inspect = null; app.tgtFilter = null; }
  function act(a) {
    if (!a) return;
    try {
      app.history.push(app.state);
      if (app.history.length > 300) app.history.shift();
      const who = app.engine.actor(app.state);
      if (who === 0 || who === 1) app.seen[who] = app.state.log.length; // what follows this move still makes the recap
      app.state = app.engine.apply(app.state, a);
      if (a.type !== 'manual' && G.sfx && !(app.bot && who === 1)) G.sfx.play('tap');
      app.actions.push(a);
      app.inspect = null; app.tgtFilter = null;
      if (a.type !== 'manual') app.sel = keepSel();
    } catch (e) {
      app.history.pop();
      console.error(e);
      flash('That move is not allowed right now: ' + e.message);
    }
    save(); render();
  }
  // Ending the turn while creatures can still attack asks first (one tap is easy to hit by mistake).
  function idleAttackers() {
    const s = S(), e = E();
    if (!['precombat', 'combat'].includes(s.phase) || s.pending) return [];
    return [...new Set(app.actions_now.filter(a => a.type === 'attack').map(a => a.uid))].map(u => e.nameOf(s, u));
  }
  function tryAct(a) {
    if (a && a.type === 'dungeon' && a.mode === 'flip' && !(app.bot && E().actor(S()) === 1) && E().aliveMonsters(S(), S().active).length) {
      app.confirm = { action: a, flee: true }; render(); return;
    }
    if (a && (a.type === 'endTurn' || a.type === 'doneAttacking') && !(app.bot && E().actor(S()) === 1)) {
      const idle = idleAttackers();
      if (idle.length) { app.confirm = { action: a, idle }; render(); return; }
    }
    act(a);
  }
  function keepSel() { // keep the selected card only if it still has something to do
    if (!app.sel) return null;
    return app.engine.legalActions(app.state).some(x => x.source === app.sel) ? app.sel : null;
  }
  // Undo never crosses a hand-off: in hot-seat you can only take back your own moves since the
  // device was passed to you, so you never see (or rewind) the other player's hidden cards and moves.
  // Against the bot it steps back past the bot's moves to your last one. Solo test mode and a
  // finished game can undo anything.
  function undoSteps() {
    const h = app.history, s = S();
    if (!h.length) return 0;
    if (app.solo || (s && s.winner)) return 1;
    const actorOf = st => app.engine.actor(st);
    if (app.bot) {
      for (let i = h.length - 1; i >= 0; i--) if (actorOf(h[i]) === 0) return h.length - i;
      return 0;
    }
    const me = actorOf(s);
    return actorOf(h[h.length - 1]) === me ? 1 : 0;
  }
  function undo() {
    const n = undoSteps();
    if (!n) { flash('Nothing of yours to undo since the hand-off.'); return; }
    for (let i = 0; i < n; i++) { app.state = app.history.pop(); app.actions.pop(); }
    clearSel(); app.confirm = null; app.shownActor = app.engine.actor(app.state); app.fxState = null;
    save(); render();
  }
  function save() {
    if (!app.state) return;
    store.set('save', { startOpts: app.startOpts, actions: app.actions, config: app.config, solo: app.solo, bot: app.bot, botType: app.botType });
  }
  function replay(saved) {
    app.config = Object.assign(G.defaultConfig(), saved.config || {});
    if (saved.config) Object.entries(G.LEGACY_DEFAULTS).forEach(([k, v]) => { if (saved.config[k] === undefined) app.config[k] = v; }); // saved before that switch
    app.solo = saved.solo !== false; app.bot = !!saved.bot; app.botType = aiLevel(saved.botType);
    app.engine = G.createEngine(app.db, app.config);
    app.startOpts = saved.startOpts;
    app.history = []; clearSel(); app.drawer = null;
    let s = app.engine.newGame(saved.startOpts);
    const done = [];
    for (const a of saved.actions || []) {
      try { app.history.push(s); s = app.engine.apply(s, a); done.push(a); } catch (e) { app.history.pop(); break; }
    }
    app.state = s; app.actions = done; app.overlay = null; app.shownActor = app.engine.actor(s);
    app.reveal = 'done'; app.hint = null; app.fxState = null; app.seen = { 0: s.log.length, 1: s.log.length };
    render();
  }
  let flashTimer = null;
  function flash(msg) {
    let el = $('#flash');
    if (!el) { el = document.createElement('div'); el.id = 'flash'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = msg; el.hidden = false;
    clearTimeout(flashTimer); flashTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  // ---------- art ----------
  // Art is keyed by card or Encounter ID: art/<id>.png. The built single file
  // embeds whatever is in art/ (see build.py); missing art shows a placeholder sigil.
  G.artMissing = G.artMissing || {};
  G.artMiss = function (img, id) { G.artMissing[id] = true; img.remove(); };
  let artMap = null;
  function artSrc(id) {
    if (artMap === null) { const el = document.getElementById('art-map'); try { artMap = el ? JSON.parse(el.textContent) : false; } catch (e) { artMap = false; } }
    if (artMap) return artMap[id] || null;
    return G.artMissing[id] ? null : 'art/' + id + '.png';
  }
  function artHTML(id, kind) {
    const src = id ? artSrc(id) : null;
    return `<div class="art k-${kind}" aria-hidden="true">${ic(KIND_ICON[kind] || 'star')}${src ? `<img src="${src}" alt="" loading="lazy" onerror="Greed.artMiss(this,'${esc(id)}')">` : ''}</div>`;
  }

  // ---------- helpers ----------
  const E = () => app.engine, S = () => app.state;
  const isObj = id => !!(id && S().objs[id]);
  // Play vs AI: the AI is always Player 2. One level for now: saves and settings from when
  // there were levels (or the old 'test' bot) all play on with the default AI.
  function aiLevel() { return G.AI_DEFAULT || 'normal'; }
  function aiName() { return 'AI'; }
  function viewer() { return app.solo ? null : E().actor(S()); }
  function canSeeHand(p) { if (app.solo) return true; if (app.bot) return p === 0; return viewer() === p; }
  function bottomPlayer() {
    if (app.solo || app.bot) return 0;
    const a = E().actor(S());
    if (a !== null && a !== undefined) app.lastBottom = a;
    return app.lastBottom || 0;
  }
  // Whose hand is in the carousel: the acting player in solo mode, else the bottom player.
  function handOwner() {
    if (app.solo) { const a = E().actor(S()); if (a !== null && a !== undefined && !S().winner) app.lastHand = a; return app.lastHand || 0; }
    return bottomPlayer();
  }
  function typeLine(d) {
    const bits = [d.type];
    if (d.subtype) bits.push(d.subtype);
    if (d.cls && d.cls !== 'Neutral') bits.push(d.cls);
    if (d.tribe) bits.push(d.tribe);
    if (d.tags && d.tags.length && d.type === 'Item') bits.push(d.tags.join(', '));
    return bits.join(' · ');
  }
  const kslug = k => 'k-' + k.replace(/\s+/g, '');
  function fxList(effects) { return FX_ORDER.filter(k => effects && effects[k]).map(k => [k, effects[k]]); }
  function fxHTML(effects) {
    const mk = v => G.markKeywords ? G.markKeywords(esc(v)) : esc(v);
    return fxList(effects).map(([k, v]) => k === 'Other Effects' ? `<p>${mk(v)}</p>` : `<p><b class="k ${kslug(k)}">${esc(k)}:</b> ${mk(v)}</p>`).join('');
  }
  function kindsHTML(effects) {
    return fxList(effects).filter(([k]) => k !== 'Other Effects').map(([k]) => `<b class="k ${kslug(k)}">${esc(k)}</b>`).join('');
  }
  function costOf(uid, d) {
    const base = d.type === 'Hero' && (d.cost === null || d.cost === undefined) ? E().cfg.blankHeroCost : d.cost;
    if (uid && isObj(uid)) { try { return { now: E().api.cost(S(), uid, S().objs[uid].owner), base }; } catch (e) { /* fall through */ } }
    return { now: base, base };
  }

  // A full card face. d = card definition; uid optional (for live cost).
  function cardFace(d, opts) {
    opts = opts || {};
    const kind = kindOf(d);
    const c = costOf(opts.uid, d);
    const costCls = c.now !== null && c.base !== null && c.now < c.base ? ' down' : c.now > c.base ? ' up' : '';
    const showCost = c.now !== null && c.now !== undefined;
    let stats = '';
    const creature = d.health !== null && d.health !== undefined;
    if (creature) {
      stats = `<span class="left"><span class="bdg atk" title="Attack">${d.attack || 0}</span></span><span class="right">${d.armor ? `<span class="bdg arm" title="Armor">${d.armor}</span>` : ''}<span class="bdg hp" title="Health">${d.health}</span></span>`;
    } else if (d.attack || d.armor) {
      stats = `<span class="left">${d.attack ? `<span class="bdg atk mod" title="Attack bonus">+${d.attack}</span>` : ''}</span><span class="right">${d.armor ? `<span class="bdg arm mod" title="Armor bonus">+${d.armor}</span>` : ''}</span>`;
    }
    return `<div class="cf k-${kind}${opts.cls ? ' ' + opts.cls : ''}">
      ${showCost ? `<span class="c-cost${costCls}" title="Cost: ${c.now} loot">${c.now}</span>` : ''}
      <div class="c-name">${esc(d.name)}</div>
      <div class="c-art">${artHTML(d.id, kind)}</div>
      <div class="c-type">${esc(typeLine(d))}</div>
      <div class="c-text">${fxHTML(d.effects)}${d.playAs ? `<p><b class="k">Play as:</b> ${esc(d.playAs)}</p>` : ''}</div>
      <div class="c-kinds">${kindsHTML(d.effects)}</div>
      ${stats ? `<div class="c-stats">${stats}</div>` : ''}
    </div>`;
  }
  function encFace(d, cls) {
    return `<div class="cf enc${cls ? ' ' + cls : ''}">
      <div class="c-name" style="padding-left:.3em">${esc(d.name)}</div>
      <div class="c-art">${artHTML(d.id, 'enc')}</div>
      <div class="c-type">${esc(d.slot)} · Chapter ${esc(d.chapter)}</div>
      <div class="c-text">${d.newEncounter && d.newEncounter !== '(blank)' ? `<p><b class="k k-OnPlay">New Encounter:</b> ${esc(d.newEncounter)}</p>` : ''}
        <p><b class="k">Monsters:</b> ${esc(d.monstersText)}</p>
        <p><b class="k k-Reaction">End Phase:</b> ${esc(d.endPhase)}</p>
        <p><b class="k k-MainAction">Reward:</b> ${esc(d.reward)}</p></div>
    </div>`;
  }

  // ---------- interaction state ----------
  function computeInteraction() {
    const s = S(), acts = app.actions_now;
    const src = {}; acts.forEach(a => { if (a.source) src[a.source] = (src[a.source] || 0) + 1; });
    app.srcCount = src;
    const tgt = {};
    if (s.pending) {
      acts.forEach((a, i) => { if (a.type === 'choose' && isObj(a.id)) (tgt[a.id] = tgt[a.id] || []).push(i); });
    } else if (app.sel) {
      acts.forEach((a, i) => { if (a.source === app.sel && a.target) (tgt[a.target] = tgt[a.target] || []).push(i); });
    }
    app.tgt = tgt;
    // incoming damage per declared target
    const inc = {}, attacking = {};
    (s.attacks || []).forEach(x => { if (!isObj(x.uid)) return; inc[x.target] = (inc[x.target] || 0) + E().stats(s, x.uid).attack; attacking[x.uid] = 'a'; });
    (s.counters || []).forEach(x => { if (!isObj(x.uid)) return; inc[x.target] = (inc[x.target] || 0) + E().stats(s, x.uid).attack; attacking[x.uid] = 'c'; });
    (s.spellHits || []).forEach(x => { inc[x.target] = (inc[x.target] || 0) + x.dmg; if (isObj(x.src)) attacking[x.src] = 'a'; });
    app.inc = inc; app.attacking = attacking;
  }
  function stateCls(id) {
    const c = [];
    if (app.tgt[id]) c.push('tgt');
    else if (app.sel === id) c.push('sel');
    else if (app.srcCount[id]) c.push('can');
    return c.join(' ');
  }

  // ---------- board pieces ----------
  function unitHTML(uid) {
    const s = S(), e = E(), o = s.objs[uid], d = e.def(s, uid);
    if (!o || !d) return '';
    const st = e.stats(s, uid), hp = e.health(s, uid), arm = e.armorNow(s, uid);
    const hc = o.heroic ? e.def(s, o.heroic) : null;
    const kind = hc ? 'heroic' : kindOf(d);
    const cls = ['unit', 'k-' + kind, stateCls(uid)];
    if (hp <= 0) cls.push('dead');
    else if (o.used && o.used.main && s.active === o.owner) cls.push('spent');
    const conds = (o.conds || []).map(c => `<span class="cond c-${esc(c.name)}" title="${esc(c.name)}">${esc(c.name[0])}</span>`).join('');
    const gear = (o.gear || []).map(g => `<span class="gpip" title="${esc(e.nameOf(s, g))}">${ic('pouch')}</span>`).join('') + (o.subclass ? `<span class="gpip sc" title="${esc(e.nameOf(s, o.subclass))}">${ic('rune')}</span>` : '');
    let tag = '';
    if (o.entered === s.turn && s.turn > 0) tag = '<span class="flagtag">New</span>';
    const mark = app.inc[uid] ? `<span class="inc" title="Incoming damage">${ic('dagger')}${app.inc[uid]}</span>` : app.attacking[uid] ? `<span class="atk-mark${app.attacking[uid] === 'c' ? ' counter' : ''}">${ic('swords')}</span>` : '';
    const label = `${d.name}${hc ? ' as ' + hc.name : ''}: ${Math.max(0, hp)} of ${st.maxHealth} Health, ${st.attack} Attack, ${arm} Armor${(o.conds || []).length ? ', ' + o.conds.map(c => c.name).join(', ') : ''}`;
    return `<button class="${cls.join(' ')}" data-sel="${uid}" data-unit="${uid}" aria-label="${esc(label)}">
      <div class="u-art">${artHTML(hc ? hc.id : d.id, kind)}${hc ? `<span class="u-sub">${esc(hc.name)}</span>` : ''}</div>
      <div class="u-name">${esc(d.name)}</div>
      <span class="bdg atk" title="Attack">${st.attack}</span>
      ${st.armorMax || arm ? `<span class="bdg arm${arm < st.armorMax ? ' broken' : ''}" title="Armor ${arm} of ${st.armorMax}">${arm}</span>` : ''}
      <span class="bdg hp${hp < st.maxHealth ? ' hurt' : ''}" title="Health ${Math.max(0, hp)} of ${st.maxHealth}">${Math.max(0, hp)}</span>
      ${conds ? `<span class="conds">${conds}</span>` : ''}${gear ? `<span class="gear">${gear}</span>` : ''}${tag}${mark}
    </button>`;
  }
  function monsterHTML(uid) {
    const s = S(), e = E(), o = s.objs[uid];
    if (!o || o.dead) return '';
    const hp = e.health(s, uid), max = o.maxHealth;
    const cls = ['mon', stateCls(uid)];
    if (hp <= 0) cls.push('dead');
    const src = artSrc(o.base ? 'mon-' + o.base.toLowerCase().replace(/[^a-z0-9]+/g, '-') : null);
    const mark = app.inc[uid] ? `<span class="inc">${ic('dagger')}${app.inc[uid]}</span>` : '';
    return `<button class="${cls.join(' ')}" data-sel="${uid}" data-unit="${uid}" aria-label="${esc(o.name)}: ${Math.max(0, hp)} of ${max} Health, Reward ${o.reward} loot">
      <span class="m-face">${ic('skull')}${src ? `<img src="${src}" alt="" onerror="this.remove()">` : ''}${mark}</span>
      <span class="bdg loot" title="Reward">${o.reward || 0}</span><span class="bdg hp${hp < max ? ' hurt' : ''}" title="Health">${Math.max(0, hp)}</span>
      <span class="m-name">${esc(o.name)}</span></button>`;
  }
  const bioSlug = d => String((d && d.biome) || 'none').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  function bioOf(p) { const P = S().players[p]; return P.encounter ? bioSlug(app.db.encounters[P.encounter.id]) : 'none'; }
  function roomHTML(p) {
    const s = S(), P = s.players[p];
    const enc = P.encounter ? app.db.encounters[P.encounter.id] : null;
    if (!enc) return `<div class="room-strip"><div class="room empty">${ic('door')} No Encounter</div></div>`;
    const id = 'enc' + p;
    const mons = P.encounter.monsters.map(monsterHTML).join('');
    return `<div class="room-strip">
      <button class="room ${app.sel === id ? 'sel' : ''}" data-sel="${id}" aria-label="${esc(P.name)}'s Encounter: ${esc(enc.name)}">
        <span class="r-art">${artHTML(enc.id, 'enc')}</span>
        <span class="r-body"><span class="r-name">${esc(enc.name)}</span>
          <span class="r-meta">${enc.biome ? esc(enc.biome) + ' · ' : ''}${esc(enc.slot)} · Ch ${esc(enc.chapter)}${P.encounter.noFlee ? ' · No Flee' : ''}${P.encDeck ? ` · ${P.encDeck.length} left` : ''}</span>
          <span class="r-end"><b>End Phase:</b> ${esc(enc.endPhase)}</span>
          ${P.encounter.revealed ? `<span class="r-meta">Next: ${esc(app.db.encounters[P.encounter.revealed].name)}</span>` : ''}</span>
      </button>
      <div class="mons">${mons || '<span class="cleared">Room cleared. The next Dungeon Update flips a new room.</span>'}</div>
    </div>`;
  }
  function plateHTML(p, top) {
    const s = S(), e = E(), P = s.players[p];
    const active = s.active === p;
    const win = e.cfg.winLoot;
    const pct = Math.max(0, Math.min(100, 100 * P.loot / win));
    const stashTgt = app.tgt.stash && p !== s.active ? ' tgt' : '';
    let traps = '';
    if (P.traps.length) traps = `<span class="traps" title="Traps (face down)">${P.traps.map(u => canSeeHand(p)
      ? `<button class="mini ${stateCls(u)}" data-sel="${u}" title="${esc(e.nameOf(s, u))} (Trap, face down)"><span class="mini-back card-back" style="display:block"></span></button>`
      : '<span class="mini-back card-back" title="Face-down Trap"></span>').join('')}</span>`;
    let oppHand = '';
    if (top && !canSeeHand(p) && p !== handOwner()) oppHand = `<span class="opp-hand" aria-label="${P.hand.length} cards in hand">${P.hand.slice(0, 10).map(() => '<span class="card-back"></span>').join('')}</span>`;
    const phase = active ? `<span class="now">${esc(G.PHASE_NAMES[s.phase])}</span>` : (e.actor(s) === p ? '<span class="now">Reacting</span>' : 'Waiting');
    return `<div class="plate${active ? ' active' : ''}" data-plate="${p}">
      <span class="sigil" aria-hidden="true">${esc((P.name || '?')[0].toUpperCase())}</span>
      <span class="p-id"><div class="p-name">${esc(P.name)}</div><div class="p-sub">${phase}${P.heroesReward ? ' · <span class="tag">Heroes\' Reward</span>' : ''}</div></span>
      <span class="purse" title="${P.loot} loot, ${win} to win"><span class="coin" style="--pct:${pct}"><b>${P.loot}</b></span><span class="of">loot<b>/ ${win}</b></span></span>
      ${oppHand}
      <span class="piles">
        ${traps}
        <span class="pile" title="Main deck">${ic('deck')}${P.deck.length}<span class="pl"> Deck</span></span>
        ${p === handOwner() ? '' : canSeeHand(p) ? `<button class="pile" data-ui="pile" data-zone="hand" data-p="${p}" title="Hand">${ic('hand')}${P.hand.length}<span class="pl"> Hand</span></button>` : `<span class="pile${top ? ' ohc' : ''}" title="Cards in hand">${ic('hand')}${P.hand.length}</span>`}
        <button class="pile${stashTgt}" data-ui="pile" data-zone="stash" data-p="${p}" data-stashp="${p}" title="Stash (face up)">${ic('chest')}${P.stash.length}<span class="pl"> Stash</span></button>
        <button class="pile" data-ui="pile" data-zone="exhausted" data-p="${p}" title="Exhausted pile">${ic('ash')}${P.exhausted.length}<span class="pl"> Exhausted</span></button>
      </span>
    </div>`;
  }
  function partyHTML(p) {
    const P = S().players[p];
    return `<div class="party" aria-label="${esc(P.name)}'s Party Zone">${P.party.map(unitHTML).join('') || '<span class="empty-note">Party Zone is empty</span>'}</div>`;
  }
  function miniHTML(uid) {
    const d = E().def(S(), uid);
    if (!d) return '';
    return `<button class="mini ${stateCls(uid)}" data-sel="${uid}" aria-label="${esc(d.name)}">${cardFace(d, { uid, cls: 'mini' })}</button>`;
  }
  function handHTML(p) {
    const P = S().players[p];
    if (!P.hand.length) return `<div class="hand-wrap"><div class="hand-empty">${esc(P.name)}'s hand is empty</div></div>`;
    const cards = P.hand.map(u => {
      const d = E().def(S(), u);
      return `<button class="hcard ${stateCls(u)}" data-sel="${u}" data-hand="1" aria-label="${esc(d.name)}, ${esc(d.type)}">${cardFace(d, { uid: u })}</button>`;
    }).join('');
    return `<div class="hand-wrap"><span class="hand-label">${esc(P.name)}'s hand · ${P.hand.length}<span class="tch"> · hold a card to zoom</span></span><div class="hand" data-handp="${p}"><div class="hand-track">${cards}</div></div></div>`;
  }

  // ---------- center bar ----------
  const HINTS = {
    draw: 'Draw Phase. You may stash or exhaust a card from your hand first (tap it), then draw.',
    dungeon: 'Monsters are still in your room. Stay and fight, or Flee to flip the next Encounter.',
    precombat: 'Play cards (1 of each type), equip Gear, or tap a Hero to attack.',
    combat: 'Declare more attacks, or finish. Damage lands after Reactions.',
    reaction: 'Counterattack the attackers, spring Traps, or pass. Then all damage lands at once.',
  };
  const PRIMARY = { endTurn: 1, doneAttacking: 1, doneReacting: 1 };
  function midbarHTML() {
    const s = S(), e = E();
    const actor = e.actor(s);
    const pi = PHASE_ORDER.indexOf(s.phase);
    const phases = PHASE_ORDER.map((ph, i) => `<span class="ph${ph === s.phase ? ' now' : i < pi ? ' done' : ''}" title="${esc(G.PHASE_NAMES[ph])}">${esc(G.PHASE_NAMES[ph])}</span>`).join('');
    const botTurn = app.bot && actor === 1;
    let acts = '';
    if (!s.winner && !s.pending && !botTurn) {
      acts = app.actions_now.map((a, i) => [a, i]).filter(([a]) => !a.source).map(([a, i]) => {
        const style = a.type === 'dungeon' && a.mode === 'flip' ? 'blood' : (PRIMARY[a.type] || (a.type === 'draw') || (a.type === 'dungeon' && a.mode === 'stay')) ? 'gold' : '';
        return `<button class="btn ${style}" data-act="${i}">${esc(a.label)}</button>`;
      }).join('');
    }
    const incoming = (s.attacks || []).length + (s.spellHits || []).length;
    const alarm = s.phase === 'reaction' && !botTurn;
    let msg;
    if (s.winner) msg = `<b>${esc(s.players[s.winner.player].name)} wins.</b> ${esc(s.winReason)}`;
    else if (botTurn) msg = `<b>${esc(s.players[1].name)}</b> is thinking...`;
    else if (alarm) msg = `<span class="warn">${incoming} attack${incoming === 1 ? '' : 's'} incoming.</span> <b>${esc(s.players[actor].name)}</b>, react or pass.`;
    else {
      const last = [...s.log].reverse().find(l => !l.text.startsWith('---'));
      msg = `<b>${esc(s.players[actor].name)}</b> to act. ${last ? esc(last.text) : ''}`;
    }
    const pv = (!botTurn && !s.winner) ? previewNow() : null;
    const pvLine = pv ? `<div class="mid-pv" title="What the rest of this turn does if nobody reacts">${ic('skull')}<span><b>End Phase:</b> ${esc(previewText(pv, true))}</span></div>` : '';
    return `<div class="midbar${alarm ? ' alarm' : ''}">
      <span class="turn-no">Turn ${s.turn}</span>
      <div class="phases" aria-label="Phase: ${esc(G.PHASE_NAMES[s.phase])}">${phases}</div>
      <div class="mid-msg" aria-live="polite">${msg}</div>
      ${pvLine}
      <div class="mid-acts">${acts}</div>
    </div>`;
  }

  // ---------- tray ----------
  function trayHTML() {
    const s = S(), e = E(), acts = app.actions_now;
    const actor = e.actor(s);
    if (s.winner) return `<div class="tray idle"><div class="t-head"><span class="t-hint">Game over. Undo, or start a new game from the menu.</span></div></div>`;
    if (app.bot && actor === 1) return `<div class="tray idle"><div class="t-head"><span class="t-hint">${esc(S().players[1].name)} is taking its turn.</span></div></div>`;
    if (s.pending) {
      const btns = acts.map((a, i) => `<button class="btn${isObj(a.id) ? '' : ' gold'}" data-act="${i}">${esc(a.label)}</button>`).join('');
      return `<div class="tray prompt" role="group" aria-label="Choice"><div class="t-head"><span class="t-title">${esc(s.pending.prompt)}</span>
        <span class="t-hint">${Object.keys(app.tgt).length ? 'Tap a red-ringed card, or a button.' : ''}</span></div><div class="t-acts">${btns}</div></div>`;
    }
    if (app.sel) {
      const name = app.sel.startsWith('enc') ? 'Encounter' : e.nameOf(s, app.sel);
      let mine = acts.map((a, i) => [a, i]).filter(([a]) => a.source === app.sel);
      if (app.tgtFilter) mine = mine.filter(([a]) => a.target === app.tgtFilter);
      const hasTgt = mine.some(([a]) => a.target);
      const btns = mine.map(([a, i]) => `<button class="btn${a.target ? '' : ' gold'}" data-act="${i}">${esc(a.label)}</button>`).join('');
      return `<div class="tray" role="group" aria-label="Moves for ${esc(name)}"><div class="t-head"><span class="t-title">${esc(name)}</span>
        <span class="t-hint">${hasTgt ? 'Tap a red-ringed target, or pick below.' : mine.length ? 'Pick a move.' : 'No moves right now.'}</span></div>
        <div class="t-acts">${btns}<button class="btn ghost small" data-ui="inspect" aria-label="Look at the card">${ic('eye')} Look</button><button class="btn ghost small" data-ui="deselect">Cancel</button></div></div>`;
    }
    const hint = HINTS[s.phase] || '';
    const any = Object.keys(app.srcCount).length;
    return `<div class="tray idle"><div class="t-head" style="max-width:none"><span class="t-hint">${esc(hint)}${any ? ' Glowing cards have moves.' : ''}</span><span class="t-sugg" hidden></span></div></div>`;
  }

  // ---------- overlays ----------
  function manualCardHTML(sel) {
    const s = S(), o = s.objs[sel];
    if (!o) return '';
    const m = x => esc(JSON.stringify(Object.assign({ type: 'manual' }, x)));
    const b = (x, label) => `<button class="btn small" data-man="${m(x)}">${esc(label)}</button>`;
    let h = '';
    if (o.kind === 'monster') {
      h += b({ op: 'damage', uid: sel, delta: 1 }, '+1 damage') + b({ op: 'damage', uid: sel, delta: -1 }, 'Heal 1') + b({ op: 'killMonster', uid: sel, player: s.active }, 'Defeat (active player gets it)');
    } else {
      if (o.conds) {
        h += b({ op: 'damage', uid: sel, delta: 1 }, '+1 damage') + b({ op: 'damage', uid: sel, delta: -1 }, 'Heal 1') + b({ op: 'armor', uid: sel, delta: -1 }, 'Armor −1') + b({ op: 'armor', uid: sel, delta: 1 }, 'Armor +1');
        CONDS.forEach(c => { h += b({ op: 'cond', uid: sel, name: c }, (o.conds.some(x => x.name === c) ? 'Remove ' : 'Add ') + c); });
      }
      if (o.kind === 'card') ['hand', 'stash', 'exhausted', 'party', 'deck'].forEach(z => { if (E().zoneOf(s, sel) !== z) h += b({ op: 'move', uid: sel, zone: z }, 'Move to ' + z); });
    }
    return `<details class="fix"><summary>${ic('wrench')} Manual fixes for this card</summary><div class="acts">${h}</div></details>`;
  }
  function actsFor(id) {
    return app.actions_now.map((a, i) => [a, i]).filter(([a]) => a.source === id || (S().pending && a.id === id))
      .map(([a, i]) => `<button class="btn${a.target ? '' : ' gold'}" data-act="${i}">${esc(a.label)}</button>`).join('');
  }
  function inspectHTML() {
    const s = S(), e = E(), id = app.inspect;
    if (!id) return '';
    let card = '', info = '';
    if (id.startsWith('enc')) {
      const p = +id.slice(3), P = s.players[p];
      if (!P.encounter) return '';
      const d = app.db.encounters[P.encounter.id];
      card = encFace(d, 'big');
      info = `<h2>${esc(d.name)}</h2><div class="i-meta">${esc(P.name)}'s Encounter · ${esc(d.slot)} · Chapter ${esc(d.chapter)} · ${P.encDeck.length} left in the Encounter deck</div>
        <div class="i-block"><h3>Monsters</h3>${P.encounter.monsters.filter(u => s.objs[u] && !s.objs[u].dead).map(u => { const o = s.objs[u]; return `<p>${esc(o.name)}: ${Math.max(0, e.health(s, u))} of ${o.maxHealth} Health, Reward ${o.reward} loot</p>`; }).join('') || '<p>Cleared</p>'}</div>
        ${d.notes ? `<div class="i-block"><h3>Notes</h3><p>${esc(d.notes)}</p></div>` : ''}
        ${keywordBlock([d.newEncounter, d.endPhase, d.reward, 'New Encounter End Phase Reward'].join(' '))}`;
    } else {
      const o = s.objs[id];
      if (!o) return '';
      if (o.kind === 'monster') {
        const hp = e.health(s, id);
        card = `<div class="mon" style="--mon:140px"><span class="m-face">${ic('skull')}</span></div>`;
        info = `<h2>${esc(o.name)}</h2><div class="i-meta">Monster in ${esc(s.players[o.owner].name)}'s room</div>
          <div class="statline"><span class="s-hp">${ic('drop')} ${Math.max(0, hp)} / ${o.maxHealth} Health</span><span>${ic('chest')} Reward ${o.reward} loot</span></div>`;
      } else {
        const d = e.def(s, id);
        const hc = o.heroic ? e.def(s, o.heroic) : null;
        card = cardFace(hc || d, { uid: hc ? null : id, cls: 'big' });
        const zone = e.zoneOf(s, id) || 'in play';
        info = `<h2>${esc(d.name)}${hc ? ` <span class="i-meta">as ${esc(hc.name)}</span>` : ''}</h2>
          <div class="i-meta">${esc(typeLine(d))} · ${esc(s.players[o.owner].name)}'s ${esc(zone)}</div>`;
        if (o.conds) {
          const st = e.stats(s, id), hp = e.health(s, id), arm = e.armorNow(s, id);
          info += `<div class="i-block"><h3>Now</h3><div class="statline"><span class="s-atk">${ic('dagger')} ${st.attack} Attack</span><span class="s-arm">${ic('shield')} ${arm} / ${st.armorMax} Armor</span><span class="s-hp">${ic('drop')} ${Math.max(0, hp)} / ${st.maxHealth} Health</span>${st.ranged ? '<span>Ranged</span>' : ''}</div>
            ${(o.conds || []).length ? `<p>Conditions: ${o.conds.map(c => esc(c.name)).join(', ')}</p>` : ''}
            ${o.used && (o.used.main || o.used.quick || o.used.reaction) ? `<p class="note">Used this turn: ${[o.used.main && 'Main', o.used.quick && 'Quick', o.used.reaction && 'Reaction'].filter(Boolean).join(', ')}</p>` : ''}
            ${o.entered === s.turn && s.turn > 0 ? '<p class="note">Came in this turn: no Main Action yet.</p>' : ''}</div>`;
          if (hc) info += `<div class="i-block"><h3>Base Hero: ${esc(d.name)}</h3>${fxHTML(d.effects)}</div>`;
          const att = [].concat(o.subclass ? [o.subclass] : [], o.gear || []);
          if (att.length) info += `<div class="i-block"><h3>Attached</h3><div class="attached">${att.map(miniHTML).join('')}</div>
            ${att.map(g => { const gd = e.def(s, g); return `<p><b>${esc(gd.name)}</b> ${fxList(gd.effects).map(([k, v]) => `<b class="k ${kslug(k)}">${esc(k)}:</b> ${esc(v)}`).join(' ')}</p>`; }).join('')}</div>`;
        }
        if (d.notes) info += `<div class="i-block"><h3>Notes</h3><p>${esc(d.notes)}</p></div>`;
        info += `<p class="note">ID ${esc(d.id)} · ${esc(d.status)}</p>`;
      }
      info += keywordBlock(Object.values((o.kind === 'card' && e.def(s, id).effects) || {}).join(' ') + ' ' + (o.kind === 'card' ? typeLine(e.def(s, id)) : '') + ' ' + (o.conds || []).map(c => c.name).join(' ') + (o.heroic ? ' Heroic Class ' + Object.values(e.def(s, o.heroic).effects || {}).join(' ') : ''));
      const a = actsFor(id);
      if (a) info += `<div class="i-acts">${a}</div>`;
      info += manualCardHTML(id);
    }
    return `<div class="scrim" data-ui="closeinspect"><button class="btn icon x-close" data-ui="closeinspect" aria-label="Close">${ic('x')}</button>
      <div class="inspect" role="dialog" aria-modal="true" aria-label="Card details" data-stop="1"><div class="i-card">${card}</div><div class="i-info">${info}</div></div></div>`;
  }
  // Keywords on a card, with their meaning from the rules doc
  function keywordBlock(text) {
    if (!G.keywordsIn) return '';
    const ks = G.keywordsIn(text);
    if (!ks.length) return '';
    return `<div class="i-block kw-list"><h3>Keywords</h3>${ks.map(k => `<p><b>${esc(k)}:</b> ${esc(G.KEYWORDS[k])}</p>`).join('')}</div>`;
  }
  function drawerHTML() {
    const s = S(), d = app.drawer;
    if (!d) return '';
    let title = '', body = '';
    if (d === 'log') {
      title = 'Game log';
      body = `<div class="start-acts" style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn small" data-ui="copylog">Copy log</button><button class="btn small" data-ui="copyreplay">Copy replay (for bug reports)</button></div>
        <p class="note">Seed ${s.seed} · ${esc(s.players[s.first].name)} went first · newest first</p>
        <div class="log">${s.log.slice(-400).reverse().map(l => {
          const c = l.text.startsWith('---') ? 'turn' : l.text.startsWith('[manual]') ? 'man' : (l.p === 0 ? 'p0' : l.p === 1 ? 'p1' : '');
          return `<div class="${c}">${esc(l.text)}</div>`;
        }).join('')}</div>`;
    } else if (d === 'fixes') {
      title = 'Manual fixes';
      const m = x => esc(JSON.stringify(Object.assign({ type: 'manual' }, x)));
      body = '<p class="note">For effects that are not automated yet. To fix a single card, open it (tap it, then Look) and use its Manual fixes.</p>';
      [0, 1].forEach(p => {
        body += `<div class="i-block" style="display:flex;flex-direction:column;gap:6px"><h3>${esc(s.players[p].name)} · ${s.players[p].loot} loot</h3><div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn small" data-man="${m({ op: 'loot', player: p, delta: -1 })}">−1 loot</button><button class="btn small" data-man="${m({ op: 'loot', player: p, delta: 1 })}">+1 loot</button>
          <button class="btn small" data-man="${m({ op: 'draw', player: p })}">Draw a card</button></div></div>`;
      });
    } else if (d.startsWith('pile:')) {
      const [, zone, ps] = d.split(':'), p = +ps, P = s.players[p];
      const list = P[zone] || [];
      title = `${P.name}'s ${{ stash: 'Stash', exhausted: 'Exhausted pile', hand: 'hand' }[zone]} (${list.length})`;
      body = list.length ? `<p class="note">${zone === 'stash' ? 'Face up. Tap a card to look at it or use its Stash Action.' : 'Tap a card to look at it.'}</p><div class="pile-grid">${list.map(u => {
        const dd = E().def(s, u); return dd ? `<button class="${stateCls(u)}" data-sel="${u}" data-pile="1" style="border-radius:10px">${cardFace(dd, { uid: u })}</button>` : '';
      }).join('')}</div>` : '<p class="note">Empty.</p>';
    }
    return `<aside class="drawer" role="dialog" aria-label="${esc(title)}"><div class="d-head"><h2>${esc(title)}</h2><button class="btn icon" data-ui="closedrawer" aria-label="Close">${ic('x')}</button></div><div class="d-body">${body}</div></aside>`;
  }
  // ---------- End Phase preview ----------
  function previewText(pv, short) {
    if (!pv) return '';
    const s = S(), me = s.active;
    const parts = [];
    pv.hits.forEach(h => {
      const who = h.owner === me ? '' : s.players[h.owner].name + "'s ";
      if (h.dies) parts.push(`${who}${h.name} dies`);
      else if (h.took > 0) parts.push(`${who}${h.name} −${h.took} (${h.left} left)${h.conds.length ? ', ' + h.conds.join(' and ') : ''}`);
      else if (h.conds.length) parts.push(`${who}${h.name} ${h.conds.join(' and ')}`);
    });
    pv.loot.forEach((d, q) => { if (d) parts.push(`${q === me ? 'you' : s.players[q].name} ${d > 0 ? '+' : '−'}${Math.abs(d)} loot`); });
    if (pv.wins) parts.push('you win');
    if (pv.stopped) { // a choice comes up mid End Phase, so the rest can't be previewed: say whose and what
      const who = pv.stoppedBy === me ? 'you pick' : pv.stoppedBy === 0 || pv.stoppedBy === 1 ? s.players[pv.stoppedBy].name + ' picks' : 'a choice';
      parts.push(`then ${who}: ${String(pv.stopped).replace(/\.$/, '')}`);
    }
    if (!parts.length) return short ? 'nothing happens' : 'Nothing happens to you at the end of this turn';
    return parts.join(', ');
  }
  function previewNow() {
    const s = S();
    if (!s || s.winner || s.pending || !['precombat', 'combat'].includes(s.phase)) return null;
    if (app.bot && s.active === 1) return null;
    if (app._pvFor === s) return app._pv;
    let pv = null;
    try { pv = E().previewEnd(s); } catch (e) { pv = null; }
    app._pvFor = s; app._pv = pv;
    return pv;
  }
  function confirmHTML() {
    const c = app.confirm;
    if (!c) return '';
    if (c.flee) {
      const s = S(), mons = E().aliveMonsters(s, s.active);
      return `<div class="scrim center"><div class="win-box confirm-box" role="dialog" aria-label="Flee?">
        <h2>Flee this room?</h2>
        <p>You lose ${E().cfg.fleeLoss} loot and get no Rewards from the ${mons.length} monster${mons.length === 1 ? '' : 's'} still alive. Then your next Encounter flips.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center"><button class="btn" data-ui="confirmno">Stay</button><button class="btn blood" data-ui="confirmyes">Flee (−${E().cfg.fleeLoss} loot)</button></div></div></div>`;
    }
    const n = c.idle.length;
    const pv = previewNow();
    return `<div class="scrim center"><div class="win-box confirm-box" role="dialog" aria-label="End turn?">
      <h2>End turn?</h2>
      <p>${n} creature${n === 1 ? '' : 's'} can still attack: ${esc(c.idle.join(', '))}.</p>
      ${pv ? `<p class="pv-line"><b>End Phase, if nobody reacts:</b> ${esc(previewText(pv))}.</p>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center"><button class="btn" data-ui="confirmno">Keep playing</button><button class="btn gold" data-ui="confirmyes">End turn</button></div></div></div>`;
  }
  function winHTML() {
    const s = S();
    if (!s.winner || app.hideWin) return '';
    return `<div class="scrim center"><div class="win-box" role="dialog" aria-label="Game over"><div class="win">${esc(s.players[s.winner.player].name)} wins</div>
      <p>${esc(s.winReason)}. Turn ${s.turn}.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center"><button class="btn gold" data-ui="setup">New game</button><button class="btn" data-ui="undo">Undo last move</button><button class="btn ghost" data-ui="hidewin">See the board</button></div></div></div>`;
  }
  function setupHTML() {
    const cfg = Object.assign(G.defaultConfig(), app.config || {});
    const groups = {};
    G.CONFIG_FLAGS.forEach(f => { (groups[f.group] = groups[f.group] || []).push(f); });
    const saved = store.get('save');
    let h = `<div class="menu"><div class="box"><h1>Greed</h1><div class="tagline">A dungeon-crawl card game · rules ${esc(G.RULES_VERSION)}</div>
      <div class="card-panel">
      <div class="modes" role="radiogroup" aria-label="Mode">
        <label class="mode"><input type="radio" name="mode" value="hotseat" ${app.bot ? '' : 'checked'}><span><b>Hot-seat</b><small>2 players, 1 screen</small></span></label>
        <label class="mode"><input type="radio" name="mode" value="ai" ${app.bot ? 'checked' : ''}><span><b>Play vs AI</b><small>You against the computer</small></span></label>
      </div>
      <div class="grid2">
        <label class="field" for="n0">Player 1<input id="n0" type="text" value="${esc((app.startOpts && app.startOpts.names[0]) || 'Jacob')}"></label>
        <label class="field hotseat-only" for="n1">Player 2<input id="n1" type="text" value="${esc((app.startOpts && !app.bot && app.startOpts.names[1]) || 'Mitch')}"></label>
        <label class="field" for="seed">Seed (same seed, same decks)<input id="seed" type="number" inputmode="numeric" value="${Math.floor(Math.random() * 99999)}"></label>
        <label class="field" for="first">Who goes first<select id="first"><option value="roll">Roll a d6</option><option value="0">Player 1</option><option value="1">Player 2</option></select></label>
      </div>
      <label class="check hotseat-only" for="solo"><input id="solo" type="checkbox" ${app.solo ? 'checked' : ''}> <span>Solo test mode: show both hands, no pass-the-device screen</span></label>
      <div class="start-acts"><button class="btn gold" data-ui="start">Start game</button>${saved && saved.actions ? '<button class="btn" data-ui="resume">Resume last game</button>' : ''}${app.state && !app.state.winner ? '<button class="btn" data-ui="close">Back to game</button>' : ''}</div>
      </div>
      <p class="note">Playtest build. Hot-seat is two players on one screen; Play vs AI puts the computer in Player 2's seat, using the same rules and flags. Decks are random test decks built from the playable cards in the workbook. Data: ${app.db.counts.cards} cards (${app.db.counts.playable} playable), ${app.db.counts.encounters} Encounters.${app.db.warnings.length ? ' Warnings: ' + esc(app.db.warnings.join('; ')) : ''}</p>
      <h2>Rules flags</h2><p>Every default matches the ${esc(G.RULES_VERSION)} doc, except the Proposed 2.4 group (agreed by Jacob and Mitch, not in the doc yet). Settled rulings stay as switches so you can compare. The sim-test group holds balance tests, which are not rules.</p><div class="card-panel" style="gap:4px">`;
    Object.entries(groups).forEach(([g, fl]) => {
      h += `<details ${g !== 'Doc is silent' ? 'open' : ''}><summary>${esc(g)} (${fl.length})</summary>`;
      fl.forEach(f => {
        const v = cfg[f.key];
        const input = typeof f.def === 'boolean' ? `<input type="checkbox" id="f-${f.key}" data-flag="${f.key}" ${v ? 'checked' : ''}>` : typeof f.def === 'string' ? `<input type="text" id="f-${f.key}" data-flag="${f.key}" value="${esc(v || '')}">` : `<input type="number" id="f-${f.key}" data-flag="${f.key}" value="${esc(v)}">`;
        h += `<label class="flag" for="f-${f.key}"><span>${esc(f.label)}</span>${input}${f.note ? `<small>${esc(f.note)}</small>` : ''}</label>`;
      });
      h += '</details>';
    });
    h += `</div><div><button class="btn small" data-ui="resetflags">Reset flags to ${esc(G.RULES_VERSION)} defaults</button></div>
      <h2>Card data</h2><p>To test fresh edits from the Greed workbook, download the Cards, Encounters and Monsters tabs as CSV (File, Download, CSV) and pick all three here. Files are matched by name.</p>
      <input id="csvfiles" type="file" accept=".csv,text/csv" multiple>
      </div></div>`;
    return h;
  }
  // Setup: pick starting Heroes from your deck (Proposed 2.4). Full screen and opaque, so in
  // hot-seat the second player can't see the first player's pick (it's face down until setup ends).
  function pickerHTML() {
    const s = S(), e = E(), pd = s.pending, P = s.players[pd.player];
    const botPick = app.bot && pd.player === 1;
    const cards = botPick ? '' : app.actions_now.map((a, i) => {
      const d = e.def(s, a.id), copies = P.deck.filter(u => s.objs[u].id === d.id).length;
      return `<button class="pick" data-act="${i}" data-zoom="${a.id}" aria-label="${esc(a.label)}">${cardFace(d, { uid: a.id })}<span class="pick-n">${copies > 1 ? copies + ' in deck' : '1 in deck'}</span></button>`;
    }).join('');
    const heroes = P.deck.filter(u => e.def(s, u).type === 'Hero').length;
    return `<div class="picker"><header class="topbar">
        <button class="btn small" data-ui="setup" aria-label="Menu">${ic('menu')}<span class="lbl">Menu</span></button>
        <span class="logo">Greed</span><span class="sp"></span>
        ${hintBtn()}<button class="btn small" data-ui="undo" ${undoSteps() ? '' : 'disabled'} aria-label="Undo">${ic('undo')}<span class="lbl">Undo</span></button>
      </header>
      <div class="pk-body"><h2>${esc(pd.prompt)}</h2>
        <p class="pk-hint">${botPick ? esc(P.name) + ' is picking its starting Hero.' : `It goes into your Party Zone face down and flips when setup ends (its On Play does not trigger). The rest of your deck is shuffled and you draw ${e.cfg.startHand}. Play more Heroes from your hand, 1 per turn, up to ${e.cfg.maxHeroes}. ${heroes} Heroes in your 40-card deck.`}</p>
        <p class="pk-hint zoom-hint">${botPick ? '' : '<span class="hov">Hover a card to read it.</span><span class="tch">Hold a card to read it, tap to pick it.</span>'}</p>
        <p class="pk-hint pk-sugg t-sugg" hidden></p>
        <div class="pk-grid">${cards}</div></div></div>`;
  }
  function soundBtn() {
    if (!G.sfx || !G.sfx.count) return ''; // shows once there are sounds in sfx/
    return `<button class="btn small sound-toggle${G.sfx.on ? ' on' : ''}" data-ui="sound" aria-pressed="${G.sfx.on}" aria-label="Sound ${G.sfx.on ? 'on' : 'off'}">${ic(G.sfx.on ? 'sound' : 'mute')}<span class="lbl">Sound</span></button>`;
  }
  function hintBtn() { return `<button class="btn small hint-toggle${app.hints ? ' on' : ''}" data-ui="hints" aria-pressed="${app.hints}" aria-label="Move hints ${app.hints ? 'on' : 'off'}" title="Move hints: star the best move by the math">${ic('bulb')}<span class="lbl">Hints ${app.hints ? 'on' : 'off'}</span></button>`; }
  function topbarSimple() {
    return `<header class="topbar"><button class="btn small" data-ui="setup" aria-label="Menu">${ic('menu')}<span class="lbl">Menu</span></button>
      <span class="logo">Greed</span><span class="sp"></span></header>`;
  }
  // After the Hero picks, before anyone sees their opening hand: show each player's first
  // Encounter. The rooms flip (and their New Encounter effects run) once the hands are drawn.
  function firstRoom(p) {
    const P = S().players[p];
    return P.encounter ? P.encounter.id : P.encDeck[0];
  }
  function revealHTML() {
    const s = S(), before = !!(s.setup && s.setup.flipped);
    const rooms = [0, 1].map(p => {
      const d = app.db.encounters[firstRoom(p)];
      if (!d) return '';
      const st = s.players[p].stash.map(u => E().nameOf(s, u));
      const did = before ? `<div class="rv-did">${st.length ? 'Stashed: ' + esc(st.join(', ')) : 'Nothing stashed'}</div>` : '';
      return `<div class="rv bio-${bioSlug(d)}" style="--i:${p}"><div class="rv-who">${esc(s.players[p].name)}'s first room</div>
        <div class="rv-card" data-zoom="encid:${esc(d.id)}" aria-label="${esc(s.players[p].name)}'s first Encounter: ${esc(d.name)}">${encFace(d)}</div>${did}</div>`;
    }).join('');
    return `<div class="picker reveal">${topbarSimple()}
      <div class="pk-body"><h2>The dungeon opens</h2>
        <p class="pk-hint">${before ? 'Each player\'s first Encounter flips before the opening hands are drawn, and its New Encounter effect has already happened.' : 'Each player\'s first Encounter. Your room flips face up once both opening hands are drawn, so its New Encounter effect happens after the draw.'}</p>
        <p class="pk-hint zoom-hint"><span class="hov">Hover a room to read it.</span><span class="tch">Hold a room to read it.</span></p>
        <div class="rv-grid">${rooms}</div>
        <div class="pk-acts"><button class="btn gold" data-ui="revealdone">Draw opening hands</button></div></div></div>`;
  }
  // Mulligan (Proposed 2.4): full screen, like the Hero picker. A forced mulligan reveals the hand,
  // so it is shown even when it's the AI's; a mulligan by choice only shows your own hand.
  function mulliganHTML() {
    const s = S(), e = E(), pd = s.pending, P = s.players[pd.player];
    const botTurn = app.bot && pd.player === 1;
    const showHand = !botTurn || pd.ctx.forced;
    const cards = showHand ? P.hand.map(u => `<div class="pick static" data-zoom="${u}">${cardFace(e.def(s, u), { uid: u })}</div>`).join('') : '';
    const btns = botTurn ? '' : app.actions_now.map((a, i) => `<button class="btn${a.id === 'mulligan' && !pd.ctx.forced ? '' : ' gold'}" data-act="${i}">${esc(a.label)}</button>`).join('');
    const bonus = e.cfg.mulliganBonus;
    const why = pd.ctx.forced
      ? `Like Pokemon: a hand with no Heroes is shown to ${esc(s.players[1 - pd.player].name)}, shuffled back into your deck, and you draw ${e.cfg.startHand} new cards. Repeat until you have a Hero.${bonus ? ` ${esc(s.players[1 - pd.player].name)} draws ${bonus} extra card${bonus > 1 ? 's' : ''} for each one${e.cfg.mulliganCancel ? ' (if you both mulligan, only the difference counts)' : ''}.` : ''}`
      : `Your hand has a Hero. Keep it, or shuffle it back and draw ${e.cfg.startHand} new cards, once.${bonus ? ` ${esc(s.players[1 - pd.player].name)} draws ${bonus} extra card${bonus > 1 ? 's' : ''} if you do.` : ''}`;
    return `<div class="picker mull">${topbarSimple()}
      <div class="pk-body"><h2>${botTurn ? esc(P.name) + ': opening hand' : 'Your opening hand'}</h2>
        <p class="pk-hint"><b>${esc(pd.prompt)}</b></p><p class="pk-hint">${why}</p>
        ${btns ? `<div class="pk-acts">${btns}</div>` : `<p class="pk-hint">${esc(P.name)} is deciding...</p>`}
        <div class="pk-grid">${cards}</div></div></div>`;
  }
  function curtainHTML(p) {
    const s = S();
    return `<div class="curtain"><div class="box"><span class="card-back"></span><p>Hand the device to</p><div class="who">${esc(s.players[p].name)}</div>
      <p>${esc(G.PHASE_NAMES[s.phase])}${s.pending ? ': ' + esc(s.pending.prompt) : s.phase === 'reaction' ? ': you are being attacked' : ''}</p>
      <button class="btn gold" data-ui="reveal">I'm ${esc(s.players[p].name)}, show my cards</button></div></div>`;
  }

  // ---------- render ----------
  function saveScroll() {
    const h = $('.hand'), b = $('.board');
    if (h) app.scroll.hand = { p: h.dataset.handp, x: h.scrollLeft };
    if (b) app.scroll.board = b.scrollTop;
  }
  function render() {
    const root = $('#app');
    clearTimeout(app.botTimer);
    if (app.overlay === 'setup' || !app.state) { root.innerHTML = setupHTML(); return; }
    const s = S(), e = E();
    app.actions_now = e.legalActions(s);
    if (app.sel && !isObj(app.sel) && !String(app.sel).startsWith('enc')) app.sel = null;
    computeInteraction();
    const actor = e.actor(s);
    const picking = s.phase === 'setup' && s.pending && s.pending.handler === 'pickStarter';
    if (app.reveal === 'pending' && !picking && !s.winner) { // public: no hand-off needed
      root.innerHTML = revealHTML() + '<div class="preview" hidden></div><div class="peek" hidden></div>'; return;
    }
    if (!app.solo && !app.bot && actor !== null && app.shownActor !== actor && !s.winner) { // vs AI there is only one human: no hand-off
      root.innerHTML = curtainHTML(actor); return;
    }
    if (s.phase === 'setup' && s.pending && s.pending.handler === 'pickStarter') {
      root.innerHTML = pickerHTML() + '<div class="preview" hidden></div><div class="peek" hidden></div>';
      scheduleBot(); scheduleHint(); return;
    }
    if (s.phase === 'setup' && s.pending && s.pending.handler === 'mulligan') {
      root.innerHTML = mulliganHTML() + '<div class="preview" hidden></div><div class="peek" hidden></div>';
      scheduleBot(); return;
    }
    if (!s.winner) app.hideWin = false;
    saveScroll();
    const rects = captureRects();
    const botP = bottomPlayer(), topP = 1 - botP;
    root.innerHTML = `<div class="table">
      <header class="topbar">
        <button class="btn small" data-ui="setup" aria-label="Menu">${ic('menu')}<span class="lbl">Menu</span></button>
        <span class="logo">Greed</span><span class="sp"></span>
        ${soundBtn()}${hintBtn()}<button class="btn small" data-ui="undo" ${undoSteps() ? '' : 'disabled'} aria-label="Undo">${ic('undo')}<span class="lbl">Undo</span></button>
        <button class="btn small" data-ui="drawer" data-d="fixes" aria-label="Manual fixes">${ic('wrench')}<span class="lbl">Fixes</span></button>
        <button class="btn small" data-ui="drawer" data-d="log" aria-label="Game log">${ic('scroll')}<span class="lbl">Log</span></button>
      </header>
      <main class="board">
        <section class="half top bio-${bioOf(topP)}" aria-label="${esc(s.players[topP].name)}">
          <div class="shroud" aria-hidden="true"></div>
          ${plateHTML(topP, true)}
          ${roomHTML(topP)}${partyHTML(topP)}
        </section>
        ${midbarHTML()}
        <section class="half bot bio-${bioOf(botP)}" aria-label="${esc(s.players[botP].name)}">
          <div class="shroud" aria-hidden="true"></div>
          ${partyHTML(botP)}${roomHTML(botP)}${plateHTML(botP, false)}
        </section>
      </main>
      ${trayHTML()}
      ${canSeeHand(handOwner()) ? handHTML(handOwner()) : ''}
    </div>
    <svg id="arrows" aria-hidden="true"></svg><div class="preview" hidden></div><div class="peek" hidden></div>
    ${bannerHTML()}${drawerHTML()}${inspectHTML()}${winHTML()}${confirmHTML()}<div id="fx" aria-hidden="true"></div>`;
    postRender();
    runFx(rects);
    scheduleBot();
  }

  // ---------- "what just happened" banner ----------
  // Shows the other player's turn when control comes back to you (vs AI, or after a hand-off).
  function bannerViewer() {
    if (app.solo) return null;
    if (app.bot) return 0;
    const a = app.shownActor;
    return a === 0 || a === 1 ? a : null;
  }
  const BANNER_RE = / plays | declares | takes \d+ .*damage| dies\.| flips | Flees | springs | is saved with |Counterattack|Reaction Phase: .* skipped|draws \d+ extra/;
  function bannerHTML() {
    const s = S(), v = bannerViewer();
    if (v === null || s.winner || s.phase === 'setup' || s.phase === 'reaction') return ''; // during a Reaction the attack itself is on screen
    if (app.bot && E().actor(s) === 1) return '';
    // their latest turn, from where you last looked (you may have acted in its Reaction Phase)
    const L = s.log, from = app.seen[v] || 0, isTurn = l => /^--- Turn/.test(l.text);
    let t = L.length - 1;
    while (t >= 0 && !(isTurn(L[t]) && L[t].p === 1 - v)) t--;
    if (t < 0) return '';
    let end = t + 1;
    while (end < L.length && !isTurn(L[end])) end++;
    if (from >= end) return '';
    const fresh = L.slice(Math.max(from, t), end);
    const net = s.players.map((P, q) => { let n = 0; fresh.forEach(l => { const m = l.p === q && l.text.match(/ (gains|loses) (\d+) loot/); if (m) n += (m[1] === 'gains' ? 1 : -1) * +m[2]; }); return n; });
    const lines = fresh.filter(l => BANNER_RE.test(l.text)).map(l => l.text.replace(/ Now \d+\.?$/, '')).slice(-7);
    if (!lines.length && from > t) return '';
    const who = s.players[1 - v].name;
    const lootLine = [0, 1].filter(q => net[q]).map(q => `${s.players[q].name} ${net[q] > 0 ? '+' : ''}${net[q]} loot`).join(', ');
    return `<div class="banner" role="status"><div class="bn-head"><b>${esc(who)}'s turn</b>${lootLine ? `<span>${esc(lootLine)}</span>` : ''}<button class="btn small" data-ui="banner">Got it</button></div>
      ${lines.length ? `<ul>${lines.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p>Nothing much happened.</p>'}</div>`;
  }

  // ---------- combat effects and sounds ----------
  // Compares the last screen with this one: damage, blocks, heals and deaths float over the
  // creature (it shakes when hit), loot changes pop on the purse, and each event plays its sound.
  function captureRects() {
    const r = {};
    document.querySelectorAll('[data-unit]').forEach(el => { r[el.dataset.unit] = el.getBoundingClientRect(); });
    return r;
  }
  function floatAt(rect, text, cls, k) {
    const layer = $('#fx');
    if (!layer || !rect || !rect.width) return;
    const d = document.createElement('div');
    d.className = 'fx-float ' + cls; d.textContent = text;
    d.style.left = (rect.left + rect.width / 2) + 'px';
    d.style.top = (rect.top + rect.height * 0.35 + (k || 0) * 22) + 'px';
    layer.appendChild(d);
    setTimeout(() => d.remove(), 1500);
  }
  function runFx(rects) {
    const s = S(), prev = app.fxState;
    app.fxState = s;
    if (!prev || prev === s || prev.seed !== s.seed || s.log.length < prev.log.length) return;
    const e = E(), evs = [];
    const inPlay = (st, u) => { const o = st.objs[u]; if (!o) return false; return o.kind === 'monster' ? !o.dead && (st.players[o.owner].encounter || { monsters: [] }).monsters.includes(u) : !!o.conds && st.players[o.owner].party.includes(u); };
    Object.keys(prev.objs).forEach(u => {
      if (!inPlay(prev, u)) return;
      const po = prev.objs[u], mon = po.kind === 'monster';
      if (!inPlay(s, u)) { floatAt(rects[u], '☠', 'death'); evs.push(mon ? 'monster-death' : 'death'); return; }
      const el = document.querySelector(`[data-unit="${u}"]`);
      const rect = el ? el.getBoundingClientRect() : rects[u];
      const b = e.health(prev, u), a = e.health(s, u);
      const ab = mon ? 0 : e.armorNow(prev, u), aa = mon ? 0 : e.armorNow(s, u);
      let k = 0;
      if (a < b) { floatAt(rect, `−${b - a}`, 'dmg', k++); evs.push('hit'); if (el) { el.classList.add('fx-hit'); } }
      else if (a > b) { floatAt(rect, `+${a - b}`, 'heal', k++); evs.push('heal'); }
      if (aa < ab && s.turn === prev.turn) { floatAt(rect, `Armor −${ab - aa}`, 'block', k++); if (a >= b) evs.push('block'); }
      if (a <= 0 && b > 0 && el) el.classList.add('fx-dying');
    });
    [0, 1].forEach(q => {
      const d = s.players[q].loot - prev.players[q].loot;
      if (!d) return;
      const c = document.querySelector(`[data-plate="${q}"] .coin`);
      floatAt(c && c.getBoundingClientRect(), `${d > 0 ? '+' : '−'}${Math.abs(d)} loot`, d > 0 ? 'gain' : 'loss');
      evs.push(d > 0 ? 'coin' : 'loot-loss');
    });
    if ((s.attacks || []).length > (prev.attacks || []).length && s.turn === prev.turn) {
      evs.push('attack');
      s.attacks.slice((prev.attacks || []).length).forEach(x => { const el = document.querySelector(`[data-unit="${x.uid}"]`); if (el) el.classList.add('fx-lunge'); });
    }
    s.log.slice(prev.log.length).forEach(l => {
      const x = l.text;
      if (/ plays /.test(x)) evs.push('card-play');
      if (/ flips /.test(x)) evs.push('room-flip');
      if (/ Flees /.test(x)) evs.push('flee');
      if (/springs/i.test(x)) evs.push('trap');
      if (/ mulligans /.test(x)) evs.push('shuffle');
      if (/ is saved with /.test(x)) evs.push('save');
      if (/^--- Turn/.test(x)) evs.push('turn');
    });
    if (s.winner && !prev.winner) evs.push('win');
    if (G.sfx) [...new Set(evs)].forEach((n, i) => setTimeout(() => G.sfx.play(n), i * 70));
  }
  function postRender() {
    const b = $('.board');
    if (b && app.scroll.board) b.scrollTop = app.scroll.board;
    const h = $('.hand');
    if (h) {
      const fits = h.querySelector('.hand-track').scrollWidth <= h.clientWidth + 2;
      h.classList.toggle('carousel', !fits);
      if (app.scroll.hand && app.scroll.hand.p === h.dataset.handp) h.scrollLeft = app.scroll.hand.x;
      h.style.scrollBehavior = 'auto';
      if (app.centerSel) { const c = h.querySelector('.hcard.sel'); if (c) h.scrollLeft = c.offsetLeft + c.offsetWidth / 2 - h.clientWidth / 2; app.centerSel = false; }
      h.style.scrollBehavior = '';
      fanHand();
    }
    drawArrows();
    scheduleHint();
  }
  // ---------- move hints ----------
  // Worked out a moment after the screen draws (it plays each move out a few times), then the
  // best move gets a star: its button, the card that makes it, and its target.
  function hintWanted() {
    const s = S();
    if (!app.hints || !s || s.winner || app.overlay) return false;
    const a = E().actor(s);
    if (a === null || a === undefined) return false;
    if (app.bot && a === 1) return false; // never for the AI
    if (s.pending && s.pending.handler === 'mulligan') return false;
    return true;
  }
  function scheduleHint() {
    clearTimeout(app.hintTimer);
    if (!hintWanted()) return;
    if (app.hint && app.hint.state === S()) { applyHint(); return; }
    const want = S();
    app.hintTimer = setTimeout(() => {
      if (S() !== want || !hintWanted()) return;
      let h = null;
      try { h = G.makeHinter(E(), { timeMs: 400 })(want); } catch (e) { console.error(e); }
      if (S() !== want) return;
      app.hint = { state: want, h };
      applyHint();
    }, 90);
  }
  function hintText(h) {
    const s = S(), e = E(), a = h.action;
    const who = a.source && isObj(a.source) ? e.nameOf(s, a.source) + ': ' : '';
    const m = h.margin;
    const why = m === null ? '' : m >= 0.5 ? ` About ${m.toFixed(1)} loot better than the next best move.` : ' A close call with the next best move.';
    return `Suggested: ${who}${a.label}.${why}`;
  }
  function applyHint() {
    const hh = app.hint && app.hint.state === S() ? app.hint.h : null;
    document.querySelectorAll('.hint, .hinted, .hinted-tgt').forEach(el => el.classList.remove('hint', 'hinted', 'hinted-tgt'));
    const sg = $('.t-sugg');
    if (!hh || !app.hints) { if (sg) sg.hidden = true; return; }
    const i = app.actions_now.findIndex(a => G.moveKey(a) === G.moveKey(hh.action));
    if (i < 0) return;
    const a = app.actions_now[i];
    document.querySelectorAll(`[data-act="${i}"]`).forEach(el => el.classList.add('hint'));
    const mark = (id, cls) => {
      if (!id) return;
      const sel = id === 'stash' ? `[data-stashp="${1 - S().active}"]` : `[data-sel="${id}"]`;
      document.querySelectorAll(sel).forEach(el => el.classList.add(cls));
    };
    if (a.source && app.sel !== a.source) {
      mark(a.source, 'hinted');
      // a hinted hand card may sit off the edge of the carousel: bring it into view once per hint
      const hc = document.querySelector(`.hand [data-sel="${a.source}"]`), h = $('.hand');
      if (hc && h && app.hint.scrolled !== app.hint.state) {
        app.hint.scrolled = app.hint.state;
        const x = hc.offsetLeft + hc.offsetWidth / 2 - h.clientWidth / 2;
        if (hc.offsetLeft < h.scrollLeft || hc.offsetLeft + hc.offsetWidth > h.scrollLeft + h.clientWidth) h.scrollTo({ left: x, behavior: 'smooth' });
      }
    }
    if (a.target && (app.sel === a.source || !a.source)) mark(a.target, 'hinted-tgt');
    if (a.type === 'choose' && isObj(a.id)) mark(a.id, 'hinted');
    if (sg) { sg.textContent = hintText(hh); sg.hidden = false; }
    const pb = $('.pk-sugg'); if (pb) { pb.textContent = hintText(hh); pb.hidden = false; }
  }
  // Fan the hand: cards near the centre of the view sit up straight, cards
  // towards the edges tilt and drop, like holding a hand of cards.
  function fanHand() {
    const h = $('.hand');
    if (!h) return;
    const cards = [...h.querySelectorAll('.hcard')];
    const mid = h.scrollLeft + h.clientWidth / 2;
    const w = cards.length ? cards[0].offsetWidth : 1;
    const carousel = h.classList.contains('carousel');
    cards.forEach((c, i) => {
      const center = c.offsetLeft + c.offsetWidth / 2;
      const d = carousel ? (center - mid) / (w * 0.75) : i - (cards.length - 1) / 2;
      const dd = Math.max(-4, Math.min(4, d));
      c.style.setProperty('--rot', (dd * (carousel ? 5 : 4)).toFixed(2) + 'deg');
      c.style.setProperty('--dy', (Math.pow(Math.abs(dd), 1.5) * (carousel ? 7 : 5)).toFixed(1) + 'px');
      c.style.setProperty('--sc', carousel ? (1 - Math.min(0.12, Math.abs(dd) * 0.04)).toFixed(3) : '1');
      c.style.zIndex = carousel ? String(30 - Math.round(Math.abs(d) * 2)) : String(i + 1);
    });
  }
  // Attack arrows: attacker to target for declared attacks (blood) and Counterattacks (gold).
  function drawArrows() {
    const svg = $('#arrows');
    if (!svg || !S()) return;
    const s = S();
    const list = (s.attacks || []).map(x => [x, x.forced ? 'a f' : 'a']).concat((s.counters || []).map(x => [x, 'c']))
      .concat((s.spellHits || []).filter(x => x.src).map(x => [{ uid: x.src, target: x.target }, 'a']));
    if (!list.length) { svg.innerHTML = ''; return; }
    const pt = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r }; };
    let out = '<defs><marker id="ah" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#e0675c"/></marker><marker id="ahc" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#f1d28a"/></marker></defs>';
    list.forEach(([x, cls]) => {
      const a = document.querySelector(`[data-unit="${x.uid}"]`);
      const t = x.target === 'stash' ? document.querySelector(`[data-stashp="${1 - s.objs[x.uid].owner}"]`) : document.querySelector(`[data-unit="${x.target}"]`);
      if (!a || !t) return;
      const p1 = pt(a), p2 = pt(t);
      const dx = p2.x - p1.x, dy = p2.y - p1.y, len = Math.hypot(dx, dy) || 1;
      const sx = p1.x + dx / len * Math.min(p1.r.height / 3, len / 3), sy = p1.y + dy / len * Math.min(p1.r.height / 3, len / 3);
      const ex = p2.x - dx / len * Math.min(p2.r.height / 3, len / 3), ey = p2.y - dy / len * Math.min(p2.r.height / 3, len / 3);
      const cx = (sx + ex) / 2 - dy * 0.15, cy = (sy + ey) / 2 + dx * 0.15;
      out += `<path class="${cls}" d="M${sx.toFixed(1)} ${sy.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}" marker-end="url(#${cls === 'c' ? 'ahc' : 'ah'})"/>`;
    });
    svg.innerHTML = out;
  }
  let rafPending = false;
  function onScrollish() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => { rafPending = false; fanHand(); drawArrows(); });
  }
  // ---------- zoom ----------
  // A big readable copy of a card. Mouse: hover any card (hand cards zoom up out of the hand).
  // Touch: hold a card for a moment; let go to close. A hold never counts as a tap.
  function zoomHTML(id) {
    const s = S();
    if (!id || !s) return '';
    if (id.startsWith('encid:')) { const d = app.db.encounters[id.slice(6)]; return d ? encFace(d, 'big') : ''; }
    if (id.startsWith('enc')) { const P = s.players[+id.slice(3)]; return P && P.encounter ? encFace(app.db.encounters[P.encounter.id], 'big') : ''; }
    if (!isObj(id) || s.objs[id].kind !== 'card') return '';
    const o = s.objs[id], d = E().def(s, id), zone = E().zoneOf(s, id);
    if (zone === 'hand' && !canSeeHand(o.owner)) return '';
    if (zone === 'traps' && !canSeeHand(o.owner)) return '';
    return cardFace(o.heroic ? E().def(s, o.heroic) : d, { uid: o.heroic ? null : id, cls: 'big' });
  }
  const zoomTarget = el => el && el.closest('[data-zoom],[data-sel]');
  const zoomId = t => t.dataset.zoom || t.dataset.sel;
  const mouseLike = () => matchMedia('(hover: hover) and (pointer: fine)').matches;
  function onHover(ev) {
    const pv = $('.preview');
    if (!pv || !mouseLike()) return;
    const t = zoomTarget(ev.target);
    // the gaps between fanned hand cards (and a card lifting off the pointer) keep the hand zoom open
    if (!t && pv.classList.contains('from-hand') && ev.target.closest && ev.target.closest('.hand-wrap')) return;
    if (!t || t.closest('.drawer, .scrim')) { pv.hidden = true; return; }
    const html = zoomHTML(zoomId(t));
    if (!html) { pv.hidden = true; return; }
    const hand = !!t.dataset.hand;
    pv.innerHTML = html; pv.hidden = false; pv.classList.toggle('from-hand', hand);
    const r = t.getBoundingClientRect(), W = pv.offsetWidth, H = pv.offsetHeight;
    let x, y;
    if (hand) { // straight up out of the hand, centred on the card
      x = r.left + r.width / 2 - W / 2; y = r.top - H - 28; // clears the small hover lift
      if (y < 8) y = 8;
    } else {
      x = r.right + 12; if (x + W > innerWidth - 8) x = r.left - W - 12;
      y = r.top + r.height / 2 - H / 2;
    }
    x = Math.max(8, Math.min(innerWidth - W - 8, x));
    y = Math.max(8, Math.min(innerHeight - H - 8, y));
    pv.style.left = x + 'px'; pv.style.top = y + 'px';
  }
  const press = { timer: null, x: 0, y: 0, shown: false, swallow: false };
  function peekShow(html) {
    const pk = $('.peek');
    if (!pk) return;
    pk.innerHTML = `<div class="pk-card">${html}</div><div class="pk-note">Let go to close</div>`; pk.hidden = false;
    press.shown = true;
    if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { /* not allowed */ } }
  }
  function peekHide() { const pk = $('.peek'); if (pk) pk.hidden = true; press.shown = false; }
  function onPointerDown(ev) {
    if (ev.pointerType === 'mouse') return;
    const t = zoomTarget(ev.target);
    clearTimeout(press.timer); press.swallow = false;
    if (!t || t.closest('.drawer .d-head')) return;
    const id = zoomId(t);
    press.x = ev.clientX; press.y = ev.clientY;
    press.timer = setTimeout(() => { const html = zoomHTML(id); if (html) { peekShow(html); press.swallow = true; } }, 380);
  }
  function onPointerMove(ev) {
    if (!press.timer || press.shown) return;
    if (Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > 10) { clearTimeout(press.timer); press.timer = null; } // scrolling, not holding
  }
  function onPointerUp() {
    clearTimeout(press.timer); press.timer = null;
    if (press.shown) peekHide();
    if (press.swallow) setTimeout(() => { press.swallow = false; }, 450); // the click that follows a hold is not a tap
  }

  function scheduleBot() {
    clearTimeout(app.botTimer);
    const s = S();
    if (!app.bot || s.winner || E().actor(s) !== 1) return;
    app.botTimer = setTimeout(() => {
      if (!app.ai || app.ai.engine !== E() || app.ai.level !== app.botType) {
        // timeMs caps how long the AI thinks per move, so slow phones stay responsive
        app.ai = { engine: E(), level: app.botType, fn: G.makeAI(E(), app.botType, { seed: (S().seed ^ 0x5bd1e995) >>> 0, timeMs: 600 }) };
      }
      const a = app.ai.fn(S());
      if (a) act(a);
    }, 450);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); flash('Copied.'); }
    catch (e) { const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;inset:20%;z-index:99'; document.body.appendChild(ta); ta.select(); flash('Select all and copy the text box.'); setTimeout(() => ta.remove(), 15000); }
  }
  function readFlags() {
    const cfg = Object.assign(G.defaultConfig(), app.config || {});
    document.querySelectorAll('[data-flag]').forEach(el => { const k = el.dataset.flag; cfg[k] = el.type === 'checkbox' ? el.checked : el.type === 'text' ? el.value : Number(el.value); });
    return cfg;
  }

  // ---------- events ----------
  function selectCard(id, fromPile) {
    const s = S();
    // aiming: tapping a red-ringed target fires the move
    if (app.tgt[id]) {
      const list = app.tgt[id];
      if (list.length === 1) { act(app.actions_now[list[0]]); return; }
      app.tgtFilter = id; render(); return;
    }
    if (fromPile || !app.srcCount[id] || s.pending) { app.inspect = id; app.drawer = fromPile ? null : app.drawer; render(); return; }
    if (app.sel === id) { app.inspect = id; render(); return; }
    app.sel = id; app.tgtFilter = null; app.centerSel = true; render();
  }
  function onClick(ev) {
    if (press.swallow) { press.swallow = false; ev.preventDefault(); ev.stopPropagation(); return; }
    const t = ev.target.closest('[data-act],[data-sel],[data-ui],[data-man]');
    if (!t) return;
    if (t.dataset.ui === 'closeinspect' && ev.target.closest('[data-stop]') && !ev.target.closest('.x-close')) return; // clicks inside the dialog
    if (t.dataset.act !== undefined) { tryAct(app.actions_now[+t.dataset.act]); return; }
    if (t.dataset.man) { const a = JSON.parse(t.dataset.man); a.by = E().actor(S()); act(a); return; }
    if (t.dataset.sel) {
      if (t.closest('.scrim')) { app.inspect = t.dataset.sel; render(); return; } // attached card inside the inspector
      selectCard(t.dataset.sel, !!t.dataset.pile); return;
    }
    const u = t.dataset.ui;
    if (u === 'start') {
      app.config = readFlags();
      app.bot = (document.querySelector('input[name=mode]:checked') || {}).value === 'ai';
      app.botType = aiLevel();
      app.solo = !app.bot && $('#solo').checked; // vs AI never shows the AI's hand
      store.set('mode', { bot: app.bot, botType: app.botType });
      const f = $('#first').value;
      newGame({ seed: +$('#seed').value || 1, names: [$('#n0').value || 'Player 1', app.bot ? aiName() : ($('#n1').value || 'Player 2')], first: f === 'roll' ? undefined : +f });
    }
    if (u === 'resume') replay(store.get('save'));
    if (u === 'close') { app.config = readFlags(); app.overlay = null; render(); }
    if (u === 'setup') { app.overlay = 'setup'; render(); }
    if (u === 'resetflags') { app.config = G.defaultConfig(); render(); }
    if (u === 'undo') undo();
    if (u === 'confirmyes') { const a = app.confirm && app.confirm.action; app.confirm = null; act(a); }
    if (u === 'confirmno') { app.confirm = null; render(); }
    if (u === 'reveal') { app.shownActor = E().actor(S()); render(); }
    if (u === 'revealdone') { app.reveal = 'done'; render(); }
    if (u === 'sound') { G.sfx.on = !G.sfx.on; store.set('sound', G.sfx.on); render(); }
    if (u === 'banner') { app.banner = null; app.seen[bannerViewer()] = S().log.length; render(); }
    if (u === 'hints') { app.hints = !app.hints; store.set('hints', app.hints); if (!app.hints) app.hint = null; render(); }
    if (u === 'deselect') { clearSel(); render(); }
    if (u === 'inspect') { app.inspect = app.sel; render(); }
    if (u === 'closeinspect') { app.inspect = null; render(); }
    if (u === 'drawer') { app.drawer = app.drawer === t.dataset.d ? null : t.dataset.d; render(); }
    if (u === 'closedrawer') { app.drawer = null; render(); }
    if (u === 'hidewin') { app.hideWin = true; render(); }
    if (u === 'pile') {
      const p = +t.dataset.p;
      if (t.dataset.zone === 'stash' && app.tgt.stash && p !== S().active) { selectCard('stash'); return; }
      const d = `pile:${t.dataset.zone}:${p}`;
      app.drawer = app.drawer === d ? null : d; render();
    }
    if (u === 'copylog') copy(S().log.map(l => (l.text.startsWith('---') ? '\n' : '') + l.text).join('\n'));
    if (u === 'copyreplay') copy(JSON.stringify({ greedReplay: 1, rules: G.RULES_VERSION, startOpts: app.startOpts, config: app.config, actions: app.actions }));
  }
  function onKey(ev) {
    if (ev.key !== 'Escape' || !app.state || app.overlay) return;
    if (app.confirm) { app.confirm = null; render(); return; }
    if (app.inspect) app.inspect = null; else if (app.drawer) app.drawer = null; else if (app.sel) clearSel(); else return;
    render();
  }
  async function onChange(ev) {
    if (ev.target.id !== 'csvfiles') return;
    const t = Object.assign({}, app.texts);
    for (const f of ev.target.files) {
      const n = f.name.toLowerCase(), txt = await f.text();
      if (n.includes('monster')) t.monsters = txt; else if (n.includes('encounter')) t.encounters = txt; else if (n.includes('card')) t.cards = txt;
    }
    try { useTexts(t); flash('Card data loaded.'); } catch (e) { flash('Could not read those files: ' + e.message); }
    render();
  }

  G.startUI = async function () {
    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    document.addEventListener('keydown', onKey);
    document.addEventListener('scroll', onScrollish, true);
    document.addEventListener('mouseover', onHover);
    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerUp);
    document.addEventListener('contextmenu', ev => { if (press.shown || (ev.target.closest && zoomTarget(ev.target) && !mouseLike())) ev.preventDefault(); });
    window.addEventListener('resize', () => { if (app.state && !app.overlay) render(); });
    if (G.sfx) { G.sfx.on = store.get('sound') !== false; G.sfx.load().then(() => { if (G.sfx.count && app.state && !app.overlay) render(); }); }
    try { useTexts(await loadTexts()); }
    catch (e) { $('#app').innerHTML = `<div class="menu"><div class="box"><h1>Greed</h1><p>Could not load card data (${esc(e.message)}). Open the built dist/index.html, or serve this folder with a local web server.</p></div></div>`; return; }
    app.config = G.defaultConfig();
    app.hints = store.get('hints') !== false;
    const m = store.get('mode'); if (m) { app.bot = !!m.bot; app.botType = aiLevel(m.botType); }
    const hot = globalThis.claude && globalThis.claude.hot;
    if (hot && hot.snapshot) hot.snapshot(() => ({ save: app.state ? { startOpts: app.startOpts, actions: app.actions, config: app.config, solo: app.solo, bot: app.bot, botType: app.botType } : null }));
    const boot = data => { if (data && data.save && data.save.actions) replay(data.save); else render(); };
    if (hot && hot.ready) hot.ready(boot); else boot((hot && hot.data) || {});
  };
  G._app = app;
  G._ui = { render, act }; // for tests
})(globalThis.Greed = globalThis.Greed || {});
