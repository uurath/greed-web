// Headless check of the card collection on desktop and phone: open it from the menu, search,
// filter, sort, switch to the list and Encounters, open the big view, step through it, close
// it with Escape and the back button, and open a shared link straight to a filtered view.
// Run: node tests/ui-collection.js [shots dir]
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
    const phone = name === 'phone';
    const count = () => page.textContent('.coll-count');
    const tiles = () => page.$$eval('.coll-results [data-col=open]', l => l.length);
    const facet = async (k, v) => {
      if (phone) { await page.click('.coll-filter-btn'); await page.waitForTimeout(250); }
      await page.click(`.coll-side [data-col=facet][data-k="${k}"][data-v="${v}"]`);
      if (phone) { await page.click('.coll-sheet-foot .btn'); await page.waitForTimeout(250); }
    };
    const noSideScroll = async what => check(!(await page.evaluate(() => document.querySelector('.coll').scrollWidth > innerWidth + 1)), `${name}: no sideways scroll (${what})`);

    await page.goto(url);
    await page.waitForSelector('[data-ui=collection]');
    await page.click('[data-ui=collection]');
    await page.waitForSelector('.coll-tile');
    const all = await tiles();
    check(all > 40 && /cards/.test(await count()), `${name}: opens from the menu with ${all} cards`);
    check(await page.evaluate(() => location.hash) === '#collection', `${name}: address ends in #collection`);
    await noSideScroll('grid');
    if (phone) {
      const cols = await page.$$eval('.coll-tile', l => new Set(l.slice(0, 4).map(e => Math.round(e.getBoundingClientRect().top))).size);
      check(cols === 2, `${name}: 2 cards per row`);
    }
    await page.screenshot({ path: `${out}/collection-${name}-grid.png` });

    // filter: Heroes only
    await facet('type', 'Hero');
    const heroes = await tiles();
    check(heroes > 5 && heroes < all, `${name}: Type Hero narrows to ${heroes}`);
    check(/Showing \d+ of \d+ cards/.test(await count()), `${name}: count says what is shown`);
    check(/type=Hero/.test(await page.evaluate(() => location.hash)), `${name}: filters are in the address`);
    check(await page.$('.coll-active .chip') !== null, `${name}: active filter shows as a removable chip`);
    if (phone) {
      await page.click('.coll-filter-btn'); await page.waitForTimeout(300);
      await page.screenshot({ path: `${out}/collection-phone-filters.png` });
      check(await page.$eval('.coll-side', e => { const r = e.getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.top > 0; }), 'phone: filters open as a bottom sheet');
      await page.keyboard.press('Escape'); await page.waitForTimeout(250);
      check(await page.$eval('.coll', e => !e.classList.contains('sheet-open')), 'phone: Escape closes the sheet');
    }
    // search inside the filter
    await page.fill('#coll-q', 'undead');
    await page.waitForTimeout(250);
    const und = await tiles();
    check(und > 0 && und < heroes, `${name}: search "undead" among Heroes gives ${und}`);
    check(await page.evaluate(() => document.activeElement.id) === 'coll-q', `${name}: the search box keeps focus while results update`);
    await page.screenshot({ path: `${out}/collection-${name}-filtered.png` });
    // nothing matches
    await page.fill('#coll-q', 'zzqqxx'); await page.waitForTimeout(250);
    check(await page.$('.coll-empty [data-col=clearall]') !== null, `${name}: no results shows a Clear button`);
    await page.click('.coll-empty [data-col=clearall]');
    check(await tiles() === all && await page.inputValue('#coll-q') === '', `${name}: Clear brings every card back`);

    // sort by Health, high first
    await page.selectOption('select[data-col=sort]', 'hp');
    const hp = await page.evaluate(() => Greed.collection.query(Greed.collection.items(Greed._app.db), Greed.collection.fromHash(location.hash)).map(c => c.health).filter(v => v !== null));
    check(hp.length && hp[0] === Math.max(...hp), `${name}: sort by Health puts the biggest first`);
    await page.selectOption('select[data-col=sort]', 'name');

    // the big view
    await page.click('.coll-tile');
    await page.waitForSelector('.coll-detail:not([hidden]) .cf.big');
    const n1 = await page.textContent('#coll-dname');
    check(/card=/.test(await page.evaluate(() => location.hash)), `${name}: the open card is in the address`);
    await page.screenshot({ path: `${out}/collection-${name}-card.png` });
    if (phone) {
      const box = await page.$eval('.coll-detail .cf.big', e => e.getBoundingClientRect().toJSON());
      const swipe = (x0, x1, y) => page.evaluate(([x0, x1, y]) => {
        const el = document.querySelector('.coll-detail .cf.big');
        const t = (x) => new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
        el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [t(x0)], changedTouches: [t(x0)] }));
        el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [t(x1)] }));
      }, [x0, x1, y]);
      await swipe(box.x + box.width - 20, box.x + 20, box.y + 100);
      check(await page.textContent('#coll-dname') !== n1, 'phone: swiping left shows the next card');
      await swipe(box.x + 20, box.x + box.width - 20, box.y + 100);
      check(await page.textContent('#coll-dname') === n1, 'phone: swiping right goes back');
    } else {
      await page.keyboard.press('ArrowRight');
      check(await page.textContent('#coll-dname') !== n1, 'desktop: right arrow shows the next card');
      await page.keyboard.press('ArrowLeft');
      check(await page.textContent('#coll-dname') === n1, 'desktop: left arrow goes back');
    }
    await page.click('.coll-detail [data-col=next]');
    check(await page.textContent('#coll-dname') !== n1, `${name}: Next button works`);
    await page.keyboard.press('Escape');
    check(await page.$eval('.coll-detail', e => e.hidden), `${name}: Escape closes the big view`);
    check(!/card=/.test(await page.evaluate(() => location.hash)), `${name}: and takes the card out of the address`);

    // list layout
    await page.click('[data-col=view][data-v=list]');
    check(await page.$('.coll-results.list .coll-row') !== null, `${name}: list layout`);
    await noSideScroll('list');
    await page.screenshot({ path: `${out}/collection-${name}-list.png` });

    // Encounters
    await page.click('[data-col=tab][data-v=encounters]');
    const enc = await tiles();
    check(enc >= 10 && /Encounters/.test(await count()), `${name}: Encounters tab shows ${enc}`);
    await facet('slot', 'Boss');
    check(await tiles() >= 1 && await tiles() < enc, `${name}: Slot Boss narrows the Encounters`);
    await page.click('.coll-results [data-col=open]');
    await page.waitForSelector('.coll-detail:not([hidden]) .cf');
    check(/Monsters/.test(await page.textContent('.coll-detail')), `${name}: Encounter big view lists its monsters`);
    await page.screenshot({ path: `${out}/collection-${name}-encounter.png` });
    await page.keyboard.press('Escape');
    await page.click('[data-col=view][data-v=grid]');
    await page.click('[data-col=tab][data-v=cards]');

    // closing: Escape on desktop, the phone's back button on the phone
    if (phone) await page.goBack(); else await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    check(!(await page.$('.coll')) && !!(await page.$('[data-ui=collection]')), `${name}: ${phone ? 'Back' : 'Escape'} returns to the menu`);
    check(!/collection/.test(await page.evaluate(() => location.hash)), `${name}: address is back to normal`);

    // a shared link opens straight to the filtered view and card
    await page.goto('about:blank');
    await page.goto(url + '#collection?type=Hero&cls=Warrior&card=gutsmack');
    await page.waitForSelector('.coll-detail:not([hidden]) .cf');
    check(/Gutsmack/.test(await page.textContent('#coll-dname')), `${name}: a link opens Gutsmack's big view`);
    await page.keyboard.press('Escape');
    const war = await page.$$eval('.coll-tile', l => l.length);
    check(war > 0 && war < all && await page.$$eval('.coll-side [aria-pressed=true]', l => l.length) === 2, `${name}: and keeps its 2 filters (${war} cards)`);

    // a game still starts normally after visiting the collection
    await page.click('[data-col=close]');
    await page.click('[data-ui=start]');
    await page.waitForSelector('.picker .pick');
    check(true, `${name}: a game starts after closing the collection`);
    await page.close();
  }
  await browser.close();
  if (errors.length) console.log('Page errors:\n' + errors.join('\n'));
  console.log(fails.length || errors.length ? `${fails.length} checks failed` : 'All collection checks passed.');
  process.exitCode = fails.length || errors.length ? 1 : 0;
})();
