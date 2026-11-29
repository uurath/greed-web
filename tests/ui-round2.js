// Headless check of the round 2 UI: the biome shroud on each side of the table, keyword
// tooltips and the Keywords block in the inspector, the "what just happened" banner after the
// AI's turn, floating hit/heal/block/death numbers, the Flee confirm and the Sound button.
// Your side is played by the test bot so the game moves along.
// Run: node tests/ui-round2.js [shots dir]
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
    // record every effect and sound the page asks for
    await page.evaluate(() => {
      window.__fx = {}; window.__sfx = [];
      new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => {
        if (n.classList && n.classList.contains('fx-float')) { const c = n.className.split(' ')[1]; __fx[c] = (__fx[c] || 0) + 1; }
        if (n.querySelectorAll) n.querySelectorAll('.fx-hit, .fx-lunge').forEach(el => { const c = el.classList.contains('fx-hit') ? 'shake' : 'lunge'; __fx[c] = (__fx[c] || 0) + 1; });
      }))).observe(document.body, { childList: true, subtree: true });
      const play = Greed.sfx.play; Greed.sfx.play = n => { __sfx.push(n); return play(n); };
    });
    const best = () => Greed._ui.act(Greed.makeSmartBot(Greed._app.engine, {})(Greed._app.state));
    let banner = 0, shotBanner = false, shotFx = false, shotShroud = false, fleeSeen = false, kwDone = false;
    const t0 = Date.now();
    for (let i = 0; i < 500 && Date.now() - t0 < 120000; i++) {
      if (await page.$('.win')) break;
      if (await page.$('[data-ui=revealdone]')) {
        const bios = await page.$$eval('.rv', l => l.map(e => [...e.classList].find(c => c.startsWith('bio-'))));
        check(bios.length === 2 && bios.every(b => b && b !== 'bio-none'), `${name}: first-room reveal carries the biomes (${bios.join(', ')})`);
        await page.click('[data-ui=revealdone]'); continue;
      }
      const info = await page.evaluate(() => {
        const a = Greed._app, s = a.state, e = a.engine;
        const flee = (a.actions_now || []).findIndex(x => x.type === 'dungeon' && x.mode === 'flip');
        return { ai: e.actor(s) === 1 && !s.winner, turn: s.turn, phase: s.phase, pending: !!s.pending,
          flee: flee >= 0 && e.aliveMonsters(s, s.active).length > 0 && !s.pending ? flee : -1 };
      });
      if (info.ai) { await page.waitForTimeout(100); continue; }
      if (await page.$('.banner')) {
        banner++;
        const txt = await page.textContent('.banner');
        if (!shotBanner) {
          shotBanner = true;
          check(/turn/.test(txt), `${name}: banner sums up the AI's turn ("${txt.replace(/\s+/g, ' ').slice(0, 90)}...")`);
          await page.waitForTimeout(450);
          await page.screenshot({ path: `${out}/round2-${name}-banner.png` });
          await page.click('[data-ui=banner]');
          check(!(await page.$('.banner')), `${name}: Got it closes the banner`);
          continue;
        }
        await page.click('[data-ui=banner]'); continue;
      }
      if (!shotShroud && info.turn >= 2 && info.phase === 'precombat' && !info.pending) {
        shotShroud = true;
        const sh = await page.evaluate(() => [...document.querySelectorAll('.half')].map(h => {
          const bio = [...h.classList].find(c => c.startsWith('bio-')), sd = h.querySelector('.shroud');
          return { bio, anim: sd ? getComputedStyle(sd, '::after').animationName : 'missing', tint: sd ? getComputedStyle(sd).getPropertyValue('--bio-a').trim() : '' };
        }));
        check(sh.length === 2 && sh.every(x => x.bio && x.bio !== 'bio-none' && x.anim !== 'none' && x.anim !== 'missing' && x.tint !== 'transparent'),
          `${name}: both sides of the table wear their room's biome (${sh.map(x => `${x.bio} ${x.anim}`).join('; ')})`);
        await page.screenshot({ path: `${out}/round2-${name}-shroud.png` });
      }
      if (!kwDone && info.turn >= 2 && !info.pending) {
        kwDone = true;
        const uid = await page.evaluate(() => {
          const a = Greed._app, s = a.state, e = a.engine;
          const all = [...s.players[0].party, ...s.players[0].hand];
          const txt = x => { const d = a.db.cards[s.objs[x].id]; return d ? Object.values(d.effects || {}).join(' ') : ''; };
          const u = all.find(x => Greed.keywordsIn(txt(x)).length) || 'enc0';
          a.inspect = u; Greed._ui.render(); return u;
        });
        const kw = await page.evaluate(() => ({ inline: document.querySelectorAll('.scrim .kw').length, list: document.querySelectorAll('.scrim .kw-list p').length,
          title: (document.querySelector('.scrim .kw') || {}).title || '' }));
        check(kw.list > 0, `${name}: inspector lists ${kw.list} keyword(s) for ${uid}`);
        check(kw.inline === 0 || kw.title.length > 10, `${name}: inline keywords carry a tooltip (${kw.inline} underlined)`);
        await page.screenshot({ path: `${out}/round2-${name}-keywords.png` });
        await page.evaluate(() => { Greed._app.inspect = null; Greed._ui.render(); });
      }
      if (!fleeSeen && info.flee >= 0 && info.turn >= 3) {
        fleeSeen = true;
        await page.click(`[data-act="${info.flee}"]`);
        const box = await page.$('.confirm-box[aria-label="Flee?"]');
        check(!!box, `${name}: Flee asks to confirm first`);
        const txt = box ? await box.textContent() : '';
        check(/lose \d+ loot/.test(txt), `${name}: the Flee confirm names the loot cost`);
        await page.screenshot({ path: `${out}/round2-${name}-flee.png` });
        const before = await page.evaluate(() => Greed._app.state.log.length);
        await page.click('[data-ui=confirmno]');
        check(!(await page.$('.confirm-box')) && (await page.evaluate(() => Greed._app.state.log.length)) === before, `${name}: Stay closes it and nothing happens`);
        continue;
      }
      await page.evaluate(best);
      if (!shotFx && await page.$('.fx-float.dmg')) { shotFx = true; await page.waitForTimeout(250); await page.screenshot({ path: `${out}/round2-${name}-hit.png` }); }
      await page.waitForTimeout(40);
    }
    const fx = await page.evaluate(() => ({ fx: __fx, sfx: [...new Set(__sfx)] }));
    check(banner >= 1, `${name}: banner showed after the AI's turns (${banner} times)`);
    check(fx.fx.dmg > 0 && fx.fx.shake > 0, `${name}: damage floats over what got hit and it shakes (${JSON.stringify(fx.fx)})`);
    check((fx.fx.gain || 0) + (fx.fx.loss || 0) > 0, `${name}: loot changes pop on the purse`);
    check(fx.fx.death > 0, `${name}: deaths show a skull`);
    check(['hit', 'card-play', 'turn', 'coin'].every(n => fx.sfx.includes(n)), `${name}: sound events fire (${fx.sfx.join(', ')})`);
    check(!(await page.$('.sound-toggle')), `${name}: no Sound button while the sfx folder is empty`);
    // a fake sound turns the button on; it mutes and is remembered
    await page.evaluate(() => { Greed.sfx.map = { hit: 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=' }; Greed.sfx.count = 1; Greed._app.inspect = null; Greed._ui.render(); });
    check(!!(await page.$('.sound-toggle.on')), `${name}: Sound button shows once there are sounds`);
    await page.$eval('.sound-toggle', b => b.click());
    check(!(await page.$('.sound-toggle.on')) && (await page.evaluate(() => localStorage.getItem('greed.sound'))) === 'false', `${name}: Sound button mutes and remembers`);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(sw <= 1, `${name}: no sideways scroll`);
    await page.close();
  }
  await browser.close();
  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  console.log(fails.length ? `${fails.length} failed.` : 'All round 2 UI checks passed.');
  process.exit(fails.length ? 1 : 0);
})();
