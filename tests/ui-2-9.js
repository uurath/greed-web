// Screenshots for rules 2.9 (from Mitch, Dec 5 2026): Pocket Pistol offers a plain Melee (Main Action only,
// no Pistol bonus) and Fire Pocket Pistol (Main and Quick Action), and Wolf Pelt Backpack leaving asks which
// Weapon goes to your Stash. Builds the board by hand in a hot-seat game.
// Run: node tests/ui-2-9.js [shots dir]   (needs dist/index.html: python3 build.py)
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
    await page.goto(url);
    await page.waitForSelector('[data-ui=start]');
    await page.click('.mode:has(input[value=hotseat])');
    await page.fill('#seed', '11');
    await page.click('[data-ui=start]');
    // play with the test bot until it's a Pre-Combat Phase where the active player has a Hero and so does the other
    let ready = false;
    for (let i = 0; i < 600 && !ready; i++) {
      if (await page.$('[data-ui=revealdone]')) { await page.click('[data-ui=revealdone]'); continue; }
      if (await page.$('.banner [data-ui=banner]')) { await page.click('.banner [data-ui=banner]'); continue; }
      if (await page.$('.recap button[data-ui=recapok]')) { await page.click('.recap button[data-ui=recapok]'); continue; }
      ready = await page.evaluate(() => { const a = Greed._app, s = a.state, E = a.engine; if (!s || s.winner) return false;
        return s.turn >= 3 && s.phase === 'precombat' && !s.pending && [0, 1].every(p => s.players[p].party.some(u => E.api.isHero(s, u) && E.api.alive(s, u))); });
      if (ready) break;
      await page.evaluate(() => { const a = Greed._app; a.confirm = null; Greed._ui.act(Greed.makeSmartBot(a.engine, {})(a.state)); });
      await page.waitForTimeout(20);
    }
    check(ready, `${name}: reached a Pre-Combat Phase with Heroes on both sides`);
    // give the active player's first Hero a Pocket Pistol, clear the rooms, then open its attack menu
    const hero = await page.evaluate(() => {
      const a = Greed._app, E = a.engine, s = JSON.parse(JSON.stringify(a.state)), p = s.active;
      const h = s.players[p].party.find(u => E.api.isHero(s, u) && E.api.alive(s, u));
      const g = E.api.newObj(s, { kind: 'card', id: 'pocket-pistol', owner: p }); s.objs[g].attachedTo = h; s.objs[h].gear = (s.objs[h].gear || []).filter(x => (E.def(s, x).tags || []).indexOf('Weapon') < 0).concat(g);
      s.objs[h].used = {}; s.objs[h].entered = 0;
      [0, 1].forEach(q => { const x = s.players[q].encounter; if (x) x.monsters.forEach(m => { s.objs[m].dead = true; }); });
      a.state = s; a.history = []; a.actions = []; Greed._ui.render();
      return h;
    });
    await page.waitForTimeout(400);
    const labels = await page.evaluate(h => { const a = Greed._app; return a.engine.legalActions(a.state).filter(x => x.type === 'attack' && x.uid === h).map(x => x.label); }, hero);
    check(labels.some(l => /, no Pistol bonus$/.test(l)) && labels.some(l => /^Fire Pocket Pistol at/.test(l)), `${name}: Pistol Hero offers both attacks: ${labels.join(' | ')}`);
    // tap the Hero to open its moves
    const el = await page.$(`[data-sel="${hero}"]`);
    if (el) { await el.scrollIntoViewIfNeeded(); await el.click(); await page.waitForTimeout(700); }
    const menu = await page.evaluate(() => { const t = document.querySelector('.tray'); return t ? t.innerText : ''; });
    check(/Fire Pocket Pistol/.test(menu), `${name}: the Fire Pocket Pistol move shows on screen`);
    await page.screenshot({ path: `${out}/2-9-${name}-pistol-moves.png` });
    { const c = await page.$('[data-ui=deselect]'); if (c) await c.click(); }
    // Wolf Pelt Backpack with 2 Weapons, swapped for Mother's Amulet: the owner picks the Weapon to Stash
    await page.evaluate(h => {
      const a = Greed._app, E = a.engine, s = JSON.parse(JSON.stringify(a.state)), p = s.active;
      const mk = id => { const g = E.api.newObj(s, { kind: 'card', id, owner: p }); s.objs[g].attachedTo = h; return g; };
      s.objs[h].gear = [mk('wolf-pelt-backpack'), mk('knife'), mk('short-sword')];
      const am = E.api.newObj(s, { kind: 'card', id: 'mother-s-amulet', owner: p }); s.players[p].hand.unshift(am);
      s.flags.played = {}; s.players[p].loot = Math.max(s.players[p].loot, 20);
      a.state = s; a.history = []; a.actions = []; a.confirm = null;
      const play = E.legalActions(s).find(x => x.type === 'play' && x.uid === am && x.target === h);
      Greed._ui.act(play);
    }, hero);
    await page.waitForTimeout(700);
    const pd = await page.evaluate(() => { const s = Greed._app.state; return s.pending && { h: s.pending.handler, prompt: s.pending.prompt, n: s.pending.options.length }; });
    check(pd && pd.h === 'peltStash' && pd.n === 2, `${name}: Wolf Pelt asks which Weapon to Stash: ${pd && pd.prompt}`);
    await page.screenshot({ path: `${out}/2-9-${name}-wolf-pelt-choice.png` });
    await page.close();
  }
  check(!errors.length, 'no page errors ' + errors.join(' | '));
  await browser.close();
  console.log(fails.length ? `${fails.length} failed` : 'all 2.9 screen checks passed');
  process.exit(fails.length ? 1 : 0);
})();
