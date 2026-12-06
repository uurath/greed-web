// Headless check of the board polish (src/board.js), desktop and phone, vs the AI with the test
// bot playing your side: the Stash box and the open Stash, the treasure chest loot counter,
// stat totals with their breakdown (hover, hold, selected), Hero frames, the card draw effect,
// the Trap effect and the recap cards after combat. Takes screenshots.
// Run: node tests/ui-board.js [shots dir]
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
    await page.click('.mode:has(input[value=ai])');
    await page.fill('#seed', '42');
    await page.click('[data-ui=start]');
    await page.evaluate(() => {
      window.__seen = {};
      new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => {
        if (!n.classList) return;
        ['fx-draw', 'fx-trap', 'fx-puff', 'fx-coin', 'recap'].forEach(c => { if (n.classList.contains(c) || (n.querySelector && n.querySelector('.' + c))) __seen[c] = (__seen[c] || 0) + 1; });
      }))).observe(document.body, { childList: true, subtree: true });
    });
    const best = () => page.evaluate(() => { const a = Greed._app; a.confirm = null; Greed._ui.act(Greed.makeSmartBot(a.engine, {})(a.state)); });
    const info = () => page.evaluate(() => { const a = Greed._app, s = a.state; return { ai: a.engine.actor(s) === 1 && !s.winner, turn: s.turn, phase: s.phase, win: !!s.winner }; });
    let shotRecap = false, shotHover = false, drawSeen = false;
    const t0 = Date.now();
    for (let i = 0; i < 700 && Date.now() - t0 < 150000; i++) {
      if (await page.$('[data-ui=revealdone]')) { await page.click('[data-ui=revealdone]'); continue; }
      const st = await info();
      if (st.win || st.turn >= 9) break;
      if (st.ai) { await page.waitForTimeout(80); continue; }
      if (await page.$('.banner')) await page.click('.banner [data-ui=banner]');
      if (!shotRecap && await page.$('.recap .rc-card')) {
        shotRecap = true;
        await page.waitForTimeout(900);
        const n = await page.$$eval('.recap .rc-card', l => l.length);
        const tags = await page.$$eval('.recap .rc-tag', l => l.map(e => e.textContent));
        check(n > 0, `${name}: recap cards pop up after combat (${n}: ${tags.join(', ')})`);
        await page.screenshot({ path: `${out}/board-${name}-recap.png` });
        await page.click('.recap button[data-ui=recapok]');
        check(!(await page.$('.recap')), `${name}: Got it closes the recap`);
      }
      if (await page.$('.recap')) await page.click('.recap button[data-ui=recapok]');
      if (!drawSeen && st.phase === 'draw') {
        const drawI = await page.evaluate(() => Greed._app.actions_now.findIndex(a => a.type === 'draw' && !a.uid));
        if (drawI >= 0) {
          await page.click(`[data-act="${drawI}"]`);
          await page.waitForTimeout(500);
          drawSeen = true;
          check(!!(await page.$('#fxl .fx-draw')), `${name}: a drawn card flies in (pops up in the middle first)`);
          await page.screenshot({ path: `${out}/board-${name}-draw.png` });
          await page.waitForTimeout(1300);
          check(!(await page.$('#fxl .fx-draw')) && !(await page.$('.hcard.fx-arriving')), `${name}: the drawn card lands in the hand`);
          continue;
        }
      }
      if (!shotHover && st.turn >= 4 && st.phase === 'precombat' && await page.$('[data-plate="0"]') && (await page.$$('.half.bot .unit')).length) {
        shotHover = true;
        const unit = await page.$('.half.bot .unit');
        const badge = await unit.$eval('.bdg.atk', e => e.getAttribute('title'));
        check(/^Attack \d+: Printed \d+/.test(badge), `${name}: the Attack badge spells out its total ("${badge}")`);
        if (name === 'desktop') {
          await unit.hover();
          await page.waitForTimeout(150);
          const sheet = await page.$eval('.preview', e => !e.hidden && !!e.querySelector('.statsheet'));
          check(sheet, 'desktop: hovering a creature shows the card and its stat breakdown');
          await page.screenshot({ path: `${out}/board-${name}-stats.png` });
          await page.mouse.move(5, 5);
        } else {
          const box = await unit.boundingBox();
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await page.dispatchEvent('.half.bot .unit', 'pointerdown', { pointerType: 'touch', clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 });
          await page.waitForTimeout(550);
          check(await page.$eval('.peek', e => !e.hidden && !!e.querySelector('.statsheet')), 'phone: holding a creature shows the card and its stat breakdown');
          await page.screenshot({ path: `${out}/board-${name}-stats.png` });
          await page.dispatchEvent('.half.bot .unit', 'pointerup', { pointerType: 'touch' });
          await page.waitForTimeout(500);
        }
        // selected: the tray shows the totals with what changed them
        const can = await page.$('.half.bot .unit.can');
        if (can) {
          await can.click();
          check(!!(await page.$('.tray .t-stats')), `${name}: selecting a creature shows its stat line in the tray`);
          await page.click('[data-ui=deselect]');
        }
        // frames: Heroes framed, Companions plain
        const tiers = await page.evaluate(() => [...document.querySelectorAll('.unit')].map(el => {
          const o = Greed._app.state.objs[el.dataset.unit], d = Greed._app.engine.def(Greed._app.state, el.dataset.unit);
          return [d.type, el.classList.contains('tier-elite') || el.classList.contains('tier-legend'), !!el.querySelector('.crest')];
        }));
        check(tiers.every(([t, f, c]) => (t === 'Hero') === f && f === c), `${name}: Heroes have the gold frame and crest, Companions don't (${tiers.length} creatures)`);
        // chest
        const chest = await page.evaluate(() => { const el = document.querySelector('[data-plate="0"] .purse'); return { cls: el.className, n: el.querySelector('.loot-n').textContent, loot: Greed._app.state.players[0].loot }; });
        check(+chest.n === chest.loot && /lvl-\d/.test(chest.cls), `${name}: the chest shows ${chest.loot} loot (${chest.cls})`);
        // Stash: put two cards in with Manual fixes, then open it
        await page.evaluate(() => {
          const a = Greed._app, s = a.state, h = s.players[0].hand.slice(0, 2);
          h.forEach(u => Greed._ui.act({ type: 'manual', op: 'move', uid: u, zone: 'stash', by: 0 }));
        });
        const minis = await page.$$eval('[data-plate="0"] .stashbox .sb-card', l => l.length);
        const stashN = await page.evaluate(() => Greed._app.state.players[0].stash.length);
        check(minis === Math.min(stashN, name === 'phone' ? 6 : 6) && stashN >= 2, `${name}: the Stash box shows its cards face up (${minis} of ${stashN})`);
        await page.click('[data-plate="0"] .stashbox');
        check(!!(await page.$('.stashview .sv-card')), `${name}: tapping the Stash box opens it with big cards`);
        await page.screenshot({ path: `${out}/board-${name}-stash.png` });
        if (name === 'desktop') {
          await page.hover('.stashview .sv-card');
          await page.waitForTimeout(150);
          check(await page.$eval('.preview', e => !e.hidden && !!e.querySelector('.cf')), 'desktop: Stash cards magnify on hover');
          await page.mouse.move(5, 5);
        }
        await page.keyboard.press('Escape');
        check(!(await page.$('.stashview')), `${name}: Escape closes the Stash`);
        continue;
      }
      await best();
      await page.waitForTimeout(40);
    }
    // Trap effect: feed the effect a spring line the way the log writes it (the effect reads its event, l.ev)
    await page.evaluate(() => {
      const s = Greed._app.state, p = Object.assign({}, s, { log: s.log.slice(0, -1) });
      const mine = Object.values(s.objs).filter(o => o.kind === 'card' && o.owner === 1), card = mine.find(o => /trap|spike|grenade/.test(o.id)) || mine[0];
      Greed.board.afterRender(p, Object.assign({}, s, { log: s.log.slice(0, -1).concat([{ text: 'AI springs Rusty Bear Trap.', p: 1, ev: { t: 'spring', u: card.uid } }, { text: 'AI sets a Trap face down.', p: 1, ev: { t: 'setTrap' } }]) }));
    });
    await page.waitForTimeout(350);
    check(!!(await page.$('#fxl .fx-trap')), `${name}: springing a Trap darkens the room and snaps the jaws`);
    check(!!(await page.$('#fxl .fx-puff')), `${name}: setting a Trap puffs a shadow over the Trap row`);
    await page.screenshot({ path: `${out}/board-${name}-trap.png` });
    await page.waitForTimeout(1800);
    check(!(await page.$('#fxl .fx-trap')), `${name}: the Trap effect clears`);
    const seen = await page.evaluate(() => window.__seen);
    check((seen['fx-coin'] || 0) > 0, `${name}: coins jump out of the chest on a loot gain`);
    const hscroll = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!hscroll, `${name}: no sideways scroll`);
    await page.mouse.move(2, 2);
    await page.evaluate(() => { document.querySelectorAll('.recap, .banner').forEach(e => e.remove()); const pv = document.querySelector('.preview'); if (pv) pv.hidden = true; });
    await page.screenshot({ path: `${out}/board-${name}-table.png` });
    await page.close();
  }
  await browser.close();
  if (errors.length) console.log('Page errors:\n' + errors.join('\n'));
  console.log(fails.length || errors.length ? `${fails.length} checks failed` : 'All board checks passed.');
  process.exit(fails.length || errors.length ? 1 : 0);
})();
