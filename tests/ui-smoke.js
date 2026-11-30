// Headless browser smoke test: opens the built page, starts a game, clicks
// random moves, takes screenshots. Run: node tests/ui-smoke.js [screenshot dir]
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const out = process.argv[2] || path.join(__dirname, '..', 'shots');
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  for (const [name, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const page = await browser.newPage(name === 'phone' ? { viewport: vp, isMobile: true, hasTouch: true } : { viewport: vp });
    page.on('pageerror', e => errors.push(name + ': ' + e.message));
    page.on('console', m => { if (m.type() === 'error' && !/fonts|ERR_/.test(m.text())) errors.push(name + ' console: ' + m.text()); });
    await page.goto('file://' + path.join(__dirname, '..', 'dist', 'index.html'));
    await page.waitForSelector('[data-ui=start]');
    await page.screenshot({ path: `${out}/${name}-setup.png` });
    await page.fill('#seed', '42');
    await page.click('[data-ui=start]');
    let clicks = 0, confirms = 0;
    for (let i = 0; i < 160; i++) {
      if (await page.$('.win')) break;
      if (await page.$('[data-ui=revealdone]')) { await page.click('[data-ui=revealdone]'); continue; }
      if (await page.$('.scrim .inspect')) { await page.click('.x-close'); continue; }
      if (await page.$('.recap')) { await page.click('.recap button[data-ui=recapok]'); continue; }
      if (await page.$('.stashview')) { await page.keyboard.press('Escape'); continue; }
      if (await page.$('.confirm-box')) { confirms++; await page.click(Math.random() < 0.8 ? '[data-ui=confirmyes]' : '[data-ui=confirmno]'); continue; }
      const can = await page.$$('.hcard.can, .unit.can, .mon.can, .tgt');
      if (can.length && Math.random() < 0.5) { await can[Math.floor(Math.random() * can.length)].click(); continue; }
      const btns = await page.$$('[data-act]');
      if (!btns.length) { await page.waitForTimeout(50); continue; }
      await btns[Math.floor(Math.random() * btns.length)].click(); clicks++;
      if (i === 12) await page.screenshot({ path: `${out}/${name}-midgame.png` });
    }
    const hscroll = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    await page.screenshot({ path: `${out}/${name}-end.png` });
    console.log(name, 'clicks', clicks, 'end-turn confirms', confirms, 'turn', await page.evaluate(() => Greed._app.state.turn), 'h-scroll', hscroll);
    await page.close();
  }
  await browser.close();
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'No page errors.');
})();
