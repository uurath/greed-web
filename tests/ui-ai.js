// Headless check of Play vs AI. Picks the mode and a level on the setup screen, plays your
// side with random taps, and checks the AI takes its own turns, never shows its hand or the
// pass-the-device screen, and that Hot-seat still starts as before.
// Run: node tests/ui-ai.js [shots dir] [level]
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const out = process.argv[2] || path.join(__dirname, '..', 'shots');
  const level = process.argv[3] || 'hard';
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
    check(!(await page.isVisible('.levels')), `${name}: AI levels hidden in Hot-seat`);
    check(await page.isVisible('#n1'), `${name}: Player 2 name shown in Hot-seat`);
    await page.click('.mode:has(input[value=ai])');
    await page.click(`.level:has(input[value=${level}])`);
    check(await page.isVisible('.levels'), `${name}: AI levels shown after picking Play vs AI`);
    check(!(await page.isVisible('#n1')), `${name}: Player 2 name hidden vs AI`);
    await page.screenshot({ path: `${out}/ai-${name}-setup.png` });
    await page.fill('#seed', '42');
    await page.click('[data-ui=start]');
    const st = await page.evaluate(() => ({ bot: Greed._app.bot, type: Greed._app.botType, solo: Greed._app.solo, p2: Greed._app.state.players[1].name }));
    check(st.bot && st.type === level && !st.solo, `${name}: game starts vs ${level} AI (${st.p2})`);
    let curtains = 0, aiHand = 0, aiHints = 0, shotMid = false, shotAi = false;
    const t0 = Date.now();
    for (let i = 0; i < 400 && Date.now() - t0 < 90000; i++) {
      if (await page.$('.win')) break;
      if (await page.$('[data-ui=revealdone]')) { await page.click('[data-ui=revealdone]'); continue; }
      if (await page.$('.curtain')) curtains++;
      const info = await page.evaluate(() => {
        const a = Greed._app, s = a.state;
        return { ai: a.engine.actor(s) === 1 && !s.winner, turn: s.turn, phase: s.phase,
          aiHandShown: [...document.querySelectorAll('.hcard')].some(el => s.players[1].hand.includes(el.dataset.sel)) };
      });
      if (info.aiHandShown) aiHand++;
      if (info.ai) {
        if (await page.$('.hint, .hinted, .t-sugg:not([hidden])')) aiHints++;
        if (!shotAi && info.turn >= 3 && info.phase !== 'setup') { shotAi = true; await page.screenshot({ path: `${out}/ai-${name}-thinking.png` }); }
        await page.waitForTimeout(120); continue;
      }
      if (!shotMid && info.turn >= 4 && info.phase === 'precombat') { shotMid = true; await page.screenshot({ path: `${out}/ai-${name}-midgame.png` }); }
      if (await page.$('.scrim .inspect')) { await page.click('.x-close'); continue; }
      if (await page.$('.confirm-box')) { await page.click('[data-ui=confirmyes]'); continue; }
      const can = await page.$$('.pick, .hcard.can, .unit.can, .mon.can, .tgt');
      if (can.length && Math.random() < 0.5) { await can[Math.floor(Math.random() * can.length)].click().catch(() => {}); continue; }
      const btns = await page.$$('[data-act]');
      if (!btns.length) { await page.waitForTimeout(50); continue; }
      await btns[Math.floor(Math.random() * btns.length)].click().catch(() => {});
    }
    const end = await page.evaluate(() => {
      const a = Greed._app;
      return { turn: a.state.turn, winner: a.state.winner, aiMoves: a.actions.filter((x, i) => a.engine.actor(a.history[i]) === 1).length };
    });
    check(aiHints === 0, `${name}: no move hints on the AI's turn`);
    check(curtains === 0, `${name}: no pass-the-device screen vs AI`);
    check(aiHand === 0, `${name}: the AI's hand is never shown`);
    check(end.aiMoves > 5, `${name}: the AI made ${end.aiMoves} moves, game reached turn ${end.turn}${end.winner ? ', winner Player ' + (end.winner.player + 1) : ''}`);
    const hscroll = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!hscroll, `${name}: no sideways scroll`);
    // Hot-seat still works: back to the menu, pick Hot-seat, turn off solo, start
    if (await page.$('.scrim .x-close')) await page.click('.scrim .x-close');
    await page.click(await page.$('.win') ? '.win-box [data-ui=setup]' : '.topbar [data-ui=setup]');
    await page.click('.mode:has(input[value=hotseat])');
    if (await page.isChecked('#solo')) await page.click('label[for=solo]');
    await page.click('[data-ui=start]');
    const hs = await page.evaluate(() => ({ bot: Greed._app.bot, p2: Greed._app.state.players[1].name }));
    check(!hs.bot && hs.p2 === 'Mitch', `${name}: Hot-seat starts with two human players (${hs.p2})`);
    check(!!(await page.$('.curtain, .picker')), `${name}: Hot-seat shows the picker or pass-the-device screen`);
    await page.close();
  }
  await browser.close();
  if (errors.length) { console.log('ERRORS:\n' + errors.join('\n')); fails.push('page errors'); }
  console.log(fails.length ? `${fails.length} failed` : 'All passed.');
  process.exit(fails.length ? 1 : 0);
})();
