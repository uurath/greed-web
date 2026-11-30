// Browser check for Mitch's reports (Nov 30 2026): a card with no move says why (Full-plate with no
// Warrior), Ashe Nightshade's Quick Action shows up when you tap her, Fili's discount shows on the
// cost coin, the new Fireball text, and a Neutral Hero's big card. Desktop and phone, with screenshots.
// Run: node tests/ui-mitch.js   (needs dist/index.html, run python3 build.py first)
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const shots = path.join(__dirname, '..', 'shots');
fs.mkdirSync(shots, { recursive: true });
let fails = 0;
const ok = (name, cond, info) => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond || info === undefined ? '' : ' ' + JSON.stringify(info))); if (!cond) fails++; };

async function setUp(page) {
  await page.goto('file://' + path.join(__dirname, '..', 'dist', 'index.html'));
  await page.waitForSelector('[data-ui=start]');
  if (await page.isChecked('#solo')) await page.uncheck('#solo');
  await page.click('.mode:has(input[value=hotseat])');
  await page.click('[data-ui=start]');
  await page.waitForTimeout(300);
  // A hand-made board: Player 1 has Ashe Nightshade, Fili Fireforge and Ghost Girl; Full-plate, Fireball and Krag in hand.
  await page.evaluate(() => {
    const G = Greed, app = G._app;
    const MIDS = ['enc-ambush-at-the-inn', 'enc-local-graveyard', 'enc-watch-house-on-fire', 'enc-the-dark-gates', 'enc-castle-courtyard', 'enc-madman-s-pathway', 'enc-oozing-hallway', 'enc-slave-pens'];
    const deck = (start, extra) => ({ start, main: extra.concat(Array(36).fill('helmet')).slice(0, 36), ch1: 'enc-stockade', mids: MIDS, boss: 'enc-zayvrot-the-red-death' });
    app.config = Object.assign({}, app.config, { startingHeroes: 4 });
    const e = app.engine = G.createEngine(app.db, app.config);
    let s = e.newGame({ seed: 7, names: ['Jacob', 'Mitch'], decks: [deck(['ashe-nightshade', 'fili-fireforge', 'ghost-girl'], ['full-plate', 'fireball', 'krag-the-crabman', 'gladiator']), deck(['bonnie-big-back', 'thalwen-redwood'], [])], first: 0 });
    let g = 0;
    while (!(s.turn === 3 && s.phase === 'precombat' && s.active === 0 && !s.pending) && g++ < 80) {
      const A = e.legalActions(s);
      s = e.apply(s, A.find(a => a.type === 'dungeon' && a.mode === 'stay') || A.find(a => a.type === 'draw' && a.mode === 'none') || A.find(a => a.type === 'endTurn') || A.find(a => a.type === 'doneReacting') || A[0]);
    }
    const P = s.players[0];
    ['full-plate', 'fireball', 'krag-the-crabman'].forEach(id => {
      const u = P.deck.concat(P.stash).find(x => s.objs[x].id === id);
      if (u && !P.hand.includes(u)) { P.deck = P.deck.filter(x => x !== u); P.stash = P.stash.filter(x => x !== u); P.hand.unshift(u); }
    });
    P.loot = 10; s.players[1].loot = 30;
    app.state = s; app.history = []; app.actions = []; app.reveal = 'done'; app.overlay = null; app.shownActor = e.actor(s); app.sel = null; app.inspect = null;
    const b = document.createElement('button'); b.dataset.ui = 'closedrawer'; b.id = 'rerender'; b.style.display = 'none'; document.body.appendChild(b);
  });
  await page.evaluate(() => document.getElementById('rerender').click());
  await page.waitForTimeout(300);
  const got = await page.$('text=Got it'); if (got) { await got.click(); await page.waitForTimeout(200); } // the turn recap
}
const uidOf = (page, id, zone) => page.evaluate(([id, zone]) => { const s = Greed._app.state; return s.players[0][zone].find(u => s.objs[u].id === id); }, [id, zone]);

