// Sarah's tutorial look notes (Dec 2026), checked in a real browser on a phone (390x664, a phone
// with its browser bars showing) and desktop, by playing Lesson 1 tapping only what glows:
//  - step 14 (Attack): the suggested target keeps its red target ring and only gets the green
//    star, no green ring on top of the red one
//  - step 16 (You're under attack): attack arrows sit under the lesson box, the turn bar, the
//    tray and the hand carousel, and over the board
//  - step 21 (Armor): a Hero with broken Armor shows a dark, split shield
//  - every phase has its own colour (Draw blue, Combat red, ...)
//  - the Stash icon is a backpack
// Run: node tests/ui-visuals.js [shots dir]   (needs dist/index.html: python3 build.py; DSF=2 for screenshots people will look at)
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
    ['phone', { viewport: { width: 390, height: 664 }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true }],
    ['desktop', { viewport: { width: 1280, height: 860 }, deviceScaleFactor: DSF }],
  ];
  const url = 'file://' + path.join(__dirname, '..', 'dist', 'index.html');
  const rgb = c => (c.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);
  const isRed = ([r, g, b]) => r > 180 && g < 130 && b < 120;
  const isGreen = ([r, g, b]) => g > 150 && r < 160 && b < 170 && g > r;

  for (const [name, ctx] of devices) {
    const page = await browser.newPage(ctx);
    page.on('pageerror', e => errors.push(name + ': ' + e.message));
    await page.goto(url);
    await page.waitForSelector('[data-ui=tutorial]');
    const tap = async sel => { const el = await page.$(sel); if (!el) return false; if (!/hcard/.test(sel)) await el.scrollIntoViewIfNeeded(); if (ctx.hasTouch) { const b = await el.boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + Math.min(b.height / 2, 40)); } else await el.click(); return true; };
    const step = () => page.evaluate(() => { const a = Greed._app; return a.tut && a.tutShow ? Greed.lessons[a.tut.lesson].steps[a.tut.i] && Greed.lessons[a.tut.lesson].steps[a.tut.i].id : null; });
    const kind = () => page.evaluate(() => Greed.lessons[Greed._app.tut.lesson].steps[Greed._app.tut.i].kind);
    const phaseColours = {};
    const notePhase = async () => {
      const r = await page.evaluate(() => { const el = document.querySelector('.ph.now'); return el && [Greed._app.state.phase, getComputedStyle(el).backgroundColor]; });
      if (r) phaseColours[r[0]] = r[1];
    };
    const done = { attack: false, attacked: false, armor: false };

    await tap('[data-ui=tutorial]');
    let last = null, stuck = 0;
    for (let g = 0; g < 400; g++) {
      await page.waitForTimeout(220);
      await notePhase();
      const id = await step();
      if (!id) continue;
      if (id !== last) { last = id; stuck = 0; } else if (++stuck > 12) { check(false, `${name}: Lesson 1 stuck on step "${id}"`); break; }
      const k = await kind();
      if (k === 'end') break;

      // ---- step 14: tap Bonnie, then look at the red-ringed Mattress Goblin before tapping it ----
      if (id === 'attack' && !done.attack && await page.$('.hinted-tgt')) {
        done.attack = true;
        await page.waitForTimeout(300);
        const t = await page.evaluate(() => {
          const el = document.querySelector('.hinted-tgt'), face = el.querySelector('.m-face') || el;
          const cs = getComputedStyle(face), after = getComputedStyle(el, '::after');
          return { tgt: el.classList.contains('tgt'), shadow: cs.boxShadow, outline: getComputedStyle(el).outlineStyle, star: after.content, starBg: after.backgroundColor };
        });
        const ring = rgb(t.shadow.split('),')[0] + ')');
        check(t.tgt, `${name}: step 14: the suggested target is a red-ringed target`);
        check(isRed(ring) && !/134, 194, 155/.test(t.shadow), `${name}: step 14: its ring is red, not green (${t.shadow.slice(0, 60)})`);
        check(t.outline === 'none', `${name}: step 14: no green outline around it (${t.outline})`);
        check(t.star.includes('★') && isGreen(rgb(t.starBg)), `${name}: step 14: it carries the green star (${t.star} on ${t.starBg})`);
        await page.evaluate(() => document.querySelector('.hinted-tgt').scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(200);
        await page.screenshot({ path: `${out}/visuals-${name}-target.png` });
        await tap('.hinted-tgt'); continue;
      }
      // ---- step 16: attack arrows under the lesson box, turn bar, tray and hand ----
      if (id === 'attacked' && !done.attacked) {
        done.attacked = true;
        await page.waitForTimeout(400);
        const z = await page.evaluate(() => {
          const svg = document.querySelector('#arrows'), zi = sel => { const el = document.querySelector(sel); return el ? +getComputedStyle(el).zIndex : null; };
          return { inTable: !!svg.closest('.table'), paths: svg.querySelectorAll('path.a').length, arrows: zi('#arrows'), coach: zi('.board .coach'), midbar: zi('.midbar'), tray: zi('.tray'), hand: zi('.hand-wrap') };
        });
        check(z.paths >= 2, `${name}: step 16: two attack arrows are drawn (${z.paths})`);
        check(z.inTable, `${name}: step 16: the arrows layer lives inside the table, with the panels`);
        for (const k of ['coach', 'midbar', 'tray', 'hand']) if (z[k] !== null) check(z[k] > z.arrows, `${name}: step 16: arrows (z ${z.arrows}) sit under the ${k} (z ${z[k]})`);
        await page.screenshot({ path: `${out}/visuals-${name}-arrows.png` });
      }
      // ---- step 21: broken Armor ----
      if (id === 'armor' && !done.armor) {
        done.armor = true;
        await page.waitForTimeout(2600); // let the Trap splash from the step before fade out
        const a = await page.evaluate(() => {
          const b = document.querySelector('.unit .bdg.arm.broken'); if (!b) return null;
          const cs = getComputedStyle(b, '::before');
          b.closest('.unit').scrollIntoView({ block: 'center' });
          return { bg: cs.backgroundImage.slice(0, 40), clip: cs.clipPath, n: document.querySelectorAll('.unit .bdg.arm.broken').length };
        });
        check(!!a, `${name}: step 21: a Hero shows broken Armor`);
        if (a) check(/svg/.test(a.bg) && a.clip === 'none', `${name}: step 21: broken Armor is drawn as a split shield (${a.bg})`);
        await page.waitForTimeout(200);
        await page.screenshot({ path: `${out}/visuals-${name}-armor.png` });
      }

      if (k === 'choice') { await tap('.coach [data-ui=tutpick][data-k="0"]'); continue; }
      if (k === 'info') { await tap('[data-ui=tutnext]'); continue; }
      if (k === 'ui') { await tap('[data-ui=revealdone]'); continue; }
      if (await tap('.btn.hint[data-act], .pick.hint[data-act]')) continue;
      if (await tap('.hinted-tgt')) continue;
      if (await page.$('.hand .hcard.hinted')) { await page.waitForTimeout(450); await tap('.hand .hcard.hinted'); continue; }
      await tap('.hinted');
    }
    check(done.attack && done.attacked && done.armor, `${name}: reached steps 14, 16 and 21 (${JSON.stringify(done)})`);

    // ---- phase colours ----
    const cols = Object.entries(phaseColours);
    console.log(`     ${name} phase colours: ${cols.map(([p, c]) => p + ' ' + c).join(', ')}`);
    check(new Set(cols.map(([, c]) => c)).size === cols.length && cols.length >= 5, `${name}: each phase seen (${cols.length}) has its own colour`);
    if (phaseColours.draw) { const [r, g, b] = rgb(phaseColours.draw); check(b > r && b > g, `${name}: Draw is blue (${phaseColours.draw})`); }
    if (phaseColours.combat) check(isRed(rgb(phaseColours.combat)), `${name}: Combat is red (${phaseColours.combat})`);

    // ---- Stash icon ----
    const pack = await page.evaluate(() => [...document.querySelectorAll('.stashbox .sb-head svg')].map(s => s.innerHTML.includes('M9.2 2h5.6')));
    check(pack.length > 0 && pack.every(Boolean), `${name}: the Stash icon is the backpack (${pack.length} Stash boxes)`);
    await page.close();
  }
  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(fails.length ? `\n${fails.length} failed` : '\nall visual checks passed');
  process.exit(fails.length ? 1 : 0);
})();
