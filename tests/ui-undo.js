// Hot-seat Undo check: after the device is handed over, Undo must not step back into the
// other player's moves (that showed their hand). Also checks the end-turn confirm.
// Run: node tests/ui-undo.js   (needs dist/index.html, run python3 build.py first)
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('file://' + path.join(__dirname, '..', 'dist', 'index.html'));
  await page.waitForSelector('[data-ui=start]');
  await page.fill('#seed', '11');
  if (await page.isChecked('#solo')) await page.uncheck('#solo');
  await page.click('.mode:has(input[value=hotseat])'); // Hot-seat, not Play vs AI
  await page.click('[data-ui=start]');
  let fails = 0, handoffs = 0, ownUndo = 0, confirms = 0;
  const ok = (name, cond) => { console.log((cond ? 'ok   ' : 'FAIL ') + name); if (!cond) fails++; };
  const undoDisabled = async () => { const b = await page.$('[data-ui=undo]'); return b ? b.evaluate(x => x.disabled) : true; }; // setup screens have no Undo at all
  const actor = () => page.evaluate(() => Greed._app.engine.actor(Greed._app.state));
  let lastActor = null;
  for (let i = 0; i < 400 && handoffs < 6; i++) {
    if (await page.$('.win')) break;
    if (await page.$('[data-ui=revealdone]')) { await page.click('[data-ui=revealdone]'); continue; }
    if (await page.$('[data-ui=reveal]')) {
      await page.click('[data-ui=reveal]');
      const a = await actor();
      if (lastActor !== null && a !== lastActor) {
        handoffs++;
        ok(`hand-off ${handoffs}: Undo is off right after the hand-off`, await undoDisabled());
      }
      lastActor = a;
      continue;
    }
    if (await page.$('.confirm-box[aria-label="Flee?"]')) { await page.click('[data-ui=confirmyes]'); continue; }
    if (await page.$('.confirm-box')) {
      confirms++;
      const txt = await page.textContent('.confirm-box');
      if (confirms === 1) ok('end-turn confirm names the creatures that can still attack', /can still attack/.test(txt));
      await page.click(confirms === 1 ? '[data-ui=confirmno]' : '[data-ui=confirmyes]');
      if (confirms === 1) ok('Keep playing closes the confirm', !(await page.$('.confirm-box')));
      continue;
    }
    if (await page.$('.scrim .inspect')) { await page.click('.x-close'); continue; }
    const before = await actor();
    const btns = await page.$$('[data-act]');
    if (!btns.length) { await page.waitForTimeout(30); continue; }
    // prefer the main button (end turn / draw / stay / pick) so turns move along
    const gold = await page.$$('.midbar [data-act], .pick[data-act], .tray.prompt [data-act]');
    await (gold.length ? gold[0] : btns[0]).click();
    if (!(await page.$('[data-ui=reveal]')) && !(await page.$('.confirm-box')) && (await actor()) === before && !(await page.$('.win')) && ownUndo < 3) {
      ownUndo++;
      ok('Undo works for your own move after the hand-off', !(await undoDisabled()));
    }
  }
  ok('saw at least 3 hand-offs', handoffs >= 3);
  ok('no page errors', !errors.length);
  if (errors.length) console.log(errors.join('\n'));
  await browser.close();
  console.log(fails ? `${fails} failed.` : 'All Undo checks passed.');
  process.exit(fails ? 1 : 0);
})();
