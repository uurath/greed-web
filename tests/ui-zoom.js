// Headless check of the starting-Hero picker and card zoom.
// Desktop: hover a hand card, a big copy shows above it. Phone: hold a card, a big copy
// shows; letting go closes it and does not count as a tap. Run: node tests/ui-zoom.js [shots dir]
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const out = process.argv[2] || path.join(__dirname, '..', 'shots');
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const fails = [], errors = [];
  const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails.push(msg); };
  const devices = [
    ['desktop', { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 }],
    ['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
  ];
  for (const [name, ctx] of devices) {
    const page = await browser.newPage(ctx);
    page.on('pageerror', e => errors.push(name + ': ' + e.message));
    await page.goto('file://' + path.join(__dirname, '..', 'dist', 'index.html'));
    await page.waitForSelector('[data-ui=start]');
    await page.fill('#seed', '42');
    await page.click('[data-ui=start]');
    await page.waitForSelector('.picker .pick');
    const n = await page.$$eval('.pick', l => l.length);
    check(n >= 1, `${name}: picker shows ${n} Heroes for Player 1`);
    await page.screenshot({ path: `${out}/zoom-${name}-picker.png` });
    if (name === 'desktop') {
      await page.hover('.pick:nth-child(2)'); await page.waitForTimeout(250);
      check(await page.$eval('.preview', e => !e.hidden), 'desktop: hovering a picker card shows the zoom');
    }
    await page.click('.pick'); // Player 1 picks
    await page.waitForSelector('.picker .pick');
    check(/Mitch/.test(await page.textContent('.pk-body h2')), `${name}: Player 2 picks next`);
    await page.click('.pick');
    await page.waitForSelector('[data-ui=revealdone]');
    await page.click('[data-ui=revealdone]');
    while (await page.$('.picker.mull [data-act]')) await page.click('.picker.mull [data-act]');
    await page.waitForSelector('.hand .hcard');
    const party = await page.evaluate(() => Greed._app.state.players.map(P => P.party.length));
    check(party[0] === 1 && party[1] === 1, `${name}: each player starts with 1 Hero (${party})`);
    const deckOk = await page.evaluate(() => Greed._app.state.players.every(P => P.deck.length + P.hand.length + P.party.length + P.stash.length + P.exhausted.length + P.traps.length === 40));
    check(deckOk, `${name}: 40 cards each after setup`);
    const card = (await page.$$('.hand .hcard'))[2] || (await page.$('.hand .hcard'));
    const cb = await card.boundingBox();
    if (name === 'desktop') {
      await card.hover(); await page.waitForTimeout(300);
      const pv = await page.$eval('.preview', e => ({ hidden: e.hidden, r: e.querySelector('.cf') && e.querySelector('.cf').getBoundingClientRect().toJSON() }));
      check(!pv.hidden && pv.r && pv.r.width > cb.width * 1.6, `desktop: hand card zooms to ${pv.r && Math.round(pv.r.width)}px (hand card ${Math.round(cb.width)}px)`);
      check(pv.r && pv.r.bottom <= cb.y + 4, 'desktop: zoom sits above the hand card');
      await page.screenshot({ path: `${out}/zoom-desktop-hand.png` });
    } else {
      const x = cb.x + cb.width / 2, y = cb.y + cb.height * 0.4;
      const fire = type => page.evaluate(([type, x, y]) => {
        const el = document.elementFromPoint(x, y);
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', clientX: x, clientY: y, isPrimary: true }));
      }, [type, x, y]);
      const selBefore = await page.evaluate(() => Greed._app.sel);
      await fire('pointerdown'); await page.waitForTimeout(550);
      const pk = await page.$eval('.peek', e => ({ hidden: e.hidden, w: e.querySelector('.cf') ? e.querySelector('.cf').getBoundingClientRect().width : 0 }));
      check(!pk.hidden && pk.w > cb.width * 2.5, `phone: holding a hand card zooms it to ${Math.round(pk.w)}px (hand card ${Math.round(cb.width)}px)`);
      await page.screenshot({ path: `${out}/zoom-phone-hold.png` });
      await fire('pointerup'); await page.mouse.click(x, y);
      await page.waitForTimeout(100);
      check(await page.$eval('.peek', e => e.hidden), 'phone: letting go closes the zoom');
      check(await page.evaluate(() => Greed._app.sel) === selBefore && !(await page.$('.scrim .inspect')), 'phone: the hold did not count as a tap');
      // a quick tap still works as before
      await fire('pointerdown'); await fire('pointerup'); await page.mouse.click(x, y); await page.waitForTimeout(100);
      const tapped = await page.evaluate(() => !!Greed._app.sel || !!Greed._app.inspect);
      check(tapped, 'phone: a quick tap still selects or opens the card');
      check(await page.$eval('.peek', e => e.hidden), 'phone: no zoom left open after a quick tap');
      await page.screenshot({ path: `${out}/zoom-phone-board.png` });
    }
    const hscroll = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!hscroll, `${name}: no sideways page scroll`);
    await page.close();
  }
  await browser.close();
  if (errors.length) console.log('Page errors:\n' + errors.join('\n'));
  console.log(fails.length || errors.length ? `${fails.length} checks failed` : 'All zoom and picker checks passed.');
  process.exitCode = fails.length || errors.length ? 1 : 0;
})();
