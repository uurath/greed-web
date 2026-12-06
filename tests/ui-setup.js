// Headless check of the new setup screens and move hints: the first-room reveal after the Hero
// picks, the Pokemon-style mulligan screen, the halo on move buttons, the hint star and its toggle.
// Seed 63 gives Player 1 an opening hand with no Hero (random test decks, bot picks). Was 99 until the
// Neutral Heroes joined the random decks (Nov 30 2026).
// Run: node tests/ui-setup.js [shots dir]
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
  const botPick = () => Greed._ui.act(Greed.makeSmartBot(Greed._app.engine, {})(Greed._app.state));
  for (const [name, ctx] of devices) {
    const page = await browser.newPage(ctx);
    page.on('pageerror', e => errors.push(name + ': ' + e.message));
    await page.goto('file://' + path.join(__dirname, '..', 'dist', 'index.html'));
    await page.waitForSelector('[data-ui=start]');
    await page.click('.mode:has(input[value=hotseat])');
    check(await page.isChecked('#solo'), `${name}: solo test mode on`);
    await page.fill('#seed', '86');
    await page.click('[data-ui=start]');
    await page.waitForSelector('.picker .pick');
    const pickHint = await page.waitForSelector('.pick.hint', { timeout: 4000 }).then(() => true, () => false);
    check(pickHint, `${name}: the Hero picker stars a suggested Hero`);
    await page.screenshot({ path: `${out}/setup-${name}-picker-hint.png` });
    await page.evaluate(botPick); await page.evaluate(botPick);
    await page.waitForSelector('.picker.reveal');
    const rooms = await page.$$eval('.rv .cf.enc', l => l.map(e => e.querySelector('.c-name').textContent));
    check(rooms.length === 2, `${name}: reveal shows both first rooms (${rooms.join(', ')})`);
    const hand = await page.evaluate(() => Greed._app.state.players[0].hand.length);
    check(!(await page.$('.hand .hcard')), `${name}: no hand on screen during the reveal (${hand} cards drawn, not shown)`);
    const rvHint = await page.$eval('.picker.reveal .pk-hint', p => p.textContent);
    const rvWait = await page.$$eval('.rv-did', l => l.map(e => e.textContent));
    check(/waits for that player's 1st turn/.test(rvHint) && rvWait.length === 2 && rvWait.every(t => /1st turn, after the draw/.test(t)), `${name}: reveal says each room's New Encounter waits for the 1st turn (Mitch, Nov 29 2026)`);
    await page.mouse.move(2, 2); // no hover zoom in the shot
    await page.waitForTimeout(1400);
    await page.screenshot({ path: `${out}/setup-${name}-reveal.png` });
    await page.click('[data-ui=revealdone]');
    await page.waitForSelector('.picker.mull');
    const mh = await page.$$eval('.picker.mull .cf', l => l.length);
    const noHero = await page.evaluate(() => { const s = Greed._app.state, e = Greed._app.engine; return !s.players[0].hand.some(u => e.def(s, u).type === 'Hero'); });
    check(mh === 7 && noHero, `${name}: mulligan screen shows the 7-card hand with no Hero`);
    check(await page.$eval('.picker.mull .btn[data-act]', b => getComputedStyle(b).animationName) === 'halo', `${name}: Mulligan button has the halo`);
    await page.screenshot({ path: `${out}/setup-${name}-mulligan.png` });
    let mulls = 0;
    let choiceSeen = false;
    while (await page.$('.picker.mull .btn[data-act]') && mulls < 40) {
      const labels = await page.$$eval('.picker.mull .btn[data-act]', l => l.map(b => b.textContent.trim()));
      if (!choiceSeen && labels[0] === 'Keep this hand') {
        choiceSeen = true;
        check(labels.length === 2 && /^Mulligan/.test(labels[1]), `${name}: a hand with a Hero can mulligan by choice (${labels.join(' / ')})`);
        await page.screenshot({ path: `${out}/setup-${name}-mulligan-choice.png` });
      }
      await page.click('.picker.mull .btn[data-act]'); mulls++;
    }
    check(choiceSeen, `${name}: Player 2 (Hero in hand) was offered Keep or Mulligan`);
    const st = await page.evaluate(() => { const s = Greed._app.state; return { mull: s.setup.mull, hands: s.players.map(P => P.hand.length), turn: s.turn, log: s.log.map(l => l.text).join('\n') }; });
    check(st.mull[0] >= 1, `${name}: Player 1 took ${st.mull[0]} mulligan(s), Player 2 ${st.mull[1]}`);
    check(/mulligans and reveals/.test(st.log), `${name}: the log shows the revealed hand`);
    const extra = Math.max(0, st.mull[0] - st.mull[1]);
    check(!extra || /extra card/.test(st.log), `${name}: Player 2 draws ${extra} extra`);
    await page.waitForSelector('.hand .hcard');
    // Proposed 2.4 (from Mitch, Nov 29 2026): the Chapter 1 room's New Encounter happens on your 1st turn, after the draw
    const order = await page.evaluate(() => { const L = Greed._app.state.log.map(l => l.text); return { t1: L.findIndex(x => /^--- Turn 1/.test(x)), ne: L.findIndex(x => /^New Encounter: /.test(x)), hands: L.findIndex(x => /'s party:/.test(x)) }; });
    check(order.hands >= 0 && order.t1 > order.hands && order.ne > order.t1, `${name}: the first room's New Encounter resolves on turn 1, after the opening hands (${JSON.stringify(order)})`);
    await page.click('[data-ui=drawer][data-d=log]');
    await page.waitForSelector('.drawer .log');
    await page.screenshot({ path: `${out}/setup-${name}-room-after-draw.png` });
    await page.click('[data-ui=closedrawer]');
    const halo = await page.$eval('.btn[data-act]', b => getComputedStyle(b).animationName).catch(() => 'none');
    check(halo === 'halo' || halo === 'halo-blood' || halo === 'halo-hint', `${name}: move buttons have the halo (${halo})`);
    const hint = await page.waitForSelector('.hint, .hinted', { timeout: 5000 }).then(() => true, () => false);
    check(hint, `${name}: a suggested move gets the star`);
    const sugg = await page.$eval('.t-sugg', e => e.hidden ? '' : e.textContent).catch(() => '');
    check(/^Suggested: /.test(sugg), `${name}: tray says "${sugg}"`);
    await page.screenshot({ path: `${out}/setup-${name}-board-hint.png` });
    // play by the hint until it points at a card, and snap that
    let cardHint = false;
    for (let i = 0; i < 12 && !cardHint; i++) {
      await page.waitForSelector('.hint, .hinted', { timeout: 5000 }).catch(() => {});
      if (await page.$('.hinted, .hinted-tgt')) { cardHint = true; break; }
      const moved = await page.evaluate(() => { const a = Greed._app; if (!a.hint || a.hint.state !== a.state || !a.hint.h) return false; Greed._ui.act(a.hint.h.action); return true; });
      if (!moved) { const b = await page.$('[data-act]'); if (!b) break; await b.click(); }
      if (await page.$('[data-ui=confirmyes]')) await page.click('[data-ui=confirmyes]');
      if (await page.$('[data-ui=reveal]')) await page.click('[data-ui=reveal]');
    }
    check(cardHint, `${name}: a hint marks the card that makes the move`);
    await page.screenshot({ path: `${out}/setup-${name}-board-hint2.png` });
    await page.click('[data-ui=hints]');
    await page.waitForTimeout(300);
    check(!(await page.$('.hint, .hinted, .hinted-tgt')), `${name}: Hints off removes the star`);
    check(await page.evaluate(() => JSON.parse(localStorage.getItem('greed.hints'))) === false, `${name}: Hints off is remembered`);
    await page.click('[data-ui=hints]');
    const hscroll = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!hscroll, `${name}: no sideways scroll`);
    await page.close();
  }
  await browser.close();
  if (errors.length) console.log('ERRORS:\n' + errors.join('\n'));
  console.log(fails.length || errors.length ? `${fails.length} checks failed` : 'All setup, mulligan and hint checks passed.');
  process.exit(fails.length || errors.length ? 1 : 0);
})();
