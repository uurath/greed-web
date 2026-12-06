// Tutorial in the browser: start it from the menu, follow the coach by tapping what it lights up
// (Next, the starred card, the red-ringed target, the starred button), and check that only the
// taught move is on offer, the AI waits while you read, Undo/Fixes/Hints are hidden, Skip works,
// a reload resumes at the same step, and the game carries on after the last step.
// Run: node tests/ui-tutorial.js [shots dir]
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const out = process.argv[2] || path.join(__dirname, '..', 'shots');
  require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const fails = [], errors = [];
  const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails.push(msg); };
  const DSF = +process.env.DSF || 1; // DSF=2 for screenshots people will look at
  const devices = [
    ['desktop', { viewport: { width: 1280, height: 860 }, deviceScaleFactor: DSF }],
    ['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true }],
  ];
  const SHOTS = { welcome: 1, pick: 1, reveal: 1, mull: 1, table: 1, goal: 1, stash: 1, stash2: 1, attack: 1, attacked: 1, counter: 1, armor: 1, cost: 1, kill: 1, done3: 1, result: 1, win: 1, end: 1 };
  // which option to take at each choice step: desktop takes the first, phone the second, so both get played
  const PICK = { desktop: 0, phone: 1 };
  const url = 'file://' + path.join(__dirname, '..', 'dist', 'index.html');
  for (const [name, ctx] of devices) {
    const page = await browser.newPage(ctx);
    page.on('pageerror', e => errors.push(name + ': ' + e.message));
    await page.goto(url);
    await page.waitForSelector('[data-ui=tutorial]');
    await page.screenshot({ path: `${out}/tutorial-${name}-menu.png` });
    await page.click('[data-ui=tutorial]');
    const stepId = () => page.evaluate(() => { const a = Greed._app; return a.tut && a.tutShow ? Greed.lessons[a.tut.lesson].steps[a.tut.i].id : null; });
    const seen = [];
    let resumed = false, guard = 0, aiWaited = false;
    while (guard++ < 400) {
      const id = await stepId();
      if (!id) { await page.waitForTimeout(120); continue; }
      if (seen[seen.length - 1] !== id) {
        seen.push(id);
        await page.waitForTimeout(350);
        if (SHOTS[id]) await page.screenshot({ path: `${out}/tutorial-${name}-${id}.png` });
      }
      const st = await page.evaluate(() => { const a = Greed._app, s = a.state, e = a.engine; return { kind: Greed.lessons[a.tut.lesson].steps[a.tut.i].kind, n: a.actions_now.length, legal: e.legalActions(s).length, actor: e.actor(s), turn: s.turn,
        undo: !!document.querySelector('[data-ui=undo]'), fixes: !!document.querySelector('[data-d=fixes]'), hints: !!document.querySelector('[data-ui=hints]') }; });
      if (id === 'pick') check(!st.undo && !st.hints, `${name}: Undo and Hints are hidden in the tutorial`);
      if (id === 'stash') check(!st.fixes, `${name}: Fixes is hidden in the tutorial`);
      if (st.kind === 'do') check(st.n === 1, `${name}: ${id}: only the taught move is allowed (${st.n} of ${st.legal})`);
      if (id === 'goal') { // the race bar is on the board and opens How to win
        const race = await page.evaluate(() => { const r = document.querySelector('.race'); return r ? r.textContent.replace(/\s+/g, ' ') : ''; });
        check(/Race to 75/.test(race) || /75/.test(race), `${name}: the race bar shows the goal (${race.trim().slice(0, 60)})`);
        await page.click('.race'); await page.waitForSelector('.goal-box');
        const g = await page.textContent('.goal-box');
        check(/end your own turn with 75 loot/.test(g) && /start their turn with 0 loot/.test(g) && /Hero kills/.test(g), `${name}: How to win lists the goal, the loss and where loot comes from`);
        await page.screenshot({ path: `${out}/tutorial-${name}-howtowin.png` });
        await page.click('.goal-box [data-ui=confirmno]');
      }
      if (st.kind === 'choice') {
        const k = PICK[name];
        const opts = await page.$$eval('.coach [data-ui=tutpick]', b => b.map(x => x.textContent));
        check(opts.length === 2, `${name}: ${id}: the coach offers 2 choices (${opts.map(t => t.slice(0, 24)).join(' / ')})`);
        const moves = await page.evaluate(i => Greed.lessons[Greed._app.tut.lesson].steps[Greed._app.tut.i].options.filter(o => o.move).length, null);
        check(st.n === moves, `${name}: ${id}: the choices' moves are the only moves allowed (${st.n})`);
        await page.click(`.coach [data-ui=tutpick][data-k="${k}"]`);
        await page.waitForTimeout(200);
        continue;
      }
      if (id === 'win') { // the AI is up (turn 5) but waits while you read
        await page.waitForTimeout(1200);
        aiWaited = await page.evaluate(() => Greed._app.state.turn === 5 && !/--- Turn 5[\s\S]*(plays|declares)/.test(Greed._app.state.log.map(l => l.text).join('\n')));
        check(st.actor === 1 && aiWaited, `${name}: the AI waits while the wrap-up shows`);
      }
      if (id === 'stash2' && !resumed) { // reload mid-lesson: Resume tutorial picks up at the same step
        resumed = true;
        await page.reload(); await page.waitForSelector('[data-ui=tutresume]');
        await page.click('[data-ui=tutresume]');
        await page.waitForSelector('.coach[data-step="stash2"]', { timeout: 4000 }).then(() => check(true, `${name}: reload, Resume tutorial, back on the same step`), () => check(false, `${name}: resume lands on the same step`));
        continue;
      }
      if (st.kind === 'info' || st.kind === 'ui') {
        const btn = st.kind === 'ui' ? '[data-ui=revealdone]' : '[data-ui=tutnext]';
        await page.click(btn); continue;
      }
      if (st.kind === 'end') break;
      // a move: tap the starred button, or the glowing card and then its target
      const before = await page.evaluate(() => Greed._app.tut.i);
      for (let k = 0; k < 4; k++) {
        if (await page.evaluate(b => Greed._app.tut.i !== b, before)) break;
        const btn = await page.$('.btn.hint[data-act]:visible, .pick.hint[data-act]');
        if (btn) { await btn.scrollIntoViewIfNeeded(); await btn.click(); await page.waitForTimeout(150); continue; }
        const tgt = await page.$('.hinted-tgt');
        if (tgt) { await tgt.scrollIntoViewIfNeeded(); await tgt.click(); await page.waitForTimeout(150); continue; }
        const src = await page.$('.hinted');
        if (src) {
          const inPile = await src.evaluate(el => !!el.closest('.traps'));
          await src.scrollIntoViewIfNeeded(); await src.click(); await page.waitForTimeout(150);
          if (id === 'attack' || id === 'counter' || id === 'kill') { await page.waitForTimeout(120); if (!SHOTS[id + '-aim']) { SHOTS[id + '-aim'] = 1; await page.screenshot({ path: `${out}/tutorial-${name}-${id}-aim.png` }); } }
          void inPile; continue;
        }
        await page.waitForTimeout(150);
      }
      const after = await page.evaluate(() => Greed._app.tut.i);
      if (after === before) { check(false, `${name}: ${id}: could not make the move by tapping`); break; }
    }
    const order = await page.evaluate(() => Greed.tutorial.steps.map(s => s.id));
    check(JSON.stringify(seen) === JSON.stringify(order), `${name}: every step showed in order (${seen.length} of ${order.length})`);
    if (name === 'phone') { // the phone goes on to Lesson 2 through the page between lessons
      await page.click('.coach [data-ui=lessonnext]');
      await page.waitForSelector('.lesson-intro');
      const intro = await page.textContent('.lesson-intro');
      check(/Lesson 2 of \d/.test(intro) && /Drain them dry/.test(intro) && /You'll learn/.test(intro), `${name}: Next opens the Lesson 2 page (${intro.replace(/\s+/g, ' ').slice(0, 60)})`);
      check(!!(await page.$('.lesson-intro [data-ui=tutmenu]')), `${name}: the Lesson 2 page offers Back to menu`);
      await page.screenshot({ path: `${out}/tutorial-${name}-next.png` });
      await page.click('.lesson-intro [data-ui=lesson]');
      await page.waitForSelector('.coach[data-step=intro]');
      const l2 = await page.evaluate(() => ({ lesson: Greed._app.tut.lesson, turn: Greed._app.state.turn, done: JSON.parse(localStorage.getItem('greed.lessonsDone')) }));
      check(l2.lesson === 'drain' && l2.turn === 17 && l2.done && l2.done.basics, `${name}: Start Lesson 2 begins it at turn 17, and Lesson 1 is marked done`);
      await page.click('.coach [data-ui=tutnext]');
      await page.click('[data-ui=setup]');
      const menu = await page.$$eval('.lesson-btn', b => b.map(x => x.className + ' ' + x.textContent.replace(/\s+/g, ' ').trim().slice(0, 40)));
      check(menu.length === await page.evaluate(() => Greed.LESSONS.length) && /done/.test(menu[0]) && !/done/.test(menu[1]), `${name}: the menu lists every lesson, Lesson 1 ticked (${menu.join(' | ')})`);
      await page.screenshot({ path: `${out}/tutorial-${name}-lessons.png` });
      await page.click('[data-ui=close]');
      await page.click('.coach [data-ui=tutskip]'); await page.click('.confirm-box [data-ui=tutmenu]');
    } else {
    // finish: the game carries on vs the normal AI, with Undo and Hints back
    await page.click('[data-ui=tutend]');
    await page.waitForTimeout(300);
    const post = await page.evaluate(() => ({ tut: Greed._app.tut, undo: !!document.querySelector('[data-ui=undo]'), saved: JSON.parse(localStorage.getItem('greed.tutsave')), main: JSON.parse(localStorage.getItem('greed.save')) }));
    check(!post.tut && post.undo, `${name}: after the lesson the game goes on with Undo and Hints back`);
    check(!post.saved && post.main && post.main.actions.length > 20, `${name}: the finished lesson is saved as a normal game (Resume last game)`);
    await page.waitForFunction(() => Greed._app.engine.actor(Greed._app.state) === 0 || Greed._app.state.winner, null, { timeout: 20000 }).then(() => check(true, `${name}: the AI plays on by itself`), () => check(false, `${name}: the AI plays on by itself`));
    await page.click('[data-ui=setup]');
    }

    // Skip: a fresh lesson, skip on the first board step
    await page.click('[data-ui=tutorial]');
    await page.click('[data-ui=tutnext]');
    await page.click('.pick.hint');
    await page.waitForSelector('.coach[data-step=reveal]');
    await page.click('.coach [data-ui=tutskip]');
    await page.waitForSelector('.confirm-box [data-ui=tutend]');
    if (name === 'phone') await page.screenshot({ path: `${out}/tutorial-${name}-skip.png` });
    await page.click('.confirm-box [data-ui=tutend]');
    await page.waitForTimeout(300);
    check(await page.evaluate(() => !Greed._app.tut), `${name}: Skip ends the lesson and keeps the game`);
    await page.close();
  }
  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(fails.length ? `\n${fails.length} failed` : '\nall tutorial UI checks passed');
  process.exit(fails.length ? 1 : 0);
})();
