// Greed UI: renders the engine state and turns clicks into actions.
// It never changes the state itself; every change goes through engine.apply.
(function (G) {
  const $ = sel => document.querySelector(sel);
  const esc = t => String(t === null || t === undefined ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem('greed.' + k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('greed.' + k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } },
  };
  const CONDS = ['Slowed', 'Disarmed', 'Feared', 'Charmed', 'Poisoned'];

  const app = {
    texts: null, db: null, engine: null, state: null, history: [], actions: [], startOpts: null,
    config: null, solo: true, bot: false, sel: null, shownActor: null, overlay: 'setup', botTimer: null,
  };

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
    app.history = []; app.actions = []; app.sel = null; app.shownActor = null;
    app.overlay = null;
    save(); render();
  }
  function act(a) {
    try {
      app.history.push(app.state);
      if (app.history.length > 300) app.history.shift();
      app.state = app.engine.apply(app.state, a);
      app.actions.push(a);
      if (a.type !== 'manual') app.sel = keepSel();
    } catch (e) {
      app.history.pop();
      console.error(e);
      flash('That move is not allowed right now: ' + e.message);
    }
    save(); render();
  }
  function keepSel() { // keep the selected card if it still has something to do
    if (!app.sel) return null;
    const acts = app.engine.legalActions(app.state);
    return acts.some(x => x.source === app.sel) || app.state.objs[app.sel] ? app.sel : null;
  }
  function undo() {
    if (!app.history.length) return;
    app.state = app.history.pop(); app.actions.pop(); app.sel = null; app.shownActor = app.engine.actor(app.state);
    save(); render();
  }
  function save() {
    if (!app.state) return;
    store.set('save', { startOpts: app.startOpts, actions: app.actions, config: app.config, solo: app.solo, bot: app.bot, botType: app.botType });
  }
  function replay(saved) {
    app.config = saved.config || G.defaultConfig();
    app.solo = saved.solo !== false; app.bot = !!saved.bot; app.botType = saved.botType || 'test';
    app.engine = G.createEngine(app.db, app.config);
    app.startOpts = saved.startOpts;
    app.history = []; app.sel = null;
    let s = app.engine.newGame(saved.startOpts);
    const done = [];
    for (const a of saved.actions || []) {
      try { app.history.push(s); s = app.engine.apply(s, a); done.push(a); } catch (e) { app.history.pop(); break; }
    }
    app.state = s; app.actions = done; app.overlay = null; app.shownActor = app.engine.actor(s);
    render();
  }
  function flash(msg) { const el = $('#flash'); if (!el) return; el.textContent = msg; el.hidden = false; setTimeout(() => { el.hidden = true; }, 3500); }

  // ---------- art ----------
  // Art is keyed by card or Encounter ID: art/<id>.png. The built single file
  // embeds whatever is in art/ (see build.py); missing art shows a placeholder.
  G.artMissing = G.artMissing || {};
  G.artMiss = function (img, id) { G.artMissing[id] = true; img.remove(); };
  let artMap = null;
  function artSrc(id) {
    if (artMap === null) { const el = document.getElementById('art-map'); artMap = el ? JSON.parse(el.textContent) : false; }
    if (artMap) return artMap[id] || null;
    return G.artMissing[id] ? null : 'art/' + id + '.png';
  }
  function initials(name) { return String(name).split(/[\s,'-]+/).filter(w => w && /[A-Za-z]/.test(w[0]) && !/^(of|the|and)$/i.test(w)).slice(0, 2).map(w => w[0].toUpperCase()).join(''); }
  function artHTML(id, name, kind, big) {
    const src = artSrc(id);
    return `<div class="art art-${kind}${big ? ' big' : ''}" aria-hidden="true"><span>${esc(initials(name))}</span>${src ? `<img src="${src}" alt="" loading="lazy" onerror="Greed.artMiss(this,'${esc(id)}')">` : ''}</div>`;
  }

  // ---------- rendering helpers ----------
  const E = () => app.engine, S = () => app.state;
  function viewer() { return app.solo ? null : E().actor(S()); }
  function canSeeHand(p) { if (app.solo) return true; if (app.bot && p === 1) return false; return viewer() === p || (app.bot && p === 0); }
  function typeLine(d) {
    const bits = [d.type];
    if (d.subtype) bits.push(d.subtype);
    if (d.cls && d.cls !== 'Neutral') bits.push(d.cls);
    if (d.tribe) bits.push(d.tribe);
    if (d.tags && d.tags.length && d.type === 'Item') bits.push(d.tags.join(', '));
    return bits.join(' · ');
  }
  function sources() { const m = {}; app.actions_now.forEach(a => { if (a.source) m[a.source] = (m[a.source] || 0) + 1; }); return m; }
  function cardHTML(uid, where) {
    const s = S(), e = E(), o = s.objs[uid], d = e.def(s, uid);
    if (!o || !d) return '';
    const src = app.srcCount[uid] || 0;
    const cls = ['card', 't-' + d.type.toLowerCase().replace(/\s+/g, '-')];
    if (src) cls.push('can');
    if (app.sel === uid) cls.push('sel');
    const kind = d.type.toLowerCase().replace(/\s+/g, '-');
    const artId = o.heroic ? e.def(s, o.heroic).id : d.id;
    const art = artHTML(artId, o.heroic ? e.def(s, o.heroic).name : d.name, kind);
    let body = `${art}<div class="nm">${esc(d.name)}</div><div class="ty">${esc(typeLine(d))}</div>`;
    const costShown = d.type === 'Hero' ? (d.cost === null ? null : d.cost) : d.cost;
    if (costShown !== null && costShown !== undefined && where !== 'party') body += `<div class="cost">${costShown}</div>`;
    if (where === 'party') {
      const st = e.stats(s, uid), hp = e.health(s, uid), max = st.maxHealth;
      if (o.heroic) body = `${art}<div class="nm">${esc(d.name)}</div><div class="ty">as ${esc(e.def(s, o.heroic).name)}</div>`;
      body += `<div class="st"><span>HP ${Math.max(0, hp)}/${max}</span><span>ATK ${st.attack}</span><span>ARM ${e.armorNow(s, uid)}/${st.armorMax}</span>${st.ranged ? '<span>Ranged</span>' : ''}</div>`;
      body += `<div class="hp${hp / max < .35 ? ' low' : ''}"><i style="width:${Math.max(0, Math.min(100, 100 * hp / max))}%"></i></div>`;
      const chips = [];
      (o.conds || []).forEach(c => chips.push(`<span class="chip cond">${esc(c.name)}</span>`));
      (o.gear || []).forEach(g => chips.push(`<span class="chip gear">${esc(e.nameOf(s, g))}</span>`));
      if (o.subclass) chips.push(`<span class="chip sub">${esc(e.nameOf(s, o.subclass))}</span>`);
      if (o.entered === s.turn) chips.push('<span class="chip">New</span>');
      const used = o.used || {};
      if (used.main || used.quick || used.reaction) chips.push(`<span class="chip">Used ${[used.main && 'Main', used.quick && 'Quick', used.reaction && 'Reaction'].filter(Boolean).join(', ')}</span>`);
      if (chips.length) body += `<div class="chips">${chips.join('')}</div>`;
      if (hp <= 0) cls.push('dead');
    }
    return `<button class="${cls.join(' ')}" data-sel="${uid}" aria-pressed="${app.sel === uid}">${body}</button>`;
  }
  function monsterHTML(uid) {
    const s = S(), e = E(), o = s.objs[uid];
    if (!o || o.dead) return '';
    const hp = e.health(s, uid), max = o.maxHealth;
    const cls = ['card', 'mon'];
    if (hp <= 0) cls.push('dead');
    if (app.sel === uid) cls.push('sel');
    return `<button class="${cls.join(' ')}" data-sel="${uid}"><div class="nm">${esc(o.name)}</div><div class="st"><span>HP ${Math.max(0, hp)}/${max}</span>${o.reward ? `<span>${o.reward} loot</span>` : ''}</div><div class="hp${hp / max < .35 ? ' low' : ''}"><i style="width:${Math.max(0, 100 * hp / max)}%"></i></div>${hp <= 0 ? '<div class="ty">Defeated, Reward at End Phase</div>' : ''}</button>`;
  }
  function sideHTML(p) {
    const s = S(), e = E(), P = s.players[p];
    const active = s.active === p;
    const enc = P.encounter ? app.db.encounters[P.encounter.id] : null;
    let h = `<section class="side${active ? ' active' : ''}" aria-label="${esc(P.name)}">`;
    h += `<div class="side-head"><span class="who">${esc(P.name)}</span>`;
    h += `<span class="loot"><span class="n">${P.loot}</span><span class="track" title="${P.loot} of ${e.cfg.winLoot} loot"><i style="width:${Math.min(100, 100 * P.loot / e.cfg.winLoot)}%"></i></span></span>`;
    h += `<span class="counts">Deck ${P.deck.length} · Hand ${P.hand.length} · Stash ${P.stash.length} · Exhausted ${P.exhausted.length} · Encounters left ${P.encDeck.length}</span>`;
    if (P.heroesReward) h += '<span class="pill now">The Heroes\' Reward</span>';
    if (active) h += `<span class="pill now">${G.PHASE_NAMES[s.phase]}</span>`;
    h += '</div>';
    // encounter
    h += '<div><div class="zone-l">Encounter</div><div class="enc">';
    if (enc) {
      h += `<button class="enc-card${app.sel === 'enc' + p ? ' sel' : ''}" data-sel="enc${p}">${artHTML(enc.id, enc.name, 'enc')}<div class="nm">${esc(enc.name)}</div><div class="ty">${esc(enc.slot)} · Chapter ${enc.chapter}${P.encounter.noFlee ? ' · No Flee' : ''}</div><p><b>End Phase:</b> ${esc(enc.endPhase)}</p>${P.encounter.revealed ? `<p><b>Next:</b> ${esc(app.db.encounters[P.encounter.revealed].name)}</p>` : ''}</button>`;
      h += `<div class="mons">${P.encounter.monsters.map(monsterHTML).join('') || '<span class="note">Room cleared. Next Dungeon Update flips the next card.</span>'}</div>`;
    } else h += '<span class="note">No Encounter.</span>';
    h += '</div></div>';
    // party
    h += `<div><div class="zone-l">Party Zone</div><div class="row">${P.party.map(u => cardHTML(u, 'party')).join('') || '<span class="note">Empty</span>'}</div></div>`;
    if (P.traps.length) h += `<div><div class="zone-l">Traps (face down)</div><div class="row">${P.traps.map(u => canSeeHand(p) ? cardHTML(u, 'trap') : '<div class="card back"></div>').join('')}</div></div>`;
    // hand
    h += `<div><div class="zone-l">Hand</div><div class="row">`;
    if (canSeeHand(p)) h += P.hand.map(u => cardHTML(u, 'hand')).join('') || '<span class="note">Empty</span>';
    else h += P.hand.map(() => '<div class="card back" aria-label="Hidden card"></div>').join('') || '<span class="note">Empty</span>';
    h += '</div></div>';
    if (P.stash.length) h += `<div><div class="zone-l">Stash (face up)</div><div class="row">${P.stash.map(u => cardHTML(u, 'stash')).join('')}</div></div>`;
    if (P.exhausted.length) h += `<details><summary class="zone-l">Exhausted (${P.exhausted.length})</summary><div class="row wrapit">${P.exhausted.map(u => cardHTML(u, 'exhausted')).join('')}</div></details>`;
    h += '</section>';
    return h;
  }
  function detailHTML() {
    const s = S(), e = E(), sel = app.sel;
    if (!sel) return '';
    if (sel.startsWith('enc')) {
      const p = +sel.slice(3), P = s.players[p];
      if (!P.encounter) return '';
      const d = app.db.encounters[P.encounter.id];
      return `<div class="detail">${artHTML(d.id, d.name, 'enc', true)}<div class="name">${esc(d.name)}</div><div class="note">${esc(d.slot)} · Chapter ${d.chapter} · ${esc(P.name)}'s</div>
        <div><span class="lbl">New Encounter:</span> ${esc(d.newEncounter)}</div><div><span class="lbl">Monsters:</span> ${esc(d.monstersText)}</div>
        <div><span class="lbl">End Phase:</span> ${esc(d.endPhase)}</div><div><span class="lbl">Reward:</span> ${esc(d.reward)}</div>${d.notes ? `<div class="note">${esc(d.notes)}</div>` : ''}</div>`;
    }
    const o = s.objs[sel];
    if (!o) return '';
    if (o.kind === 'monster') return `<div class="detail"><div class="name">${esc(o.name)}</div><div>HP ${Math.max(0, e.health(s, sel))}/${o.maxHealth} · Reward ${o.reward} loot</div></div>`;
    const d = e.def(s, sel);
    let h = `<div class="detail">${artHTML(d.id, d.name, d.type.toLowerCase().replace(/\s+/g, '-'), true)}<div class="name">${esc(d.name)}</div><div class="note">${esc(typeLine(d))}${d.cost !== null && d.cost !== undefined ? ' · Cost ' + d.cost : ''}${d.playAs ? ' · ' + esc(d.playAs) : ''}</div>`;
    if (d.health !== null && d.health !== undefined) h += `<div>${d.health} Health, ${d.attack || 0}/${d.armor || 0}</div>`;
    else if (d.attack || d.armor) h += `<div>${d.attack ? '+' + d.attack + ' Attack ' : ''}${d.armor ? '+' + d.armor + ' Armor' : ''}</div>`;
    Object.entries(d.effects || {}).forEach(([k, v]) => { h += `<div><span class="lbl">${esc(k)}:</span> ${esc(v)}</div>`; });
    if (o.heroic) { const hc = e.def(s, o.heroic); h += `<div class="note">Heroic Class: ${esc(hc.name)} (${hc.health} Health, ${hc.attack}/${hc.armor})</div>`; Object.entries(hc.effects).forEach(([k, v]) => { h += `<div><span class="lbl">${esc(k)}:</span> ${esc(v)}</div>`; }); }
    if (o.subclass) { const sc = e.def(s, o.subclass); Object.entries(sc.effects).forEach(([k, v]) => { h += `<div><span class="lbl">${esc(sc.name)} ${esc(k)}:</span> ${esc(v)}</div>`; }); }
    (o.gear || []).forEach(g => { const gd = e.def(s, g); Object.entries(gd.effects).forEach(([k, v]) => { h += `<div><span class="lbl">${esc(gd.name)} ${esc(k)}:</span> ${esc(v)}</div>`; }); });
    if (d.notes) h += `<div class="note">${esc(d.notes)}</div>`;
    h += `<div class="note">ID ${esc(d.id)} · ${esc(d.status)} · ${esc(e.zoneOf(s, sel) || 'in play')}</div></div>`;
    return h;
  }
  function manualHTML() {
    const s = S(), sel = app.sel, o = sel && s.objs[sel];
    const m = x => esc(JSON.stringify(Object.assign({ type: 'manual' }, x)));
    let h = '<details class="manual"><summary>Manual fixes (for effects not automated yet)</summary><div class="acts">';
    [0, 1].forEach(p => {
      h += `<button class="btn small" data-man="${m({ op: 'loot', player: p, delta: -1 })}">${esc(s.players[p].name)} −1 loot</button>`;
      h += `<button class="btn small" data-man="${m({ op: 'loot', player: p, delta: 1 })}">+1</button>`;
      h += `<button class="btn small" data-man="${m({ op: 'draw', player: p })}">Draw</button>`;
    });
    if (o && o.kind === 'monster') {
      h += `<button class="btn small" data-man="${m({ op: 'damage', uid: sel, delta: 1 })}">${esc(o.name)} +1 damage</button>`;
      h += `<button class="btn small" data-man="${m({ op: 'damage', uid: sel, delta: -1 })}">Heal 1</button>`;
      h += `<button class="btn small" data-man="${m({ op: 'killMonster', uid: sel, player: s.active })}">Defeat (active player)</button>`;
    } else if (o) {
      const name = esc(E().nameOf(s, sel));
      if (o.conds) {
        h += `<button class="btn small" data-man="${m({ op: 'damage', uid: sel, delta: 1 })}">${name} +1 damage</button>`;
        h += `<button class="btn small" data-man="${m({ op: 'damage', uid: sel, delta: -1 })}">Heal 1</button>`;
        h += `<button class="btn small" data-man="${m({ op: 'armor', uid: sel, delta: -1 })}">Armor −1</button>`;
        h += `<button class="btn small" data-man="${m({ op: 'armor', uid: sel, delta: 1 })}">Armor +1</button>`;
        CONDS.forEach(c => { h += `<button class="btn small" data-man="${m({ op: 'cond', uid: sel, name: c })}">${o.conds.some(x => x.name === c) ? 'Remove' : 'Add'} ${c}</button>`; });
      }
      if (o.kind === 'card') ['hand', 'stash', 'exhausted', 'party', 'deck'].forEach(z => {
        if (E().zoneOf(s, sel) !== z) h += `<button class="btn small" data-man="${m({ op: 'move', uid: sel, zone: z })}">Move to ${z}</button>`;
      });
    }
    h += '</div></details>';
    return h;
  }
  function dockHTML() {
    const s = S(), e = E();
    if (s.winner) {
      return `<div class="win">${esc(s.players[s.winner.player].name)} wins</div><p>${esc(s.winReason)}. Turn ${s.turn}.</p>
        <div class="acts"><button class="btn primary" data-ui="setup">New game</button><button class="btn" data-ui="undo">Undo last move</button></div>`;
    }
    const actor = e.actor(s);
    const botTurn = app.bot && actor === 1;
    let h = `<h3>${esc(s.players[actor].name)} to act · ${G.PHASE_NAMES[s.phase]}</h3>`;
    if (botTurn) return h + '<p class="note">The bot is thinking...</p>';
    const acts = app.actions_now;
    h += declaredHTML();
    if (s.pending) {
      h += `<div class="prompt"><p>${esc(s.pending.prompt)}</p><div class="acts">${acts.map((a, i) => `<button class="btn" data-act="${i}">${esc(a.label)}</button>`).join('')}</div></div>`;
    } else {
      const global = acts.map((a, i) => [a, i]).filter(([a]) => !a.source);
      const mine = app.sel ? acts.map((a, i) => [a, i]).filter(([a]) => a.source === app.sel) : [];
      const hint = { draw: 'Draw Phase: you may stash or exhaust a card first, then draw.', dungeon: 'Monsters are still alive. Stay and fight, or Flee to flip the next Encounter.',
        precombat: 'Play cards (1 of each type from hand), equip Gear, then attack or skip combat.', combat: 'Declare more attacks or finish. Damage lands after Reactions.',
        reaction: 'Counterattack the attackers, spring Traps, or pass. Then all damage resolves at once.' }[s.phase];
      if (hint) h += `<p class="note">${hint} Tap a highlighted card to see its moves.</p>`;
      if (mine.length) h += `<div class="acts">${mine.map(([a, i]) => `<button class="btn" data-act="${i}">${esc(a.label)}</button>`).join('')}</div>`;
      h += `<div class="acts">${global.map(([a, i]) => `<button class="btn primary" data-act="${i}">${esc(a.label)}</button>`).join('')}</div>`;
    }
    h += detailHTML();
    h += manualHTML();
    return h;
  }
  // Declared attacks and Counterattacks, so the defender can see what is coming before reacting
  function declaredHTML() {
    const s = S(), e = E();
    const line = (x, tag) => {
      const tgt = x.target === 'stash' ? `${esc(s.players[1 - s.objs[x.uid].owner].name)}'s Stash` : esc(e.nameOf(s, x.target));
      return `<li>${tag ? '<b>' + tag + '</b> ' : ''}${esc(e.nameOf(s, x.uid))} (ATK ${e.stats(s, x.uid).attack}) → ${tgt}</li>`;
    };
    const rows = (s.attacks || []).map(x => line(x, x.forced ? 'Forced' : '')).concat((s.counters || []).map(x => line(x, 'Counter')));
    if (!rows.length) return '';
    return `<div class="declared"><div class="zone-l">Declared this turn</div><ul>${rows.join('')}</ul></div>`;
  }
  function logHTML() {
    const s = S();
    const lines = s.log.slice(-400).reverse();
    return lines.map(l => {
      const c = l.text.startsWith('---') ? 'turn' : l.text.startsWith('[manual]') ? 'man' : (l.p === 0 ? 'p0' : l.p === 1 ? 'p1' : '');
      return `<div class="${c}">${esc(l.text)}</div>`;
    }).join('');
  }
  function setupHTML() {
    const cfg = app.config || G.defaultConfig();
    const groups = {};
    G.CONFIG_FLAGS.forEach(f => { (groups[f.group] = groups[f.group] || []).push(f); });
    const saved = store.get('save');
    let h = `<div class="overlay"><div class="box"><h1>Greed</h1>
      <p>Hot-seat playtest build, rules ${G.RULES_VERSION}. Two players, one screen. Decks are random test decks built from the playable cards in the workbook.</p>
      <p class="note">Data: ${app.db.counts.cards} cards (${app.db.counts.playable} playable), ${app.db.counts.encounters} Encounters.${app.db.warnings.length ? ' Warnings: ' + esc(app.db.warnings.join('; ')) : ''}</p>
      <div class="grid2">
        <label class="field" for="n0">Player 1<input id="n0" type="text" value="${esc((app.startOpts && app.startOpts.names[0]) || 'Jacob')}"></label>
        <label class="field" for="n1">Player 2<input id="n1" type="text" value="${esc((app.startOpts && app.startOpts.names[1]) || 'Mitch')}"></label>
        <label class="field" for="seed">Seed (same seed, same decks)<input id="seed" type="number" value="${Math.floor(Math.random() * 99999)}"></label>
        <label class="field" for="first">Who goes first<select id="first"><option value="roll">Roll a d6</option><option value="0">Player 1</option><option value="1">Player 2</option></select></label>
      </div>
      <label class="check" for="solo"><input id="solo" type="checkbox" ${app.solo ? 'checked' : ''}> <span>Solo test mode: show both hands, no pass-the-device screen</span></label>
      <label class="check" for="bot"><input id="bot" type="checkbox" ${app.bot ? 'checked' : ''}> <span>Bot plays Player 2</span></label>
      <label class="field" for="bottype">Bot type<select id="bottype"><option value="test" ${app.botType !== 'random' ? 'selected' : ''}>Test bot (plays to win, uses only automated cards)</option><option value="random" ${app.botType === 'random' ? 'selected' : ''}>Random bot (clicks any legal move)</option></select></label>
      <div class="acts"><button class="btn primary" data-ui="start">Start game</button>${saved && saved.actions ? '<button class="btn" data-ui="resume">Resume last game</button>' : ''}${app.state && !app.state.winner ? '<button class="btn" data-ui="close">Back to game</button>' : ''}</div>
      <h2>Rules flags</h2><p>Every default matches the 2.3 doc. Settled rulings stay as switches so you can compare. The sim-test group holds Mitch's balance tests, which are not rules.</p><div>`;
    Object.entries(groups).forEach(([g, fl]) => {
      h += `<details ${g !== 'Doc is silent' ? 'open' : ''}><summary class="zone-l">${esc(g)} (${fl.length})</summary>`;
      fl.forEach(f => {
        const v = cfg[f.key];
        const input = typeof f.def === 'boolean' ? `<input type="checkbox" id="f-${f.key}" data-flag="${f.key}" ${v ? 'checked' : ''}>` : typeof f.def === 'string' ? `<input type="text" id="f-${f.key}" data-flag="${f.key}" value="${esc(v || '')}">` : `<input type="number" id="f-${f.key}" data-flag="${f.key}" value="${v}">`;
        h += `<label class="flag" for="f-${f.key}"><span>${esc(f.label)}</span>${input}${f.note ? `<small>${esc(f.note)}</small>` : ''}</label>`;
      });
      h += '</details>';
    });
    h += `</div><button class="btn small" data-ui="resetflags">Reset flags to 2.3 defaults</button>
      <h2>Card data</h2><p>To test fresh edits from the Greed workbook, download the Cards, Encounters and Monsters tabs as CSV (File, Download, CSV) and pick all three here. Files are matched by name.</p>
      <input id="csvfiles" type="file" accept=".csv,text/csv" multiple>
      </div></div>`;
    return h;
  }
  function curtainHTML(p) {
    return `<div class="overlay curtain"><div class="box"><p>Hand the device to</p><div class="who">${esc(S().players[p].name)}</div><p>${esc(G.PHASE_NAMES[S().phase])}${S().pending ? ': ' + esc(S().pending.prompt) : ''}</p><button class="btn primary" data-ui="reveal">I'm ${esc(S().players[p].name)}, show my cards</button></div></div>`;
  }

  function render() {
    const root = $('#app');
    if (app.overlay === 'setup' || !app.state) { root.innerHTML = setupHTML(); return; }
    const s = S(), e = E();
    app.actions_now = e.legalActions(s);
    app.srcCount = sources();
    const actor = e.actor(s);
    if (!app.solo && actor !== null && !(app.bot && actor === 1) && app.shownActor !== actor && !s.winner) {
      root.innerHTML = curtainHTML(actor); return;
    }
    const first = s.first;
    const topP = app.solo ? 1 : (actor === null ? 1 : 1 - actor), botP = 1 - topP;
    root.innerHTML = `<div class="wrap">
      <header class="top"><span class="brand">Greed</span>
        <span class="phase"><b>Turn ${s.turn}</b><span class="pill now">${esc(s.players[s.active].name)}</span>${['start', 'draw', 'dungeon', 'precombat', 'combat', 'reaction', 'end'].map(ph => `<span class="pill${ph === s.phase ? ' now' : ''}">${G.PHASE_NAMES[ph]}</span>`).join('')}</span>
        <span class="tools"><button class="btn small" data-ui="undo" ${app.history.length ? '' : 'disabled'}>Undo</button><button class="btn small" data-ui="copylog">Copy log</button><button class="btn small" data-ui="copyreplay">Copy replay</button><button class="btn small" data-ui="setup">Menu</button></span>
      </header>
      <div id="flash" class="pill" hidden></div>
      <div class="layout"><div class="board">${sideHTML(topP)}${sideHTML(botP)}
        <section><div class="zone-l">Game log (newest first) · seed ${s.seed} · ${esc(s.players[first].name)} went first</div><div class="log">${logHTML()}</div></section></div>
        <aside class="dock" aria-label="Actions">${dockHTML()}</aside></div></div>`;
    scheduleBot();
  }
  function scheduleBot() {
    clearTimeout(app.botTimer);
    const s = S();
    if (!app.bot || s.winner || E().actor(s) !== 1) return;
    app.botTimer = setTimeout(() => {
      const a = app.botType === 'random' || !G.makeSmartBot ? G.randomBot(E(), S()) : (app.smartBot = app.smartBot && app.smartBot.engine === E() ? app.smartBot : Object.assign(G.makeSmartBot(E(), {}), { engine: E() }))(S());
      if (a) act(a);
    }, 450);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); flash('Copied.'); }
    catch (e) { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); flash('Select all and copy the text box.'); setTimeout(() => ta.remove(), 15000); }
  }
  function readFlags() {
    const cfg = Object.assign(G.defaultConfig(), app.config || {});
    document.querySelectorAll('[data-flag]').forEach(el => { const k = el.dataset.flag; cfg[k] = el.type === 'checkbox' ? el.checked : el.type === 'text' ? el.value : Number(el.value); });
    return cfg;
  }

  // ---------- events ----------
  function onClick(ev) {
    const t = ev.target.closest('[data-act],[data-sel],[data-ui],[data-man]');
    if (!t) return;
    if (t.dataset.act !== undefined) { act(app.actions_now[+t.dataset.act]); return; }
    if (t.dataset.man) { const a = JSON.parse(t.dataset.man); a.by = E().actor(S()); act(a); return; }
    if (t.dataset.sel) { app.sel = app.sel === t.dataset.sel ? null : t.dataset.sel; render(); return; }
    const u = t.dataset.ui;
    if (u === 'start') {
      app.config = readFlags(); app.solo = $('#solo').checked; app.bot = $('#bot').checked; app.botType = $('#bottype').value;
      const f = $('#first').value;
      newGame({ seed: +$('#seed').value || 1, names: [$('#n0').value || 'Player 1', $('#n1').value || 'Player 2'], first: f === 'roll' ? undefined : +f });
    }
    if (u === 'resume') replay(store.get('save'));
    if (u === 'close') { app.config = readFlags(); app.overlay = null; render(); }
    if (u === 'setup') { app.overlay = 'setup'; render(); }
    if (u === 'resetflags') { app.config = G.defaultConfig(); render(); }
    if (u === 'undo') undo();
    if (u === 'reveal') { app.shownActor = E().actor(S()); render(); }
    if (u === 'copylog') copy(S().log.map(l => (l.text.startsWith('---') ? '\n' : '') + l.text).join('\n'));
    if (u === 'copyreplay') copy(JSON.stringify({ greedReplay: 1, rules: G.RULES_VERSION, startOpts: app.startOpts, config: app.config, actions: app.actions }));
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
    try { useTexts(await loadTexts()); }
    catch (e) { $('#app').innerHTML = `<div class="overlay"><div class="box"><h1>Greed</h1><p>Could not load card data (${esc(e.message)}). Open the built greed.html, or serve this folder with a local web server.</p></div></div>`; return; }
    app.config = G.defaultConfig();
    const hot = globalThis.claude && globalThis.claude.hot;
    if (hot && hot.snapshot) hot.snapshot(() => ({ save: app.state ? { startOpts: app.startOpts, actions: app.actions, config: app.config, solo: app.solo, bot: app.bot } : null }));
    const boot = data => { if (data && data.save && data.save.actions) replay(data.save); else render(); };
    if (hot && hot.ready) hot.ready(boot); else boot((hot && hot.data) || {});
  };
  G._app = app;
})(globalThis.Greed = globalThis.Greed || {});
