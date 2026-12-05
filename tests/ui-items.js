// Screenshots for the big item patch (Proposed 3.0): the new cards in the collection, and a live
// game in the Reaction Phase where a Trap, Guard or Gear Reaction is on offer, with its hint.
// Run: node tests/ui-items.js [shots dir]   (needs dist/index.html: python3 build.py)
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const out = process.argv[2] || path.join(__dirname, '..', 'shots');
  require('fs').mkdirSync(out, { recursive: true });
  const url = 'file://' + path.join(__dirname, '..', 'dist', 'index.html');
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
    // collection: the new Traps and Spells, then Pocket Pistol big
    await page.goto(url + '#collection?type=Trap~Spell&sort=cost');
    await page.waitForSelector('.coll-tile');
    const names = await page.$$eval('.coll-tile', l => l.map(e => e.textContent));
    check(names.some(t => /Gummy Grenade/.test(t)) && names.some(t => /Flame Blast/.test(t)), `${name}: collection lists the new Traps and Spells`);
    await page.screenshot({ path: `${out}/items-${name}-traps-spells.png` });
    await page.goto('about:blank'); await page.goto(url + '#collection?q=pistol&card=pocket-pistol');
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}/items-${name}-pocket-pistol.png` });

    // a hot-seat game driven by the test bot until a Trap or Gear Reaction is the hinted move
    await page.goto(url);
    await page.waitForSelector('[data-ui=start]');
    await page.click('.mode:has(input[value=hotseat])');
    await page.fill('#seed', process.env.SEED || '11');
    await page.click('[data-ui=start]');
    let shot = false;
    for (let i = 0; i < 900 && !shot; i++) {
      if (await page.$('[data-ui=revealdone]')) { await page.click('[data-ui=revealdone]'); continue; }
      if (await page.$('.banner [data-ui=banner]')) { await page.click('.banner [data-ui=banner]'); continue; }
      if (await page.$('.recap button[data-ui=recapok]')) { await page.click('.recap button[data-ui=recapok]'); continue; }
      const st = await page.evaluate(() => { const a = Greed._app, s = a.state; if (!s || s.winner) return { over: true };
        const A = a.engine.legalActions(s); return { react: s.phase === 'reaction' && A.some(x => x.type === 'spring' || x.type === 'cardReaction') }; });
      if (st.over) break;
      if (st.react) {
        await page.waitForTimeout(1500);
        const sugg = await page.evaluate(() => { const el = document.querySelector('.t-sugg'); return el && !el.hidden ? el.textContent : ''; });
        if (/^Suggested: (?!Done)/.test(sugg) && /Spring|Guard|Hide|Deflect|Sabotage/.test(sugg)) {
          await page.screenshot({ path: `${out}/items-${name}-reaction-hint.png` });
          check(true, `${name}: Reaction hint shown: ${sugg.slice(0, 160)}`);
          shot = true; break;
        }
      }
      await page.evaluate(() => { const a = Greed._app; a.confirm = null; Greed._ui.act(Greed.makeSmartBot(a.engine, {})(a.state)); });
      await page.waitForTimeout(30);
    }
    check(shot, `${name}: reached a Trap or Gear Reaction with a hint`);
    await page.close();
  }
  check(!errors.length, 'no page errors ' + errors.join(' | '));
  await browser.close();
  process.exit(fails.length ? 1 : 0);
})();