(async () => {
  const browser = await chromium.launch();
  for (const [tag, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const page = await browser.newPage({ viewport: vp, deviceScaleFactor: 2 });
    const errors = []; page.on('pageerror', x => errors.push(x.message));
    await setUp(page);
    // 1. Full-plate: no Warrior? Fili is a Warrior, so it has moves. Gladiator: Fili is a Warrior too. Use Fireball: no Wizard, but Ghost Girl lets you cast it.
    const fb = await uidOf(page, 'fireball', 'hand');
    const fp = await uidOf(page, 'full-plate', 'hand');
    // Fili's discount: Full-plate printed 3 + 1 test - 1 Fili = 3, shown green
    const coin = await page.$(`.hand [data-sel="${fp}"] .c-cost, [data-sel="${fp}"] .c-cost`);
    const coinCls = coin ? await coin.getAttribute('class') : '', coinTip = coin ? await coin.getAttribute('title') : '';
    ok(`${tag}: Full-plate's coin shows Fili's discount (green, tooltip explains)`, /down/.test(coinCls) && /printed 3, \+1 cost test, -1 discount/.test(coinTip), { coinCls, coinTip });
    // 2. Ashe: her Quick Action is a move when you tap her
    const ashe = await page.evaluate(() => { const s = Greed._app.state; return s.players[0].party.find(u => s.objs[u].id === 'ashe-nightshade'); });
    await page.click(`[data-sel="${ashe}"]`);
    await page.waitForTimeout(250);
    const tray = await page.textContent('body');
    ok(`${tag}: tapping Ashe offers her Quick Action`, /stash a card from your hand, both players lose 2 loot/.test(tray));
    await page.mouse.move(2, 2); await page.waitForTimeout(700); // no hover zoom over the move tray in the shot
    await page.screenshot({ path: path.join(shots, `mitch-${tag}-ashe.png`) });
    // 3. Fireball's new text, and Ghost Girl lets Fili or Ashe cast it
    await page.evaluate(() => { Greed._app.sel = null; });
    await page.click(`[data-sel="${fb}"]`); await page.waitForTimeout(150);
    await page.click(`[data-sel="${fb}"]`); await page.waitForTimeout(250); // second tap: big view
    const big = await page.textContent('.inspect');
    ok(`${tag}: Fireball shows Mitch's text`, /For every 5 more loot your opponent has over you, deal 1 damage to all Heroes/.test(big));
    ok(`${tag}: Fireball can be cast (Ghost Girl lets any Hero play Wizard Spells)`, /Cast with/.test(big));
    await page.screenshot({ path: path.join(shots, `mitch-${tag}-fireball.png`) });
    await page.click('.x-close');
    // 4. A card with no move says why: make Fireball unaffordable
    await page.evaluate(() => { Greed._app.state.players[0].loot = 2; Greed._app.sel = null; });
    await page.evaluate(() => document.getElementById('rerender').click()); await page.waitForTimeout(150);
    await page.click(`[data-sel="${fb}"]`); await page.waitForTimeout(250);
    const why = await page.$('.why-not');
    const whyText = why ? await why.textContent() : '';
    ok(`${tag}: a card with no move says why ("costs 4 loot and you have 2")`, /costs 4 loot and you have 2/.test(whyText), whyText);
    await page.screenshot({ path: path.join(shots, `mitch-${tag}-why-not.png`) });
    await page.click('.x-close');
    // 5. Krag the Crabman, a Neutral Hero, in the big view
    const krag = await uidOf(page, 'krag-the-crabman', 'hand');
    await page.evaluate(() => { Greed._app.sel = null; });
    await page.click(`[data-sel="${krag}"]`); await page.waitForTimeout(150);
    await page.click(`[data-sel="${krag}"]`); await page.waitForTimeout(250);
    const kbig = await page.textContent('.inspect');
    ok(`${tag}: Krag the Crabman shows as a Neutral Hero with Play Hero`, /Krag the Crabman/.test(kbig) && /Play Hero/.test(kbig));
    await page.screenshot({ path: path.join(shots, `mitch-${tag}-krag.png`) });
    ok(`${tag}: no page errors`, !errors.length, errors);
    await page.close();
  }
  await browser.close();
  console.log(fails ? `\n${fails} failed` : '\nall ui-mitch checks passed');
  process.exit(fails ? 1 : 0);
})();
