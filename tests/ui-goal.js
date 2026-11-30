// The goal on screen in a normal game: the race bar shows both players' loot against the win,
// tapping it opens How to win (with this game's numbers), and a move hint says why it's good.
// Run: node tests/ui-goal.js [shots dir]   (DSF=2 for screenshots people will look at)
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
    ['desktop', { viewport: { width: 1280, height: 860 }, deviceScaleFactor: DSF }],
    ['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true }],
  ];
  for (const [name, ctx] of devices) {
    const page = await browser.newPage(ctx);
    page.on('pageerror', e => errors.push(name + ': ' + e.message));
    await page.goto('file://' + path.join(__dirname, '..', 'dist', 'index.html'));
    await page.evaluate(() => localStorage.setItem('greed.hints', 'true'));
    await page.reload();
    await page.waitForSelector('[data-ui=start]');
    await page.click('.mode:has(input[value=ai])');
    await page.fill('#seed', '42');
    await page.click('[data-ui=start]');
    // through setup: pick the first starting Hero, keep the hand, close the reveal
    for (let i = 0; i < 30; i++) {
      if (await page.$('.race')) break;
      const b = await page.$('[data-ui=revealdone], .pick[data-act], .tray .btn[data-act], .pk-acts .btn[data-act]');
      if (b) await b.click().catch(() => {});
      await page.waitForTimeout(250);
    }
    await page.waitForSelector('.race');
    const race = await page.evaluate(() => {
      const s = Greed._app.state, r = document.querySelector('.race');
      return { text: r.textContent.replace(/\s+/g, ' ').trim(), loot: s.players.map(P => P.loot), label: r.getAttribute('aria-label'), win: Greed._app.engine.cfg.winLoot };
    });
    check(race.text.includes(String(race.loot[0])) && race.text.includes(String(race.loot[1])) && /Race to/.test(race.text), `${name}: race bar shows both players' loot (${race.text})`);
    check(new RegExp(`needs ${race.win - race.loot[0]} more`).test(race.label), `${name}: race bar says how much you still need (${race.label})`);
    // a hint with its reason (your move, hints on)
    let why = '';
    for (let i = 0; i < 40 && !why; i++) {
      why = await page.evaluate(() => { const g = document.querySelector('.t-sugg:not([hidden])'); return g ? g.textContent : ''; });
      if (!why) await page.waitForTimeout(250);
    }
    check(/^Suggested: .+\. Why: /.test(why), `${name}: the move hint says why (${why.slice(0, 120)})`);
    await page.screenshot({ path: `${out}/goal-${name}-board.png` });
    await page.click('.race');
    await page.waitForSelector('.goal-box');
    const g = await page.textContent('.goal-box');
    check(new RegExp(`end your own turn with ${race.win} loot`).test(g) && /start their turn with 0 loot/.test(g), `${name}: How to win says the goal and the loss`);
    check(/Rewards:/.test(g) && /Hero kills:/.test(g) && /Start Phase:/.test(g) && /Hit their Stash:/.test(g), `${name}: How to win lists where loot comes from and goes`);
    await page.screenshot({ path: `${out}/goal-${name}-howtowin.png` });
    await page.click('.goal-box [data-ui=confirmno]');
    check(!(await page.$('.goal-box')), `${name}: Got it closes How to win`);
    await page.close();
  }
  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(fails.length ? `\n${fails.length} failed` : '\nall goal UI checks passed');
  process.exit(fails.length ? 1 : 0);
})();
