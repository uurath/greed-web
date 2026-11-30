// Screenshots for the Undo and private-log PR (not a CI test).
// Run: node tests/shots-undo.js   (needs dist/index.html; writes shots/undo-*.png)
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const out = path.join(__dirname, '..', 'shots');
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  for (const [tag, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }]]) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 2, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
    const page = await ctx.newPage();
    await page.goto('file://' + path.join(__dirname, '..', 'dist', 'index.html'));
    await page.waitForSelector('[data-ui=start]');
    await page.fill('#seed', '11');
    if (await page.isChecked('#solo')) await page.uncheck('#solo');
    await page.click('.mode:has(input[value=hotseat])');
    await page.click('[data-ui=start]');
    // play by the engine until the 2nd player has drawn on turn 2 (their room looks at the top 3 then)
    let shotUndo = false, shotLog = false;
    for (let i = 0; i < 300 && !(shotUndo && shotLog); i++) {
      if (await page.$('[data-ui=revealdone]')) { await page.click('[data-ui=revealdone]'); continue; }
      if (await page.$('[data-ui=reveal]')) { await page.click('[data-ui=reveal]'); continue; }
      if (await page.$('.confirm-box')) { await page.click('[data-ui=confirmyes]'); continue; }
      if (await page.$('.banner [data-ui=banner]')) { await page.click('.banner [data-ui=banner]'); continue; }
      const st = await page.evaluate(() => { const a = Greed._app, s = a.state; return { turn: s.turn, phase: s.phase, active: s.active, actor: a.engine.actor(s), pending: !!s.pending, last: a.actions.length ? a.actions[a.actions.length - 1].type : null }; });
      if (!shotUndo && st.turn === 2 && st.phase !== 'draw' && st.last === 'draw' && !st.pending) {
        await page.click('[data-ui=undo]', { force: true });
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(out, `undo-${tag}-blocked.png`) });
        shotUndo = true;
      }
      if (shotUndo && !shotLog && st.turn === 3 && st.phase === 'draw' && !st.pending) {
        await page.evaluate(() => { const f = document.getElementById('flash'); if (f) f.hidden = true; });
        await page.click('[data-ui=drawer][data-d=log]');
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(out, `undo-${tag}-private-log.png`) });
        await page.click('.x-close').catch(() => {});
        shotLog = true;
        continue;
      }
      // move along: draw, stay, end turn
      await page.evaluate(() => {
        const a = Greed._app, A = a.engine.legalActions(a.state);
        const pick = A.find(x => x.type === 'choose') || A.find(x => x.type === 'draw' && x.mode === 'none') || A.find(x => x.type === 'dungeon' && x.mode === 'stay') ||
          A.find(x => x.type === 'endTurn') || A.find(x => x.type === 'doneReacting') || A.find(x => x.type === 'doneAttacking') || A[0];
        Greed._ui.act(pick);
      });
    }
    console.log(tag, 'undo shot', shotUndo, 'log shot', shotLog);
    await ctx.close();
  }
  await browser.close();
})();
