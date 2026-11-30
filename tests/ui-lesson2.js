// Lesson 2 in the browser: start it from the menu, follow the coach by tapping what it lights up,
// take one choice on desktop and the other on the phone, and check that only the taught moves
// are on offer, a reload resumes at the same step, and the lesson ends with your win.
// Run: node tests/ui-lesson2.js [shots dir]   (DSF=2 for screenshots people will look at)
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
  const SHOTS = { intro: 1, look: 1, kill: 1, laststand: 1, allin: 1, after: 1, hunt: 1, stash: 1, result: 1, end: 1 };
  const PICK = { desktop: 0, phone: 1 };
  const url = 'file://' + path.join(__dirname, '..', 'dist', 'index.html');
  for (const [name, ctx] of devices) {
    const page = await browser.newPage(ctx);
    page.on('pageerror', e => errors.push(name + ': ' + e.message));
    await page.goto(url);
    await page.waitForSelector('[data-ui=lesson][data-lesson=drain]');
    await page.click('[data-ui=lesson][data-lesson=drain]');
    const L = 'Greed.lessons[Greed._app.tut.lesson]';
    const stepId = () => page.evaluate(L => { const a = Greed._app; return a.tut && a.tutShow ? eval(L).steps[a.tut.i].id : null; }, L);
    const seen = [];
    let resumed = false, guard = 0;
    while (guard++ < 500) {
      const id = await stepId();
      if (!id) { await page.waitForTimeout(120); continue; }
      if (seen[seen.length - 1] !== id) {
        seen.push(id);
        await page.waitForTimeout(350);
        if (SHOTS[id]) await page.screenshot({ path: `${out}/lesson2-${name}-${id}.png` });
      }
      const st = await page.evaluate(L => { const a = Greed._app, s = a.state; return { kind: eval(L).steps[a.tut.i].kind, n: a.actions_now.length, turn: s.turn, label: (document.querySelector('.co-n') || {}).textContent || '', win: !!document.querySelector('.win-box:not(.coach-box)') }; }, L);
      if (id === 'intro') check(/^Lesson 2 · 1 of \d+/.test(st.label) && st.turn === 17, `${name}: Lesson 2 opens on turn 17 (${st.label})`);
      if (st.kind === 'do' && st.n !== 1) check(false, `${name}: ${id}: only the taught move is allowed (${st.n})`);
      if (id === 'look' && !resumed) {
        resumed = true;
        await page.reload(); await page.waitForSelector('[data-ui=tutresume]');
        await page.click('[data-ui=tutresume]');
        await page.waitForSelector('.coach[data-step="look"]', { timeout: 4000 }).then(() => check(true, `${name}: reload, Resume lesson, back on the same step`), () => check(false, `${name}: resume lands on the same step`));
        continue;
      }
      if (st.kind === 'choice') {
        const opts = await page.$$eval('.coach [data-ui=tutpick]', b => b.map(x => x.textContent));
        check(opts.length === 2, `${name}: ${id}: 2 choices (${opts.map(t => t.slice(0, 24)).join(' / ')})`);
        await page.click(`.coach [data-ui=tutpick][data-k="${PICK[name]}"]`);
        await page.waitForTimeout(200); continue;
      }
      if (id === 'result') check(!st.win, `${name}: the game-over box waits until the lesson's last page`);
      if (st.kind === 'info') { await page.click('[data-ui=tutnext]'); continue; }
      if (st.kind === 'end') break;
      const before = await page.evaluate(() => JSON.stringify([Greed._app.tut.i, Greed._app.actions.length]));
      for (let k = 0; k < 4; k++) {
        if (await page.evaluate(b => JSON.stringify([Greed._app.tut.i, Greed._app.actions.length]) !== b, before)) break;
        const btn = await page.$('.btn.hint[data-act]:visible, .pick.hint[data-act]');
        if (btn) { await btn.scrollIntoViewIfNeeded(); await btn.click(); await page.waitForTimeout(150); continue; }
        const tgt = await page.$('.hinted-tgt');
        if (tgt) { await tgt.scrollIntoViewIfNeeded(); await tgt.click(); await page.waitForTimeout(150); continue; }
        const src = await page.$('.hinted');
        if (src) { await src.scrollIntoViewIfNeeded(); await src.click(); await page.waitForTimeout(250); continue; }
        await page.waitForTimeout(150);
      }
      const after = await page.evaluate(() => JSON.stringify([Greed._app.tut.i, Greed._app.actions.length]));
      if (after === before) { check(false, `${name}: ${id}: could not make the move by tapping`); break; }
    }
    const res = await page.evaluate(() => ({ w: Greed._app.state.winner, why: Greed._app.state.winReason, turn: Greed._app.state.turn, steps: Greed.lessons.drain.steps.map(s => s.id) }));
    check(res.w && res.w.player === 0 && /0 loot/.test(res.why), `${name}: you win by drain (${res.why}, turn ${res.turn})`);
    check(res.turn === (PICK[name] ? 22 : 20), `${name}: ${PICK[name] ? 'keep your loot' : 'all in'} wins as turn ${PICK[name] ? 22 : 20} begins (${res.turn})`);
    const want = PICK[name] ? ['hunt', 'open'] : ['counters', 'done2'], not = PICK[name] ? ['counters'] : ['hunt', 'open'];
    check(want.every(x => seen.includes(x)) && not.every(x => !seen.includes(x)), `${name}: the steps follow your choice (${seen.join(' ')})`);
    check(seen.every((x, k) => k === 0 || res.steps.indexOf(x) > res.steps.indexOf(seen[k - 1])), `${name}: steps in order`);
    await page.click('[data-ui=tutend]');
    await page.waitForSelector('.win-box').then(() => check(true, `${name}: See the result shows the game-over box`), () => check(false, `${name}: game-over box after the lesson`));
    await page.screenshot({ path: `${out}/lesson2-${name}-over.png` });
    await page.close();
  }
  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(fails.length ? `\n${fails.length} failed` : '\nall Lesson 2 UI checks passed');
  process.exit(fails.length ? 1 : 0);
})();
