// Greed card collection: every card and Encounter from the workbook CSVs, with search, filters,
// sorting and a big view. Opened from the main menu (or a link ending in #collection).
// Two halves: a pure part (items, query, facet counts, URL state) that the node tests load,
// and a DOM part (open/close) that draws over the menu. Card faces come from ui.js (G.cardUI),
// so a card looks the same here as in a game. Nothing here is card-specific: the filter values
// are read from the data, so new types, classes or biomes in the sheet show up on their own.
//
// How the filters behave (the usual faceted-search rules):
//  - inside one filter group, picks are OR (Hero or Spell); across groups they are AND
//  - each chip shows how many results it would give with the other groups' picks applied
//  - chips that would give 0 results are greyed out, unless already picked
//  - the search matches every word anywhere in the name, type line or card text
//  - the whole view (tab, search, filters, sort) lives in the address, so a link reopens it
(function (G) {
  const C = G.collection = G.collection || {};

  // ---------- pure part ----------
  const KINDS = ['Passive', 'Free Action', 'Quick Action', 'Main Action', 'Reaction', 'On Play', 'On Death', 'When Attacking'];
  const TYPE_ORDER = ['Hero', 'Heroic Class', 'Subclass', 'Companion', 'Spell', 'Item', 'Trap'];
  const STATUS_ORDER = ['Final', 'Draft', 'Placeholder', 'Blank'];
  const COST_ORDER = ['0', '1', '2', '3', '4', '5+', 'None'];
  const costKey = c => (c.cost === null || c.cost === undefined ? 'None' : c.cost >= 5 ? '5+' : String(c.cost));

  // [key, label, getter (string, array or null), preferred order]
  C.FACETS = {
    cards: [
      ['type', 'Type', c => c.type, TYPE_ORDER],
      ['sub', 'Item kind', c => (c.type === 'Item' && c.subtype ? c.subtype : null), ['Gear', 'Tool', 'Consumable', 'Simple item']],
      ['cls', 'Class', c => c.cls || 'No class', ['Warrior', 'Rogue', 'Priest', 'Wizard', 'Neutral', 'No class']],
      ['tribe', 'Tribe', c => c.tribeBase || null, ['Undead', 'Beast', 'Guild', 'Neutral']],
      ['race', 'Race', c => c.race || null, []],
      ['cost', 'Cost', costKey, COST_ORDER],
      ['abil', 'Abilities', c => c.kinds, KINDS],
      ['kw', 'Keywords', c => c.kws, []],
      ['status', 'Status', c => c.status || 'Final', STATUS_ORDER],
    ],
    encounters: [
      ['chapter', 'Chapter', e => (e.chapter === null ? null : String(e.chapter)), ['1', '2', '3', '4', '5']],
      ['slot', 'Slot', e => e.slot || null, ['Starting', 'Mid-tier', 'Mini-Boss', 'Boss']],
      ['biome', 'Biome', e => e.biome || null, []],
      ['status', 'Status', e => e.status || 'Final', STATUS_ORDER],
    ],
  };
  C.MINS = { cards: [['hp', 'Health', c => c.health], ['atk', 'Attack', c => c.attack], ['arm', 'Armor', c => c.armor]], encounters: [] };
  const nul = v => (v === null || v === undefined ? null : v);
  C.SORTS = {
    cards: [
      ['name', 'Name', () => 0],
      ['cost', 'Cost', c => nul(c.cost)],
      ['type', 'Type', c => { const i = TYPE_ORDER.indexOf(c.type); return i < 0 ? 99 : i; }],
      ['hp', 'Health', c => nul(c.health)],
      ['atk', 'Attack', c => nul(c.attack)],
      ['arm', 'Armor', c => nul(c.armor)],
      ['status', 'Status', c => { const i = STATUS_ORDER.indexOf(c.status); return i < 0 ? 99 : i; }],
    ],
    encounters: [
      ['chapter', 'Chapter', e => nul(e.chapter)],
      ['name', 'Name', () => 0],
      ['hp', 'Monster Health', e => e.totalHealth],
      ['loot', 'Reward loot', e => e.totalLoot],
    ],
  };

  const typeLineOf = c => [c.type, c.subtype, c.cls && c.cls !== 'Neutral' ? c.cls : '', c.tribe, c.tags && c.tags.join(' ')].filter(Boolean).join(' ');
  // The list each tab shows, with the extra fields the filters read.
  C.items = function (db) {
    const kwIn = t => (G.keywordsIn ? G.keywordsIn(t).filter(k => (G.KEYWORD_INLINE || []).includes(k)) : []);
    const cards = Object.values(db.cards).map(c => Object.assign({}, c, {
      kinds: KINDS.filter(k => c.effects && c.effects[k]),
      kws: kwIn(c.allText + ' ' + (c.playAs || '')),
      hay: [c.name, typeLineOf(c), c.allText, c.playAs, c.race, c.id].join(' ').toLowerCase(),
    }));
    const encounters = Object.values(db.encounters).map(e => {
      const totalHealth = e.monsters.reduce((s, m) => s + m.count * m.health, 0);
      const totalLoot = e.monsters.reduce((s, m) => s + m.count * m.reward, 0);
      return Object.assign({}, e, { totalHealth, totalLoot,
        hay: [e.name, e.slot, 'chapter ' + e.chapter, e.biome, e.newEncounter, e.monstersText, e.endPhase, e.reward, e.monsters.map(m => m.name).join(' '), e.id].join(' ').toLowerCase() });
    });
    return { cards, encounters };
  };

  C.defaults = () => ({ tab: 'cards', q: '', f: {}, min: {}, blank: false, retired: false, sort: 'name', dir: 1, card: null });
  const vals = v => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);
  const words = q => String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  // The tab's items before any filter: blank cards (names only, no text yet) and Retired cards (old Items
  // the big item patch replaced, kept for the lessons and old saves) are hidden unless asked for.
  C.base = (items, st) => (st.tab === 'encounters' ? items.encounters : items.cards.filter(c => (st.blank || !c.blank) && (st.retired || !c.retired || c.blank)));
  // Does item x pass every filter, leaving out the facet `skip` (for that facet's own counts)?
  function passes(x, st, skip) {
    const ws = words(st.q);
    if (ws.length && !ws.every(w => x.hay.includes(w))) return false;
    for (const [k, , get] of C.FACETS[st.tab]) {
      if (k === skip) continue;
      const picked = st.f[k];
      if (picked && picked.length && !vals(get(x)).some(v => picked.includes(v))) return false;
    }
    for (const [k, , get] of C.MINS[st.tab]) {
      const m = st.min[k];
      if (m !== null && m !== undefined && m !== '' && !(get(x) !== null && get(x) !== undefined && get(x) >= +m)) return false;
    }
    return true;
  }
  C.query = function (items, st) {
    const sorts = C.SORTS[st.tab];
    const s = sorts.find(x => x[0] === st.sort) || sorts[0];
    const dir = st.dir === -1 ? -1 : 1;
    return C.base(items, st).filter(x => passes(x, st, null)).sort((a, b) => {
      const va = s[2](a), vb = s[2](b);
      if (va !== vb) {
        if (va === null) return 1; if (vb === null) return -1; // blanks last either way
        return (va < vb ? -1 : 1) * dir;
      }
      return a.name.localeCompare(b.name) * (s[0] === 'name' ? dir : 1);
    });
  };
  // Every value of every facet, in a sensible order, with its count given the other filters.
  C.facets = function (items, st) {
    const base = C.base(items, st);
    return C.FACETS[st.tab].map(([k, label, get, order]) => {
      const all = new Set();
      base.forEach(x => vals(get(x)).forEach(v => all.add(v)));
      const counts = {};
      base.forEach(x => { if (passes(x, st, k)) vals(get(x)).forEach(v => { counts[v] = (counts[v] || 0) + 1; }); });
      const rank = v => { const i = order.indexOf(v); return i < 0 ? 1e3 : i; };
      const list = [...all].sort((a, b) => rank(a) - rank(b) || String(a).localeCompare(String(b), undefined, { numeric: true }));
      return { k, label, values: list.map(v => ({ v, n: counts[v] || 0, on: (st.f[k] || []).includes(v) })) };
    }).filter(f => f.values.length > 1 || f.values.some(v => v.on)); // a filter with one value can't narrow anything
  };
  C.activeCount = st => Object.values(st.f).reduce((n, a) => n + (a ? a.length : 0), 0) +
    Object.values(st.min).filter(v => v !== null && v !== undefined && v !== '').length;

  // URL state: #collection?tab=cards&q=fire&type=Hero,Spell&hp=10&sort=cost&dir=desc&card=gutsmack
  C.toHash = function (st) {
    const p = new URLSearchParams();
    if (st.tab !== 'cards') p.set('tab', st.tab);
    if (st.q) p.set('q', st.q);
    Object.entries(st.f).forEach(([k, a]) => { if (a && a.length) p.set(k, a.join('~')); });
    Object.entries(st.min).forEach(([k, v]) => { if (v !== null && v !== undefined && v !== '') p.set(k, v); });
    if (st.blank) p.set('blank', '1');
    if (st.retired) p.set('retired', '1');
    const d = C.defaults();
    if (st.sort !== (st.tab === 'encounters' ? 'chapter' : d.sort)) p.set('sort', st.sort);
    if (st.dir === -1) p.set('dir', 'desc');
    if (st.card) p.set('card', st.card);
    const q = p.toString();
    return '#collection' + (q ? '?' + q : '');
  };
  C.fromHash = function (hash) {
    const st = C.defaults();
    const m = /^#collection(?:\?(.*))?$/.exec(hash || '');
    if (!m) return null;
    const p = new URLSearchParams(m[1] || '');
    if (p.get('tab') === 'encounters') { st.tab = 'encounters'; st.sort = 'chapter'; }
    st.q = p.get('q') || '';
    C.FACETS[st.tab].forEach(([k]) => { if (p.get(k)) st.f[k] = p.get(k).split('~').filter(Boolean); });
    C.MINS[st.tab].forEach(([k]) => { const v = p.get(k); if (v !== null && v !== '' && !isNaN(+v)) st.min[k] = +v; });
    st.blank = p.get('blank') === '1';
    st.retired = p.get('retired') === '1';
    if (C.SORTS[st.tab].some(s => s[0] === p.get('sort'))) st.sort = p.get('sort');
    st.dir = p.get('dir') === 'desc' ? -1 : 1;
    st.card = p.get('card') || null;
    return st;
  };

  // ---------- DOM part ----------
  if (typeof document === 'undefined') return;
  const esc = t => String(t === null || t === undefined ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const SVG = {
    back: '<path d="M10.5 4.5L3 12l7.5 7.5 1.4-1.4L6.8 13H21v-2H6.8l5.1-5.1z"/>',
    search: '<path fill-rule="evenodd" d="M10 3a7 7 0 1 0 4.2 12.6l5.6 5.6 1.4-1.4-5.6-5.6A7 7 0 0 0 10 3zm0 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10z"/>',
    filter: '<path d="M3 5h18v2l-7 7v5l-4 2v-7L3 7z"/>',
    grid: '<path d="M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z"/>',
    list: '<path d="M3 4h4v4H3zM9 5h12v2H9zM3 10h4v4H3zM9 11h12v2H9zM3 16h4v4H3zM9 17h12v2H9z"/>',
    sort: '<path d="M7 3l4 5H8v13H6V8H3zM17 21l-4-5h3V3h2v13h3z"/>',
    prev: '<path d="M15.4 4.6L8 12l7.4 7.4 1.4-1.4-6-6 6-6z"/>',
    next: '<path d="M8.6 4.6L16 12l-7.4 7.4-1.4-1.4 6-6-6-6z"/>',
    x: '<path d="M5.6 4.2L12 10.6l6.4-6.4 1.4 1.4-6.4 6.4 6.4 6.4-1.4 1.4-6.4-6.4-6.4 6.4-1.4-1.4 6.4-6.4-6.4-6.4z"/>',
  };
  const ic = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${SVG[n]}</svg>`;
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem('greed.' + k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('greed.' + k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } },
  };

  let V = null; // the open view: { root, st, items, opts, view, sheet, closed, pushed }
  let ignorePop = false;

  C.isOpen = () => !!V;
  // opts: { db, config, ui: G.cardUI, onClose, state (optional starting state) }
  C.open = function (opts) {
    if (V) C.close(true);
    const st = opts.state || C.fromHash(location.hash) || C.defaults();
    V = { st, items: C.items(opts.db), opts, view: store.get('collview') === 'list' ? 'list' : 'grid', sheet: false, closed: {}, pushed: false, lastFocus: null };
    const root = V.root = document.createElement('div');
    root.className = 'coll';
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'coll-title');
    root.innerHTML = shellHTML();
    document.body.appendChild(root);
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    root.addEventListener('toggle', onToggle, true);
    root.addEventListener('touchstart', ev => { const t = ev.touches[0]; V && (V.touch = ev.target.closest('.coll-detail') ? { x: t.clientX, y: t.clientY } : null); }, { passive: true });
    root.addEventListener('touchend', ev => { // swipe the big view left or right for the next or previous card
      const s0 = V && V.touch, t = ev.changedTouches[0]; if (!s0) return; V.touch = null;
      const dx = t.clientX - s0.x, dy = t.clientY - s0.y;
      if (Math.abs(dx) > 60 && Math.abs(dy) < 45) stepCard(dx < 0 ? 1 : -1);
    }, { passive: true });
    document.addEventListener('keydown', onKey, true);
    if (!/^#collection/.test(location.hash)) {
      try { history.pushState({ greedCollection: 1 }, '', C.toHash(st)); V.pushed = true; } catch (e) { /* sandboxed page */ }
    }
    update();
    const h = root.querySelector('#coll-title'); if (h) h.focus({ preventScroll: true });
    if (st.card) openCard(st.card);
  };
  C.close = function (quiet) {
    if (!V) return;
    const v = V; V = null;
    document.removeEventListener('keydown', onKey, true);
    v.root.remove();
    if (!quiet) {
      if (v.pushed) { ignorePop = true; try { history.back(); } catch (e) { ignorePop = false; } }
      else setHash('');
      if (v.opts.onClose) v.opts.onClose();
    }
  };
  function setHash(h) {
    try { const u = new URL(location.href); u.hash = h; history.replaceState(history.state, '', u.toString()); } catch (e) { /* sandboxed page */ }
  }
  window.addEventListener('popstate', () => {
    if (ignorePop) { ignorePop = false; return; }
    if (V && !/^#collection/.test(location.hash)) { const v = V; v.pushed = false; C.close(true); if (v.opts.onClose) v.opts.onClose(); }
  });

  // --- markup ---
  function shellHTML() {
    const st = V.st, it = V.items;
    const nCards = it.cards.filter(c => !c.blank && !c.retired).length;
    const sorts = C.SORTS[st.tab];
    return `<header class="topbar coll-top">
        <button class="btn small" data-col="close" aria-label="Back to the menu">${ic('back')}<span class="lbl">Menu</span></button>
        <h1 class="logo" id="coll-title" tabindex="-1">Collection</h1><span class="sp"></span>
        <div class="coll-tabs" role="tablist" aria-label="What to show">
          <button role="tab" class="coll-tab" data-col="tab" data-v="cards" aria-selected="${st.tab === 'cards'}">Cards <span class="n">${nCards}</span></button>
          <button role="tab" class="coll-tab" data-col="tab" data-v="encounters" aria-selected="${st.tab === 'encounters'}">Encounters <span class="n">${it.encounters.length}</span></button>
        </div>
      </header>
      <div class="coll-body">
        <aside class="coll-side" id="coll-filters" aria-label="Filters"></aside>
        <main class="coll-main">
          <div class="coll-tools">
            <label class="coll-search">${ic('search')}<input id="coll-q" type="search" data-col="q" placeholder="Search names and card text" aria-label="Search names and card text" autocomplete="off" spellcheck="false" value="${esc(st.q)}"></label>
            <button class="btn coll-filter-btn" data-col="sheet" aria-controls="coll-filters" aria-expanded="false">${ic('filter')}<span>Filters</span><span class="coll-badge" hidden></span></button>
            <label class="coll-sort"><span class="sr">Sort by</span>${ic('sort')}<select data-col="sort" aria-label="Sort by">${sorts.map(s => `<option value="${s[0]}"${s[0] === st.sort ? ' selected' : ''}>${esc(s[1])}</option>`).join('')}</select></label>
            <button class="btn coll-dir" data-col="dir" aria-label="Sort direction"></button>
          </div>
          <div class="coll-active" aria-label="Active filters"></div>
          <div class="coll-countrow"><p class="coll-count" role="status" aria-live="polite"></p>
            <div class="coll-views" role="group" aria-label="Layout">
              <button class="btn small" data-col="view" data-v="grid" aria-label="Card grid" aria-pressed="${V.view === 'grid'}">${ic('grid')}</button>
              <button class="btn small" data-col="view" data-v="list" aria-label="Compact list" aria-pressed="${V.view === 'list'}">${ic('list')}</button>
            </div></div>
          <div class="coll-results"></div>
        </main>
      </div>
      <div class="coll-detail" hidden></div>`;
  }
  function sideHTML(facets, nShown) {
    const st = V.st;
    let h = `<div class="coll-side-head"><h2>Filters</h2><button class="btn small ghost" data-col="clear"${C.activeCount(st) ? '' : ' disabled'}>Clear all</button>
      <button class="btn small icon coll-sheet-x" data-col="sheet" aria-label="Close filters">${ic('x')}</button></div><div class="coll-facets">`;
    facets.forEach(f => {
      h += `<details class="facet" data-k="${esc(f.k)}"${V.closed[f.k] ? '' : ' open'}><summary>${esc(f.label)}${(st.f[f.k] || []).length ? ` <span class="coll-badge">${st.f[f.k].length}</span>` : ''}</summary>
        <div class="chips" role="group" aria-label="${esc(f.label)}">${f.values.map(v => `<button class="chip" data-col="facet" data-k="${esc(f.k)}" data-v="${esc(v.v)}" aria-pressed="${v.on}"${!v.on && !v.n ? ' disabled' : ''}>${esc(v.v)} <span class="n">${v.n}</span></button>`).join('')}</div></details>`;
    });
    const mins = C.MINS[st.tab];
    if (mins.length) {
      h += `<details class="facet" data-k="_stats"${V.closed._stats ? '' : ' open'}><summary>Stats (at least)</summary><div class="coll-mins">${mins.map(([k, label]) =>
        `<label class="field">${esc(label)}<input type="number" inputmode="numeric" min="0" step="1" data-col="min" data-k="${k}" value="${st.min[k] === undefined || st.min[k] === null ? '' : esc(st.min[k])}" placeholder="any"></label>`).join('')}</div></details>`;
    }
    if (st.tab === 'cards') {
      const nb = V.items.cards.filter(c => c.blank).length;
      if (nb) h += `<label class="check coll-blank"><input type="checkbox" data-col="blank"${st.blank ? ' checked' : ''}> <span>Show blank cards (${nb})<small>Names from the card lists, no text or stats yet</small></span></label>`;
      const nr = V.items.cards.filter(c => c.retired && !c.blank).length;
      if (nr) h += `<label class="check coll-blank"><input type="checkbox" data-col="retired"${st.retired ? ' checked' : ''}> <span>Show retired cards (${nr})<small>Old Items the big item patch replaced, not in new decks</small></span></label>`;
    }
    h += `</div><div class="coll-sheet-foot"><button class="btn gold" data-col="sheet">Show ${nShown} ${st.tab === 'cards' ? (nShown === 1 ? 'card' : 'cards') : (nShown === 1 ? 'Encounter' : 'Encounters')}</button></div>`;
    return h;
  }
  function activeHTML() {
    const st = V.st, chips = [];
    if (st.q) chips.push(`<button class="chip on" data-col="unq" aria-label="Remove search ${esc(st.q)}">“${esc(st.q)}” ${ic('x')}</button>`);
    C.FACETS[st.tab].forEach(([k, label]) => (st.f[k] || []).forEach(v => chips.push(`<button class="chip on" data-col="facet" data-k="${esc(k)}" data-v="${esc(v)}" aria-label="Remove filter ${esc(label)}: ${esc(v)}">${esc(v)} ${ic('x')}</button>`)));
    C.MINS[st.tab].forEach(([k, label]) => { const v = st.min[k]; if (v !== null && v !== undefined && v !== '') chips.push(`<button class="chip on" data-col="unmin" data-k="${k}" aria-label="Remove filter ${esc(label)} at least ${esc(v)}">${esc(label)} ${esc(v)}+ ${ic('x')}</button>`); });
    if (chips.length > 1) chips.push('<button class="btn small ghost" data-col="clear">Clear all</button>');
    return chips.join('');
  }
  const statusPill = s => (s && s !== 'Final' ? `<span class="coll-status s-${esc(s.toLowerCase())}">${esc(s)}</span>` : '');
  function tileHTML(x) {
    const ui = V.opts.ui, st = V.st;
    const face = st.tab === 'encounters' ? ui.encFace(x) : ui.cardFace(x);
    const label = st.tab === 'encounters' ? `${x.name}, ${x.slot} Encounter, chapter ${x.chapter}` : `${x.name}, ${ui.typeLine(x)}`;
    return `<button class="coll-tile" data-col="open" data-id="${esc(x.id)}" aria-label="${esc(label)}">${face}${statusPill(x.status)}</button>`;
  }
  function firstLine(x) {
    if (V.st.tab === 'encounters') return x.monstersText || '';
    const k = Object.keys(x.effects || {})[0];
    return k ? (k === 'Other Effects' ? '' : k + ': ') + x.effects[k] : x.playAs ? 'Play as: ' + x.playAs : '';
  }
  function rowHTML(x) {
    const ui = V.opts.ui, enc = V.st.tab === 'encounters';
    const stats = enc ? `<span class="bdg hp" title="Monster Health">${x.totalHealth}</span><span class="bdg loot" title="Reward loot">${x.totalLoot}</span>`
      : `${x.attack !== null ? `<span class="bdg atk" title="Attack">${x.health === null ? '+' : ''}${x.attack}</span>` : ''}${x.armor ? `<span class="bdg arm" title="Armor">${x.health === null ? '+' : ''}${x.armor}</span>` : ''}${x.health !== null ? `<span class="bdg hp" title="Health">${x.health}</span>` : ''}`;
    const cost = x.cost === null && x.type === 'Hero' ? ((V.opts.config || {}).blankHeroCost || 0) : x.cost; // Heroes: blank cost plays as 0, as on the card face
    const coin = enc ? `<span class="coll-coin ch" title="Chapter ${esc(x.chapter)}">${esc(x.chapter)}</span>` : `<span class="coll-coin${cost === null ? ' none' : ''}" title="${cost === null ? 'No printed cost' : 'Cost ' + cost}">${cost === null ? '-' : cost}</span>`;
    const kind = enc ? 'enc' : ({ 'Hero': 'hero', 'Heroic Class': 'heroic', 'Subclass': 'subclass', 'Companion': 'companion', 'Item': 'item', 'Spell': 'spell', 'Trap': 'trap' }[x.type] || 'other');
    return `<button class="coll-row k-${kind}" data-col="open" data-id="${esc(x.id)}">${coin}
      <span class="coll-row-main"><b>${esc(x.name)}</b>${statusPill(x.status)}<small>${esc(enc ? `${x.slot} · Chapter ${x.chapter}${x.biome ? ' · ' + x.biome : ''}` : ui.typeLine(x))}</small><span class="coll-row-text">${esc(firstLine(x))}</span></span>
      <span class="coll-row-stats">${stats}</span></button>`;
  }

  // --- drawing ---
  function update() {
    const st = V.st, root = V.root;
    const focus = rememberFocus();
    const list = V.list = C.query(V.items, st);
    const total = C.base(V.items, st).length;
    const facets = C.facets(V.items, st);
    root.querySelector('.coll-side').innerHTML = sideHTML(facets, list.length);
    root.querySelector('.coll-active').innerHTML = activeHTML();
    const noun = st.tab === 'cards' ? 'cards' : 'Encounters';
    root.querySelector('.coll-count').textContent = list.length === total ? `${total} ${noun}` : `Showing ${list.length} of ${total} ${noun}`;
    const n = C.activeCount(st), badge = root.querySelector('.coll-filter-btn .coll-badge');
    badge.hidden = !n; badge.textContent = n;
    const dir = root.querySelector('.coll-dir'), sortName = (C.SORTS[st.tab].find(s => s[0] === st.sort) || [])[1] || '';
    const numeric = st.sort !== 'name';
    dir.textContent = numeric ? (st.dir === 1 ? 'Low first' : 'High first') : (st.dir === 1 ? 'A to Z' : 'Z to A');
    dir.setAttribute('aria-label', `Sort direction: ${dir.textContent}. Sorted by ${sortName}.`);
    root.querySelectorAll('.coll-tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.v === st.tab)));
    root.querySelectorAll('[data-col=view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === V.view)));
    const res = root.querySelector('.coll-results');
    res.className = 'coll-results ' + (V.view === 'list' ? 'list' : 'grid');
    res.innerHTML = list.length ? list.map(V.view === 'list' ? rowHTML : tileHTML).join('')
      : `<div class="coll-empty"><p>No ${noun} match${st.q ? ` “${esc(st.q)}”` : ''}${n ? ' with these filters' : ''}.</p>${n || st.q ? '<button class="btn" data-col="clearall">Clear search and filters</button>' : ''}</div>`;
    restoreFocus(focus);
    writeHash();
  }
  function writeHash() { if (V) setHash(C.toHash(V.st)); }
  function rememberFocus() {
    const a = document.activeElement;
    if (!a || !V.root.contains(a) || !a.dataset || !a.dataset.col) return null;
    return { col: a.dataset.col, k: a.dataset.k, v: a.dataset.v, s: a.selectionStart, e: a.selectionEnd };
  }
  function restoreFocus(f) {
    if (!f) return;
    const sel = `[data-col="${f.col}"]` + (f.k ? `[data-k="${CSS.escape(f.k)}"]` : '') + (f.v !== undefined ? `[data-v="${CSS.escape(f.v)}"]` : '');
    const el = V.root.querySelector('.coll-side ' + sel) || V.root.querySelector(sel);
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true });
      if (f.s !== null && f.s !== undefined && el.setSelectionRange && el.type !== 'number') { try { el.setSelectionRange(f.s, f.e); } catch (e) { /* not a text field */ } }
    }
  }
  function setSheet(on) {
    V.sheet = on;
    V.root.classList.toggle('sheet-open', on);
    const b = V.root.querySelector('.coll-filter-btn'); b.setAttribute('aria-expanded', String(on));
    if (on) { const h = V.root.querySelector('.coll-side .chip, .coll-side summary'); if (h) h.focus({ preventScroll: true }); }
    else b.focus({ preventScroll: true });
  }

  // --- the big view ---
  function openCard(id) {
    const x = (V.st.tab === 'encounters' ? V.items.encounters : V.items.cards).find(c => c.id === id);
    if (!x) { V.st.card = null; writeHash(); return; }
    if (!V.list.some(c => c.id === id)) V.list = V.list.concat([x]); // linked straight to a card the filters hide
    const ae = document.activeElement;
    if (!V.lastFocus && ae && ae.dataset && ae.dataset.col === 'open') V.lastFocus = ae.dataset.id;
    V.st.card = id; writeHash();
    const d = V.root.querySelector('.coll-detail');
    d.innerHTML = detailHTML(x);
    d.hidden = false;
    const btn = d.querySelector('[data-col=closecard]'); if (btn) btn.focus({ preventScroll: true });
  }
  function closeCard() {
    const d = V.root.querySelector('.coll-detail');
    d.hidden = true; d.innerHTML = ''; V.st.card = null; writeHash();
    const id = V.lastFocus; V.lastFocus = null;
    const el = id && V.root.querySelector(`.coll-results [data-id="${CSS.escape(id)}"]`);
    if (el) el.focus({ preventScroll: false });
  }
  function stepCard(dx) {
    const i = V.list.findIndex(c => c.id === V.st.card);
    if (i < 0 || !V.list.length) return;
    const nx = V.list[(i + dx + V.list.length) % V.list.length];
    V.lastFocus = nx.id;
    openCard(nx.id);
  }
  function row(k, v) { return v === null || v === undefined || v === '' ? '' : `<p><b>${esc(k)}:</b> ${esc(v)}</p>`; }
  function detailHTML(x) {
    const ui = V.opts.ui, cfg = V.opts.config || {}, enc = V.st.tab === 'encounters';
    const i = V.list.findIndex(c => c.id === x.id), n = V.list.length;
    let info = '';
    if (enc) {
      info += `<div class="i-block"><h3>Encounter</h3>${row('Slot', x.slot)}${row('Chapter', x.chapter)}${row('Biome', x.biome)}${row('Status', x.status)}</div>`;
      if (x.monsters.length) info += `<div class="i-block"><h3>Monsters</h3>${x.monsters.map(m => `<p><b>${m.count > 1 ? m.count + ' × ' : ''}${esc(m.name)}</b>: ${m.health} Health, ${m.reward} loot${m.count > 1 ? ' each' : ''}${m.notes ? `. ${esc(m.notes)}` : ''}</p>`).join('')}
        <p class="i-meta">Total ${x.totalHealth} Health, ${x.totalLoot} loot.</p></div>`;
    } else {
      const stats = [x.health !== null ? `${x.health} Health` : '', x.attack !== null ? `${x.health === null ? '+' : ''}${x.attack} Attack` : '', x.armor !== null && x.armor !== undefined ? `${x.health === null ? '+' : ''}${x.armor} Armor` : ''].filter(Boolean).join(', ');
      let cost;
      if (x.cost === null || x.cost === undefined) cost = x.type === 'Hero' ? `Blank. Heroes cost ${cfg.blankHeroCost || 0} for now.` : 'No cost yet.';
      else cost = `${x.cost} loot printed` + (cfg.costPlus && x.type !== 'Hero' ? `, ${x.cost + cfg.costPlus} in the build right now (cost +${cfg.costPlus} test)` : '') + '.';
      const play = x.blank ? 'Blank card: name only, not in test decks yet.' : x.retired ? 'Retired by the big item patch: not in new decks (the lessons and old saves still use it).' : x.playable ? 'In the random test decks.' : 'Not in the random test decks (needs stats or text).';
      info += `<div class="i-block"><h3>Card</h3>${row('Type', ui.typeLine(x))}${row('Cost', cost)}${row('Stats', stats)}${row('Play as', x.playAs)}${row('Status', x.status)}<p class="i-meta">${esc(play)}</p></div>`;
      const kws = x.kws.concat(x.kinds).filter((k, j, a) => a.indexOf(k) === j && G.KEYWORDS && G.KEYWORDS[k]);
      if (kws.length) info += `<div class="i-block"><h3>Keywords</h3>${kws.map(k => `<p><b>${esc(k)}:</b> ${esc(G.KEYWORDS[k])}</p>`).join('')}</div>`;
    }
    info += `<div class="i-block"><h3>From the workbook</h3>${row('Source', x.source)}${row('Notes', x.notes)}${row('ID', x.id)}</div>`;
    return `<div class="scrim center" data-col="closecard"><div class="inspect coll-inspect" role="dialog" aria-modal="true" aria-labelledby="coll-dname" data-col="stay">
        <div class="i-card">${enc ? ui.encFace(x, 'big') : ui.cardFace(x, { cls: 'big' })}</div>
        <div class="i-info">
          <div class="coll-dhead"><h2 id="coll-dname">${esc(x.name)}</h2><button class="btn small icon x-close" data-col="closecard" aria-label="Close">${ic('x')}</button></div>
          ${info}
          <div class="coll-nav"><button class="btn" data-col="prev" aria-label="Previous"${n > 1 ? '' : ' disabled'}>${ic('prev')}<span>Previous</span></button>
            <span class="coll-pos">${i + 1} of ${n}</span>
            <button class="btn" data-col="next" aria-label="Next"${n > 1 ? '' : ' disabled'}><span>Next</span>${ic('next')}</button></div>
        </div></div></div>`;
  }

  // --- events ---
  function onClick(ev) {
    const t = ev.target.closest('[data-col]');
    if (!t || !V) return;
    const c = t.dataset.col, st = V.st;
    if (c === 'stay' || c === 'q' || c === 'min' || c === 'sort' || c === 'blank' || c === 'retired') return; // clicks inside the dialog or on a field
    if (c === 'closecard') { if (t.classList.contains('scrim') && ev.target !== t) return; closeCard(); return; }
    if (c === 'close') { C.close(); return; }
    if (c === 'open') { V.lastFocus = t.dataset.id; openCard(t.dataset.id); return; }
    if (c === 'prev') { stepCard(-1); return; }
    if (c === 'next') { stepCard(1); return; }
    if (c === 'sheet') { setSheet(!V.sheet); return; }
    if (c === 'tab') {
      if (st.tab === t.dataset.v) return;
      V.st = Object.assign(C.defaults(), { tab: t.dataset.v, sort: t.dataset.v === 'encounters' ? 'chapter' : 'name', blank: st.blank, retired: st.retired });
      const q = V.root.querySelector('#coll-q'); if (q) q.value = '';
      const sel = V.root.querySelector('select[data-col=sort]');
      sel.innerHTML = C.SORTS[V.st.tab].map(s => `<option value="${s[0]}"${s[0] === V.st.sort ? ' selected' : ''}>${esc(s[1])}</option>`).join('');
      update(); return;
    }
    if (c === 'facet') {
      const a = st.f[t.dataset.k] = (st.f[t.dataset.k] || []).slice();
      const j = a.indexOf(t.dataset.v);
      if (j >= 0) a.splice(j, 1); else a.push(t.dataset.v);
      if (!a.length) delete st.f[t.dataset.k];
      update(); return;
    }
    if (c === 'unq') { st.q = ''; V.root.querySelector('#coll-q').value = ''; update(); return; }
    if (c === 'unmin') { delete st.min[t.dataset.k]; update(); return; }
    if (c === 'clear' || c === 'clearall') {
      st.f = {}; st.min = {};
      if (c === 'clearall') { st.q = ''; V.root.querySelector('#coll-q').value = ''; }
      update(); return;
    }
    if (c === 'dir') { st.dir = -st.dir; update(); return; }
    if (c === 'view') { V.view = t.dataset.v; store.set('collview', V.view); update(); }
  }
  let qTimer = null;
  function onInput(ev) {
    const t = ev.target;
    if (!V || !t.dataset) return;
    if (t.dataset.col === 'q') { clearTimeout(qTimer); qTimer = setTimeout(() => { if (V) { V.st.q = t.value.trim(); update(); } }, 120); }
    if (t.dataset.col === 'min') { const v = t.value; if (v === '') delete V.st.min[t.dataset.k]; else if (!isNaN(+v)) V.st.min[t.dataset.k] = +v; update(); }
  }
  function onChange(ev) {
    const t = ev.target;
    if (!V || !t.dataset) return;
    if (t.dataset.col === 'sort') {
      V.st.sort = t.value;
      V.st.dir = ['hp', 'atk', 'arm', 'loot'].includes(t.value) ? -1 : 1; // biggest first is what you want for stats
      update();
    }
    if (t.dataset.col === 'blank') { V.st.blank = t.checked; update(); }
    if (t.dataset.col === 'retired') { V.st.retired = t.checked; update(); }
  }
  function onToggle(ev) {
    const d = ev.target;
    if (V && d.classList && d.classList.contains('facet')) V.closed[d.dataset.k] = !d.open;
  }
  function onKey(ev) {
    if (!V) return;
    const detail = !V.root.querySelector('.coll-detail').hidden;
    if (ev.key === 'Escape') {
      ev.preventDefault(); ev.stopPropagation();
      if (detail) closeCard(); else if (V.sheet) setSheet(false);
      else if (document.activeElement && document.activeElement.id === 'coll-q' && V.st.q) { V.st.q = ''; document.activeElement.value = ''; update(); }
      else C.close();
      return;
    }
    if (detail && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) { ev.preventDefault(); stepCard(ev.key === 'ArrowLeft' ? -1 : 1); return; }
    if (!detail && ev.key === '/' && document.activeElement && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { ev.preventDefault(); V.root.querySelector('#coll-q').focus(); }
  }
})(globalThis.Greed = globalThis.Greed || {});
