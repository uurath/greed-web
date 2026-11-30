// Hot-seat Undo check: after the device is handed over, Undo must not step back into the
// other player's moves (that showed their hand), never past a move that showed a new card, room or
// roll, and vs AI never past the AI's turn. Also checks the end-turn confirm.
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
  let fails = 0, handoffs = 0, ownUndo = 0, peekUndo = 0, confirms = 0;
  const ok = (name, cond) => { console.log((cond ? 'ok   ' : 'FAIL ') + name); if (!cond) fails++; };
  const undoDisabled = async () => { const b = await page.$('[data-ui=undo]'); return b ? b.evaluate(x => x.disabled) : true; }; // setup screens have no Undo at all
  const undoBlocked = async () => { const b = await page.$('[data-ui=undo]'); return !!b && (await b.getAttribute('aria-disabled')) === 'true'; };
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
    // a move that shows nothing new (Stay in this room): Undo must still work
    if (ownUndo < 3 && await page.evaluate(() => { const a = Greed._app; return a.state.phase === 'dungeon' && !a.state.pending; })) {
      const n = await page.evaluate(() => { const a = Greed._app, st = a.engine.legalActions(a.state).find(x => x.type === 'dungeon' && x.mode === 'stay'); if (!st) return -1; Greed._ui.act(st); return a.actions.length; });
      if (n > 0) {
        ownUndo++;
        ok('Undo works for your own move after the hand-off (Stay)', !(await undoDisabled()) && !(await undoBlocked()));
        await page.click('[data-ui=undo]');
        ok('Undo takes the Stay back', (await page.evaluate(() => Greed._app.actions.length)) === n - 1);
        continue;
      }
    }
    const before = await actor();
    const btns = await page.$$('[data-act]');
    if (!btns.length) { await page.waitForTimeout(30); continue; }
    // prefer the main button (end turn / draw / stay / pick) so turns move along
    const gold = await page.$$('.midbar [data-act], .pick[data-act], .tray.prompt [data-act]');
    await (gold.length ? gold[0] : btns[0]).click();
    if (!(await page.$('[data-ui=reveal]')) && !(await page.$('.confirm-box')) && (await actor()) === before && !(await page.$('.win')) && (ownUndo < 3 || peekUndo < 3)) {
      // did that move show something new (a card drawn or looked at, a room flipped, a roll)?
      const shown = await page.evaluate(() => {
        const h = Greed._app.history, a = h[h.length - 1], b = Greed._app.state;
        const same = (x, y) => x.length === y.length && x.every((u, i) => u === y[i]);
        return a.rng !== b.rng || a.players.some((P, p) => !same(P.deck, b.players[p].deck) || !same(P.encDeck, b.players[p].encDeck));
      });
      if (!shown && ownUndo < 3) {
        ownUndo++;
        ok('Undo works for your own move after the hand-off', !(await undoDisabled()) && !(await undoBlocked()));
      } else if (shown && peekUndo < 3) {
        peekUndo++;
        const n = await page.evaluate(() => Greed._app.actions.length);
        ok('Undo is dimmed after a move that showed a new card, room or roll', await undoBlocked());
        await page.click('[data-ui=undo]', { force: true });
        ok('tapping it changes nothing and says why', (await page.evaluate(() => Greed._app.actions.length)) === n && /Can't undo that/.test(await page.textContent('#flash')));
      }
    }
  }
  ok('saw at least 3 hand-offs', handoffs >= 3);
  ok('checked Undo after both kinds of move', ownUndo >= 1 && peekUndo >= 1);
  // Play vs AI: once the AI has moved, Undo can't step back past its turn (that showed its choices)
  const page2 = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page2.on('pageerror', e => errors.push(e.message));
  await page2.goto('file://' + path.join(__dirname, '..', 'dist', 'index.html'));
  await page2.waitForSelector('[data-ui=start]');
  await page2.fill('#seed', '11');
  if (await page2.isChecked('#solo')) await page2.uncheck('#solo');
  await page2.click('.mode:has(input[value=ai])');
  await page2.click('[data-ui=start]');
  let sawAi = false;
  for (let i = 0; i < 400 && !sawAi; i++) {
    if (await page2.$('.win')) break;
    const st = await page2.evaluate(() => { const a = Greed._app, e = a.engine, s = a.state; const h = a.history; return { actor: e.actor(s), turn: s.turn, aiJustMoved: h.length > 0 && e.actor(h[h.length - 1]) === 1 }; });
    if (st.actor === 0 && st.turn >= 2 && st.aiJustMoved) {
      sawAi = true;
      const b = await page2.$('[data-ui=undo]');
      ok('vs AI: Undo is dimmed right after the AI moved', !!b && (await b.getAttribute('aria-disabled')) === 'true');
      if (b) await b.click({ force: true });
      ok('vs AI: tapping it says it cannot undo past the AI', /past the AI/.test((await page2.textContent('#flash').catch(() => '')) || ''));
      break;
    }
    if (await page2.$('[data-ui=revealdone]')) { await page2.click('[data-ui=revealdone]'); continue; }
    if (await page2.$('.confirm-box')) { await page2.click('[data-ui=confirmyes]'); continue; }
    if (await page2.$('.banner [data-ui=banner]')) { await page2.click('.banner [data-ui=banner]'); continue; }
    if (st.actor !== 0) { await page2.waitForTimeout(100); continue; }
    const gold = await page2.$$('.midbar [data-act], .pick[data-act], .tray.prompt [data-act]');
    const btns = gold.length ? gold : await page2.$$('[data-act]');
    if (!btns.length) { await page2.waitForTimeout(50); continue; }
    await btns[0].click();
  }
  ok('vs AI: reached your turn right after the AI moved', sawAi);
  ok('no page errors', !errors.length);
  if (errors.length) console.log(errors.join('\n'));
  await browser.close();
  console.log(fails ? `${fails} failed.` : 'All Undo checks passed.');
  process.exit(fails ? 1 : 0);
})();
