// The hand carousel keeps its place (hotfix, Dec 1 2026). Jacob: "anytime an action takes place
// the player's hand resets to the right most card", and Lesson 1 got stuck on step 11 on a phone.
// Checks, on a short phone screen (390x664, a phone with its browser bars showing) and desktop:
//  - a redraw leaves the hand on the same card, with no snap to the first card and slide back
//  - a move that takes a card out of the hand keeps the card you were looking at in the middle
//  - drawing a card does not jump the hand to the new (rightmost) card
//  - Lesson 1 plays through by tapping only what glows, with no scrolling of your own: the taught
//    hand card (Rix on step 11) is always on screen
// Run: node tests/ui-hand.js [shots dir]   (DSF=2 for screenshots people will look at)
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const out = process.argv[2] || path.join(__dirname, '..', 'shots');
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const fails = [], errors = [];
  const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails.push(msg); };
  const DSF = +process.env.DSF || 1;
  const devices = [
    ['phone', { viewport: { width: 390, height: 664 }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true }],
    ['desktop', { viewport: { width: 1280, height: 860 }, deviceScaleFactor: DSF }],
  ];
  const url = 'file://' + path.join(__dirname, '..', 'dist', 'index.html');
  // the card nearest the middle of the hand's view, and where the hand is scrolled
  const view = page => page.evaluate(() => {
    const h = document.querySelector('.hand'); if (!h) return null;
    const mid = h.scrollLeft + h.clientWidth / 2; let best = null, bd = Infinity;
    h.querySelectorAll('.hcard').forEach(c => { const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid); if (d < bd) { bd = d; best = c; } });
    const cards = [...h.querySelectorAll('.hcard')].map(c => c.dataset.sel);
    return { x: Math.round(h.scrollLeft), max: h.scrollWidth - h.clientWidth, mid: best && best.dataset.sel, cards, carousel: h.classList.contains('carousel') };
  });
  const onScreen = (page, sel) => page.evaluate(sel => {
    const el = document.querySelector(sel); if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.left >= -2 && r.right <= innerWidth + 2 && r.top < innerHeight - 20;
  }, sel);

  for (const [name, ctx] of devices) {
    const page = await browser.newPage(ctx);
    page.on('pageerror', e => errors.push(name + ': ' + e.message));
    await page.goto(url);
    await page.waitForSelector('[data-ui=tutorial]');
    // a finger tap where the thing is. Page buttons scroll into view first; hand cards never do
    // (that would scroll the carousel for you, which is what a person can't count on).
    const tap = async sel => { const el = await page.$(sel); if (!el) return false; if (!/hcard/.test(sel)) await el.scrollIntoViewIfNeeded(); if (ctx.hasTouch) { const b = await el.boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + Math.min(b.height / 2, 40)); } else await el.click(); return true; };

    // ---- Lesson 1, tapping only what glows ----
    await tap('[data-ui=tutorial]');
    const step = () => page.evaluate(() => { const a = Greed._app; return a.tut && a.tutShow ? Greed.lessons[a.tut.lesson].steps[a.tut.i] && Greed.lessons[a.tut.lesson].steps[a.tut.i].id : null; });
    const kind = () => page.evaluate(() => Greed.lessons[Greed._app.tut.lesson].steps[Greed._app.tut.i].kind);
    let last = null, stuck = 0, drawn = false, heroShot = false;
    const seen = [];
    for (let g = 0; g < 400; g++) {
      await page.waitForTimeout(220);
      const id = await step();
      if (!id) continue;
      if (id !== last) { seen.push(id); last = id; stuck = 0; } else if (++stuck > 12) { check(false, `${name}: Lesson 1 stuck on step "${id}" (${seen.length} of 30)`); break; }
      const k = await kind();
      if (k === 'end') break;
      if (k === 'choice') {
        if (id === 'stash' && !drawn) { // Draw Phase: look at the first card, then draw. The hand must not jump to the new card.
          drawn = true;
          const v0 = await view(page);
          await page.evaluate(() => { const h = document.querySelector('.hand'); h.style.scrollBehavior = 'auto'; h.style.scrollSnapType = 'none'; h.scrollLeft = 0; h.style.scrollSnapType = ''; h.style.scrollBehavior = ''; });
          const v1 = await view(page);
          await tap('.coach [data-ui=tutpick][data-k="0"]');
          await page.waitForTimeout(700);
          const v2 = await view(page);
          const fresh = v2.cards.filter(u => !v1.cards.includes(u));
          check(fresh.length > 0, `${name}: the Draw Phase drew a card (${fresh.join(', ')})`);
          check(!v0.carousel || (v2.mid === v1.mid && v2.x < v2.max), `${name}: drawing keeps the hand on the card you were looking at (${v1.mid} then ${v2.mid}, scrolled ${v2.x} of ${v2.max})`);
          continue;
        }
        await tap('.coach [data-ui=tutpick][data-k="0"]'); continue;
      }
      if (k === 'info') { await tap('[data-ui=tutnext]'); continue; }
      if (k === 'ui') { await tap('[data-ui=revealdone]'); continue; }
      if (await tap('.btn.hint[data-act], .pick.hint[data-act]')) continue;
      if (await tap('.hinted-tgt')) continue;
      if (await page.$('.hand .hcard.hinted')) {
        await page.waitForTimeout(450); // a smooth scroll to the card may still be running
        const vis = await onScreen(page, '.hand .hcard.hinted');
        if (id === 'hero' && !heroShot) { heroShot = true; await page.screenshot({ path: `${out}/hand-${name}-step11.png` }); check(vis, `${name}: step 11: Rix (the glowing card) is on screen without scrolling the hand yourself`); }
        if (!vis) { check(false, `${name}: ${id}: the glowing hand card is off screen`); break; }
        await tap('.hand .hcard.hinted'); continue;
      }
      await tap('.hinted');
    }
    const order = await page.evaluate(() => Greed.tutorial.steps.map(s => s.id));
    check(seen.length === order.length, `${name}: Lesson 1 plays through by tapping what glows (${seen.length} of ${order.length} steps)`);
    await tap('[data-ui=tutend]'); await page.waitForTimeout(300);

    // ---- a normal game: redraws and moves keep the hand's place ----
    await page.click('[data-ui=setup]');
    await page.click('.mode:has(input[value=ai])');
    await page.fill('#seed', '42');
    await page.click('[data-ui=start]');
    for (let i = 0; i < 60; i++) {
      if (await page.$('[data-ui=revealdone]')) { await page.click('[data-ui=revealdone]'); continue; }
      const r = await page.evaluate(() => { const a = Greed._app, s = a.state; return a.engine.actor(s) === 0 && s.phase !== 'setup' && !!document.querySelector('.hand .hcard'); });
      if (r) break;
      const p = await page.$('.pick[data-act], .pk-body [data-act]'); if (p) { await p.click(); continue; }
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(2000); // let the AI's turn and the draw settle
    const v = await view(page);
    if (!v.carousel) check(true, `${name}: the whole hand fits on screen, nothing to keep`);
    else {
      const target = v.cards[Math.min(2, v.cards.length - 1)];
      await page.evaluate(u => { const h = document.querySelector('.hand'), c = h.querySelector(`[data-sel="${u}"]`); h.style.scrollBehavior = 'auto'; h.style.scrollSnapType = 'none'; h.scrollLeft = c.offsetLeft + c.offsetWidth / 2 - h.clientWidth / 2; h.style.scrollSnapType = ''; h.style.scrollBehavior = ''; }, target);
      await page.waitForTimeout(200);
      const a = await view(page);
      const seq = await page.evaluate(async () => { const xs = []; Greed._ui.render(); xs.push(document.querySelector('.hand').scrollLeft); for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 50)); xs.push(document.querySelector('.hand').scrollLeft); } return xs.map(Math.round); });
      // a few px of scroll-snap settling is fine; the old bug jumped to 0 and slid back
      check(seq.every(x => Math.abs(x - a.x) <= 8), `${name}: a redraw leaves the hand where it was, no snap back to the first card (${a.x}: ${seq.join(',')})`);
      // a move that takes a card out of the hand: play or stash the first card (not the one in the middle)
      const moved = await page.evaluate(mid => {
        for (let i = 0; i < 4; i++) {
          const a = Greed._app, s = a.state, A = a.engine.legalActions(s);
          const m = A.find(x => x.uid && x.uid !== mid && s.players[0].hand.includes(x.uid) && ['play', 'draw'].includes(x.type) && !x.target);
          if (m) { Greed._ui.act(m); return m.type + ' ' + (m.mode || '') + ' ' + m.uid; }
          const stay = A.find(x => x.type === 'dungeon' && x.mode === 'stay') || A.find(x => x.type === 'draw' && x.mode === 'none');
          if (!stay) return null; Greed._ui.act(stay);
        }
        return null;
      }, a.mid);
      await page.waitForTimeout(600);
      const b = await view(page);
      if (moved && b.cards.includes(a.mid)) check(b.mid === a.mid, `${name}: after a move (${moved}) the same card is still in the middle (${a.mid} then ${b.mid})`);
      else check(true, `${name}: no hand move to try from here (${moved || 'none'})`);
      await page.screenshot({ path: `${out}/hand-${name}-kept.png` });
    }
    await page.close();
  }
  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(fails.length ? `\n${fails.length} failed` : '\nall hand checks passed');
  process.exit(fails.length ? 1 : 0);
})();
