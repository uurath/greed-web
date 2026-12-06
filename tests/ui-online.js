// Headless check of Online play: a host on a desktop and a guest on a phone, in separate browsers.
// The host makes a room, the guest opens the invite link and joins, both play with random taps.
// Checks: the guest never holds or shows the host's hand, no pass-the-device screen, no Undo,
// moves go both ways, the guest reloading its tab rejoins the same game, the host reloading its
// tab opens the room again and the guest reconnects on its own, and no page errors.
// Uses a local PeerJS server when the `peer` package is installed (npm i peer), so the real
// WebRTC path runs; otherwise two tabs of one browser over BroadcastChannel (?net=local).
// Run: node tests/ui-online.js [shots dir]
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const out = process.argv[2] || path.join(root, 'shots');
fs.mkdirSync(out, { recursive: true });
const fails = [], errors = [];
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails.push(msg); };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.csv': 'text/csv', '.json': 'application/json' };
let PeerServer = null;
try { ({ PeerServer } = require(process.env.GREED_PEER || 'peer')); } catch (e) { PeerServer = null; }

(async () => {
  const srv = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
    if (!f.startsWith(root)) { r.writeHead(403); r.end(); return; }
    fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
  }).listen(0);
  const port = srv.address().port;
  let peerSrv = null, q = 'net=local';
  if (PeerServer) { const pp = 9000 + Math.floor(Math.random() * 900); peerSrv = await new Promise(r => { const app = PeerServer({ port: pp, host: '127.0.0.1', path: '/' }, server => r(server)); }); q = 'peer=127.0.0.1:' + pp; }
  console.log(PeerServer ? 'transport: PeerJS (WebRTC) with a local PeerJS server' : 'transport: BroadcastChannel (npm i peer to test the WebRTC path)');
  const base = `http://localhost:${port}/dist/index.html?${q}`;
  const browser = await chromium.launch();
  const desk = { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 };
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
  let hostCtx, guestCtx;
  if (PeerServer) { hostCtx = await browser.newContext(desk); guestCtx = await browser.newContext(phone); }
  else { hostCtx = guestCtx = await browser.newContext({ viewport: desk.viewport, deviceScaleFactor: 2 }); }
  const watch = (page, who) => {
    page.on('pageerror', e => errors.push(who + ': ' + e.message));
    page.on('console', m => { if (m.type() === 'error' && !/favicon|fonts\.g/.test(m.text())) errors.push(who + ' console: ' + m.text()); });
  };
  const host = await hostCtx.newPage(); watch(host, 'host');
  const guest = await guestCtx.newPage(); watch(guest, 'guest');
  if (!PeerServer) await guest.setViewportSize(phone.viewport);

  // ---- host makes a room ----
  await host.goto(base);
  await host.waitForSelector('[data-ui=start]');
  await host.click('.mode:has(input[value=online])');
  check(await host.isVisible('[data-ui=netcreate]') && !(await host.isVisible('[data-ui=start]')), 'host: Online mode shows Create a room, hides Start game');
  await host.fill('#netname', 'Jacob');
  await host.screenshot({ path: `${out}/online-desktop-setup.png` });
  await host.click('[data-ui=netcreate]');
  await host.waitForSelector('.room-code');
  const code = await host.evaluate(() => Greed._app.net.code);
  check(/^[A-Z2-9]{5}$/.test(code), `host: room code ${code}`);
  check(/host=/.test(host.url()), 'host: address remembers the room (?host=)');
  check(!(await host.isEnabled('[data-ui=netstart]')), 'host: Start is off until someone joins');
  await host.waitForTimeout(500);
  await host.screenshot({ path: `${out}/online-desktop-lobby-waiting.png` });

  // ---- guest opens the invite link ----
  await guest.goto(`${base}&room=${code}`);
  await guest.waitForSelector('#netcode');
  check((await guest.inputValue('#netcode')) === code, 'guest: invite link fills in the code');
  await guest.fill('#netname', 'Mitch');
  await guest.screenshot({ path: `${out}/online-phone-join.png` });
  await guest.click('[data-ui=netjoin]');
  await guest.waitForFunction(() => Greed._app.net && Greed._app.net.status === 'connected', null, { timeout: 20000 });
  await host.waitForSelector('[data-ui=netstart]:not([disabled])', { timeout: 10000 });
  check(true, 'guest joined, host can start');
  await guest.waitForTimeout(300);
  await guest.screenshot({ path: `${out}/online-phone-lobby.png` });
  await host.screenshot({ path: `${out}/online-desktop-lobby.png` });

  // ---- play ----
  await host.selectOption('#netfirst', '1'); // guest goes first, so both sides move early
  await host.click('[data-ui=netstart]');
  await guest.waitForFunction(() => !!Greed._app.state, null, { timeout: 10000 });
  check(true, 'guest got the game');
  const leak = await guest.evaluate(() => {
    const s = Greed._app.state;
    return { rng: s.rng !== undefined, seed: s.seed !== null, hostHand: s.players[0].hand.filter(u => u && s.objs[u]).length, deckOpen: s.players[0].deck.some(u => u) };
  });
  check(!leak.rng && !leak.seed && !leak.deckOpen, 'guest: no dice seed, host deck hidden');

  const pages = [[host, 'host', 0], [guest, 'guest', 1]];
  let guestHints = 0, guestMoves = 0, hostMoves = 0, curtains = 0, handLeaks = 0, undoShown = 0, shots = {}, reloads = 0, reloadedOk = 0, hostReopened = false, lostShot = false;
  async function tapOnce(page, seat) {
    if (await page.$('[data-ui=revealdone]')) { await page.click('[data-ui=revealdone]'); return 'reveal'; }
    if (await page.$('.banner [data-ui=banner]')) { await page.click('.banner [data-ui=banner]').catch(() => {}); return 'banner'; }
    if (await page.$('.scrim .inspect')) { await page.click('.x-close').catch(() => {}); return 'inspect'; }
    if (await page.$('.confirm-box')) { await page.click('[data-ui=confirmyes]').catch(() => {}); return 'confirm'; }
    const mine = await page.evaluate(sv => { const a = Greed._app; return !!(a.state && !a.state.winner && a.actions_now && a.actions_now.length && a.engine.actor(a.state) === sv && !(a.net && a.net.busy)); }, seat);
    if (!mine) return null;
    const can = await page.$$('.pick, .hcard.can, .unit.can, .mon.can, .tgt');
    if (can.length && Math.random() < 0.5) { await can[Math.floor(Math.random() * can.length)].click().catch(() => {}); return 'card'; }
    const btns = await page.$$('[data-act]');
    if (!btns.length) return null;
    await btns[Math.floor(Math.random() * btns.length)].click().catch(() => {});
    return 'move';
  }
  const t0 = Date.now();
  for (let i = 0; i < 2000 && Date.now() - t0 < 150000; i++) {
    const info = await host.evaluate(() => { const s = Greed._app.state; return s ? { turn: s.turn, phase: s.phase, winner: !!s.winner, n: Greed._app.actions.length, actor: Greed._app.engine.actor(s) } : null; });
    if (!info || info.winner) break;
    for (const [page, who, seat] of pages) {
      if (await page.$('.curtain')) curtains++;
      if (await page.$('[data-ui=undo]')) undoShown++;
      if (who === 'guest') {
        const g = await guest.evaluate(() => { const s = Greed._app.state; if (!s) return { leak: 0 }; return { leak: s.players[0].hand.filter(u => u && s.objs[u]).length && !(s.pending && s.pending.ctx && s.pending.ctx.forced) ? 1 : 0, shownHost: [...document.querySelectorAll('.hcard')].some(el => !s.players[1].hand.includes(el.dataset.sel)) }; });
        if (g.leak || g.shownHost) handLeaks++;
        if (await guest.evaluate(() => !!(Greed._app.hint && Greed._app.hint.state === Greed._app.state && Greed._app.hint.h))) guestHints++;
      }
      if (who === 'guest' && !shots.mull && await guest.$('.picker.mull [data-act]')) { shots.mull = true; await guest.waitForTimeout(200); await guest.screenshot({ path: `${out}/online-phone-mulligan.png` }); }
      const r = await tapOnce(page, seat);
      if (r === 'move' || r === 'card') { if (who === 'host') hostMoves++; else guestMoves++; }
    }
    if (info.turn >= 3 && info.phase === 'precombat' && !shots.mid) {
      shots.mid = true;
      for (const pg of [host, guest]) if (await pg.$('.confirm-box')) await pg.click('[data-ui=confirmno]').catch(() => {});
      if (await guest.$('.banner [data-ui=banner]')) await guest.click('.banner [data-ui=banner]').catch(() => {});
      await guest.waitForTimeout(700);
      await host.screenshot({ path: `${out}/online-desktop-game.png` });
      await guest.screenshot({ path: `${out}/online-phone-game.png` });
    }
    // the guest reloads its tab mid-game: it should rejoin the same game on its own
    if (info.turn >= 4 && !reloads) {
      reloads++;
      const before = info.n;
      await guest.reload();
      try {
        await guest.waitForFunction(() => Greed._app.state && Greed._app.net && Greed._app.net.status === 'connected' && !Greed._app.net.busy, null, { timeout: 25000 });
        const n = await guest.evaluate(() => Greed._app.net.n);
        reloadedOk = n >= before ? 1 : 0;
      } catch (e) { reloadedOk = 0; }
    }
    // the host reloads: the guest sees Reconnecting, the room opens again, the game carries on
    if (info.turn >= 6 && !hostReopened) {
      hostReopened = true;
      const before = info.n;
      await host.reload();
      try { await guest.waitForSelector('.net-lost', { timeout: 15000 }); await guest.screenshot({ path: `${out}/online-phone-reconnecting.png` }); lostShot = true; } catch (e) { lostShot = false; }
      try {
        await host.waitForFunction(b => Greed._app.state && Greed._app.actions.length >= b, before, { timeout: 15000 });
        await guest.waitForFunction(() => Greed._app.net && Greed._app.net.status === 'connected' && Greed._app.state, null, { timeout: 40000 });
        await host.waitForFunction(() => Greed._app.net.sess.guest() && Greed._app.net.sess.guest().online, null, { timeout: 10000 });
        hostReopened = 'ok';
      } catch (e) { hostReopened = 'failed: ' + e.message.split('\n')[0]; }
    }
    if (info.turn >= 9 && shots.mid && hostReopened) break;
  }
  const end = await host.evaluate(() => ({ turn: Greed._app.state.turn, winner: !!Greed._app.state.winner }));
  console.log(`played to turn ${end.turn}${end.winner ? ' (game over)' : ''}: host ${hostMoves} taps, guest ${guestMoves} taps`);
  check(hostMoves > 3 && guestMoves > 3, 'both players made moves');
  check(end.turn >= 5, 'game moved past turn 5');
  check(!!shots.mull, 'guest got its own Keep or Mulligan screen');
  check(curtains === 0, 'no pass-the-device screen online');
  check(guestHints > 0, `guest got move hints from the host (${guestHints} times)`);
  check(undoShown === 0, 'no Undo button online');
  check(handLeaks === 0, 'guest never held or showed the host\'s hand');
  check(reloads === 1 && reloadedOk === 1, 'guest reloaded its tab and rejoined the same game');
  check(lostShot, 'guest saw Reconnecting while the host was gone');
  check(hostReopened === 'ok', 'host reloaded, room opened again, guest reconnected (' + hostReopened + ')');
  // the guest's move list only ever comes from the host: forging an illegal move does nothing
  const forged = await guest.evaluate(async () => {
    const a = Greed._app, n0 = a.net.n;
    a.net.sess.act({ type: 'endTurn', label: 'cheat' }, a.net.n); // not the guest's turn, or not legal now
    await new Promise(r => setTimeout(r, 600));
    return { n0, n1: a.net.n };
  });
  const hostN = await host.evaluate(() => Greed._app.actions.length);
  check(hostN === forged.n1, 'forged move from the guest was not applied (' + JSON.stringify(forged) + ', host ' + hostN + ')');

  // ---- Manual fixes from the guest: checked on the host, the host's side needs the host's OK ----
  for (const pg of [host, guest]) { if (await pg.$('.confirm-box')) await pg.click('[data-ui=confirmno]').catch(() => {}); await pg.evaluate(() => { Greed._app.drawer = null; Greed._app.inspect = null; Greed._ui.render(); }); }
  const live = await host.evaluate(() => { const s = Greed._app.state; return !s.winner && Object.keys(s.objs).some(u => s.objs[u].owner === 0 && s.objs[u].conds && Greed._app.engine.zoneOf(s, u) === 'party'); });
  console.log('fix checks: ' + JSON.stringify(await host.evaluate(() => { const s = Greed._app.state; return { winner: !!s.winner, turn: s.turn, party0: s.players[0].party.length }; })));
  if (live) {
    const flashText = pg => pg.evaluate(() => { const el = document.querySelector('#flash'); return el && !el.hidden ? el.textContent : ''; });
    const loot0 = await host.evaluate(() => Greed._app.state.players.map(P => P.loot));
    // a changed page sends a loot fix as text: refused, nothing changes
    await guest.evaluate(() => { const a = Greed._app; a.net.sess.act({ type: 'manual', op: 'loot', player: 1, delta: '5' }, a.net.n); });
    await guest.waitForTimeout(700);
    const loot1 = await host.evaluate(() => Greed._app.state.players.map(P => P.loot));
    check(JSON.stringify(loot0) === JSON.stringify(loot1), `fix: loot "5" sent as text is refused (${loot0} -> ${loot1})`);
    check(/whole numbers/.test(await flashText(guest)), 'fix: the guest is told why');
    // own loot +1: goes straight through, the host gets a note
    await guest.evaluate(() => Greed._ui.act({ type: 'manual', op: 'loot', player: 1, delta: 1 }));
    await host.waitForFunction(l => Greed._app.state.players[1].loot === l + 1, loot1[1], { timeout: 5000 }).catch(() => {});
    check(await host.evaluate(l => Greed._app.state.players[1].loot === l + 1, loot1[1]), 'fix: own +1 loot applies once (no 205)');
    check(/Manual fix/.test(await flashText(host)), 'fix: the host is told about it');
    // the guest's fixes drawer says which fixes ask first
    await guest.waitForFunction(() => !Greed._app.net.busy, null, { timeout: 5000 }).catch(() => {});
    await guest.evaluate(() => { Greed._app.drawer = 'fixes'; Greed._ui.render(); const f = document.querySelector('#flash'); if (f) f.hidden = true; });
    await guest.waitForTimeout(300);
    check(/ask them to allow it first/.test(await guest.textContent('.drawer')), 'fix: guest drawer explains the host is asked');
    await guest.screenshot({ path: `${out}/online-phone-fixes.png` });
    await guest.evaluate(() => { Greed._app.drawer = null; Greed._ui.render(); });
    // +1 damage on the host's Hero: the host gets an Allow dialog, nothing changes until then
    const hero = await host.evaluate(() => { const s = Greed._app.state; return Object.keys(s.objs).find(u => s.objs[u].owner === 0 && s.objs[u].conds && Greed._app.engine.zoneOf(s, u) === 'party'); });
    const dmg0 = await host.evaluate(u => Greed._app.state.objs[u].damage, hero);
    await guest.evaluate(u => Greed._ui.act({ type: 'manual', op: 'damage', uid: u, delta: 1 }), hero);
    await host.waitForSelector('.fix-ask', { timeout: 5000 }).catch(() => {});
    check(!!(await host.$('.fix-ask')), "fix: the host is asked about a fix on the host's Hero");
    check(await host.evaluate(([u, d]) => Greed._app.state.objs[u].damage === d, [hero, dmg0]), 'fix: nothing changes before the host answers');
    await host.screenshot({ path: `${out}/online-desktop-fix-ask.png` });
    await guest.waitForTimeout(200);
    check(/Asked Jacob/.test(await flashText(guest)), 'fix: the guest sees it is waiting for the host');
    await guest.screenshot({ path: `${out}/online-phone-fix-asked.png` });
    // a second ask while the first is open is turned away
    await guest.evaluate(u => { const a = Greed._app; a.net.sess.act({ type: 'manual', op: 'damage', uid: u, delta: 1 }, a.net.n); }, hero);
    await guest.waitForTimeout(500);
    check(/hasn’t answered/.test(await flashText(guest)), 'fix: one question at a time');
    await host.click('[data-ui=fixyes]');
    await host.waitForTimeout(500);
    check(await host.evaluate(([u, d]) => { const o = Greed._app.state.objs[u]; return o.damage === d + 1 || (o.armorDmg || 0) > 0 || Greed._app.engine.zoneOf(Greed._app.state, u) !== 'party'; }, [hero, dmg0]), 'fix: Allow applies the fix');
    check(/allowed/.test(await flashText(guest)), 'fix: the guest hears it was allowed');
    // Say no: nothing changes
    const loot2 = await host.evaluate(() => Greed._app.state.players[0].loot);
    await guest.evaluate(() => Greed._ui.act({ type: 'manual', op: 'loot', player: 0, delta: -1 }));
    await host.waitForSelector('.fix-ask', { timeout: 5000 }).catch(() => {});
    await host.click('[data-ui=fixno]').catch(() => {});
    await host.waitForTimeout(500);
    check(await host.evaluate(l => Greed._app.state.players[0].loot === l, loot2), "fix: Say no leaves the host's loot alone");
    check(/said no/.test(await flashText(guest)), 'fix: the guest hears the answer');
  } else check(true, 'fix checks skipped: the game ended before them');

  // ---- leaving ----
  await guest.click('[data-ui=setup]');
  await guest.click('[data-ui=netleave]');
  await host.waitForFunction(() => !Greed._app.net.sess.guest().online, null, { timeout: 10000 });
  check(true, 'guest left, host sees it');
  check(!(/room=/.test(guest.url())), 'guest address forgets the room after leaving');

  // ---- the other modes still start ----
  const solo = await browser.newPage({ viewport: { width: 1000, height: 800 } }); watch(solo, 'hotseat');
  await solo.goto(`http://localhost:${port}/dist/index.html`);
  await solo.waitForSelector('[data-ui=start]');
  await solo.click('[data-ui=start]');
  check(await solo.evaluate(() => !!Greed._app.state && !Greed._app.net && !Greed._app.bot), 'Hot-seat still starts');
  await solo.click('[data-ui=setup]');
  await solo.click('.mode:has(input[value=ai])');
  await solo.click('[data-ui=start]');
  check(await solo.evaluate(() => !!Greed._app.state && Greed._app.bot), 'Play vs AI still starts');

  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''));
  await browser.close(); srv.close(); if (peerSrv) peerSrv.close();
  console.log(fails.length ? `\n${fails.length} FAILED` : '\nall online UI checks passed');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
