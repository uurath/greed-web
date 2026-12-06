// Saved game from older cards or rules: Resume stops at the first move that's no longer legal and now
// says so (code audit, Dec 2026), instead of quietly picking up at an earlier spot.
// Run: node tests/ui-save.js [screenshot dir]   (needs dist/index.html, run python3 build.py first)
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const out = process.argv[2] || path.join(__dirname, '..', 'shots');
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  let fails = 0; const errors = [];
  const ok = (name, cond) => { console.log((cond ? 'ok   ' : 'FAIL ') + name); if (!cond) fails++; };
  for (const [name, ctx] of [['desktop', { viewport: { width: 1280, height: 900 } }], ['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
    const page = await browser.newPage(ctx);
    page.on('pageerror', e => errors.push(name + ': ' + e.message));
    await page.goto('file://' + path.join(__dirname, '..', 'dist', 'index.html'));
    await page.waitForSelector('[data-ui=start]');
    await page.fill('#seed', '42');
    await page.click('[data-ui=start]');
    // play a few legal moves with the test bot so there is a save
    for (let i = 0; i < 12; i++) await page.evaluate(() => Greed._ui.act(Greed.makeSmartBot(Greed._app.engine, {})(Greed._app.state)));
    const n = await page.evaluate(() => Greed._app.actions.length);
    // an older save: same start, then a move this build no longer allows
    await page.evaluate(() => {
      const k = 'greed.save', s = JSON.parse(localStorage.getItem(k));
      s.actions.push({ type: 'play', uid: 'u999', label: 'Play a card that no longer exists' }, { type: 'endTurn' });
      localStorage.setItem(k, JSON.stringify(s));
    });
    await page.reload();
    await page.waitForSelector('[data-ui=resume]');
    await page.click('[data-ui=resume]');
    await page.waitForSelector('#flash:not([hidden])');
    const msg = await page.$eval('#flash', el => el.textContent);
    ok(`${name}: Resume says the save is from older cards (${msg})`, /older version of the cards or rules/.test(msg) && msg.includes(`move ${n} of ${n + 2}`));
    ok(`${name}: the game picked up after the ${n} legal moves`, (await page.evaluate(() => Greed._app.actions.length)) === n);
    await page.screenshot({ path: `${out}/save-${name}-older.png` });
    // a clean save resumes with no message
    await page.evaluate(() => { const k = 'greed.save', s = JSON.parse(localStorage.getItem(k)); s.actions = s.actions.slice(0, 5); localStorage.setItem(k, JSON.stringify(s)); });
    await page.reload();
    await page.waitForSelector('[data-ui=resume]');
    await page.evaluate(() => { const f = document.querySelector('#flash'); if (f) f.hidden = true; });
    await page.click('[data-ui=resume]');
    await page.waitForTimeout(300);
    ok(`${name}: a save that still plays resumes with no message`, await page.$eval('#flash', el => el.hidden).catch(() => true));
    await page.close();
  }
  ok('no page errors', errors.length === 0);
  if (errors.length) console.log(errors.join('\n'));
  await browser.close();
  console.log(fails ? `${fails} checks failed` : 'All save checks passed.');
  process.exitCode = fails ? 1 : 0;
})();
