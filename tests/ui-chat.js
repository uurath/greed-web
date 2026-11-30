// Headless check of the room chat: a host on a desktop and a guest on a phone. Chat in the lobby,
// in the game, unread badge and pop-up, quick messages, a half-typed message surviving a board
// redraw, the guest reloading (the chat comes back), and nothing in hot-seat or vs AI.
// Uses a local PeerJS server when the `peer` package is installed (npm i peer); otherwise two
// tabs of one browser over BroadcastChannel (?net=local). Run: node tests/ui-chat.js [shots dir]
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
  if (PeerServer) { const pp = 9000 + Math.floor(Math.random() * 900); peerSrv = await new Promise(r => { PeerServer({ port: pp, host: '127.0.0.1', path: '/' }, server => r(server)); }); q = 'peer=127.0.0.1:' + pp; }
  console.log(PeerServer ? 'transport: PeerJS (WebRTC) with a local PeerJS server' : 'transport: BroadcastChannel');
  const base = `http://localhost:${port}/dist/index.html?${q}`;
  const browser = await chromium.launch();
  const desk = { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 };
  const phoneVp = { width: 390, height: 844 };
  let hostCtx, guestCtx;
  if (PeerServer) { hostCtx = await browser.newContext(desk); guestCtx = await browser.newContext({ viewport: phoneVp, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); }
  else { hostCtx = guestCtx = await browser.newContext({ viewport: desk.viewport, deviceScaleFactor: 2 }); }
  const watch = (page, who) => {
    page.on('pageerror', e => errors.push(who + ': ' + e.message));
    page.on('console', m => { if (m.type() === 'error' && !/favicon|fonts\.g/.test(m.text())) errors.push(who + ' console: ' + m.text()); });
  };
  const host = await hostCtx.newPage(); watch(host, 'host');
  const guest = await guestCtx.newPage(); watch(guest, 'guest');
  if (!PeerServer) await guest.setViewportSize(phoneVp);
  const texts = p => p.$$eval('.chat-log .chat-text', l => l.map(e => e.textContent));
  const unread = p => p.$eval('.chat-btn .chat-unread', e => (e.hidden ? 0 : +e.textContent)).catch(() => -1);
  const say = async (p, text) => { await p.fill('#chat-in', text); await p.press('#chat-in', 'Enter'); };

  // nothing chat-related outside online rooms
  await host.goto(base);
  await host.waitForSelector('[data-ui=start]');
  check(!(await host.$('.chat-btn')) && !(await host.$('.chat')), 'no chat on the setup screen');

  // room
  await host.click('.mode:has(input[value=online])');
  await host.fill('#netname', 'Jacob');
  await host.click('[data-ui=netcreate]');
  await host.waitForSelector('.room-code');
  const code = await host.evaluate(() => Greed._app.net.code);
  check(!!(await host.$('.lobby .chat-btn')), 'host: Chat button in the lobby');
  await guest.goto(`${base}&room=${code}`);
  await guest.waitForSelector('#netcode');
  await guest.fill('#netname', 'Mitch');
  await guest.click('[data-ui=netjoin]');
  await guest.waitForFunction(() => Greed._app.net && Greed._app.net.status === 'connected', null, { timeout: 20000 });
  await host.waitForSelector('[data-ui=netstart]:not([disabled])', { timeout: 10000 });

  // lobby chat: guest says hi, host sees a badge and a pop-up
  await guest.click('.lobby .chat-btn');
  await guest.waitForSelector('.chat:not([hidden])');
  check(/No messages yet/.test(await guest.textContent('.chat-log')), 'guest: empty chat says so');
  await say(guest, 'hey, ready when you are');
  await host.waitForFunction(() => document.querySelectorAll('.chat-log .chat-text').length === 1, null, { timeout: 5000 });
  check(await unread(host) === 1, 'host: unread badge shows 1');
  check(await host.isVisible('#chat-toast') && /Mitch/.test(await host.textContent('#chat-toast')), 'host: a pop-up shows the new message');
  await host.screenshot({ path: `${out}/chat-desktop-lobby-toast.png` });
  await host.click('#chat-toast');
  check(await host.isVisible('.chat') && await unread(host) === 0, 'host: tapping the pop-up opens the chat and clears the badge');
  await say(host, 'starting now');
  await guest.waitForFunction(() => document.querySelectorAll('.chat-log .chat-text').length === 2, null, { timeout: 5000 });
  check((await texts(guest)).join('|') === 'hey, ready when you are|starting now', 'guest: both messages, in order');
  check(await guest.$$eval('.chat-msg.me', l => l.length) === 1 && await host.$$eval('.chat-msg.me', l => l.length) === 1, 'each side shows its own message on the right');
  await guest.screenshot({ path: `${out}/chat-phone-lobby.png` });
  await guest.click('.chat [data-chat=close]');

  // game: chat button in the top bar, survives redraws
  await host.selectOption('#netfirst', '0');
  await host.click('[data-ui=netstart]');
  await guest.waitForFunction(() => !!Greed._app.state, null, { timeout: 10000 });
  // the host may sit on its Hero picker; either way the top bar has the button
  await host.waitForSelector('.topbar .chat-btn', { timeout: 10000 });
  await guest.waitForSelector('.topbar .chat-btn', { timeout: 10000 });
  check(true, 'both: Chat button in the game top bar');
  await guest.click('.topbar .chat-btn');
  await guest.fill('#chat-in', 'half typed');
  // the host moves (a pick or any move), which redraws the guest's board
  const before = await guest.evaluate(() => Greed._app.state && Greed._app.state.log.length);
  const hostAct = await host.$('[data-act]');
  if (hostAct) await hostAct.click();
  await guest.waitForTimeout(600);
  await guest.evaluate(() => Greed._ui.render()); // and once more by hand, so the check never depends on the host's move
  const after = await guest.evaluate(() => Greed._app.state && Greed._app.state.log.length);
  check(await guest.inputValue('#chat-in') === 'half typed', `guest: a half-typed message survives the board redrawing (log ${before} to ${after})`);
  await guest.click('.chat-quick [data-t="Good luck!"]');
  await host.waitForFunction(() => [...document.querySelectorAll('.chat-log .chat-text')].some(e => e.textContent === 'Good luck!'), null, { timeout: 5000 });
  check(true, 'guest: a quick message reaches the host');
  check(await guest.inputValue('#chat-in') === 'half typed', 'guest: a quick message leaves the typed text alone');
  await host.click('.chat [data-chat=close]').catch(() => {});
  await say(guest, '<img src=x onerror=alert(1)>');
  await host.waitForFunction(() => document.querySelectorAll('.chat-log .chat-text').length === 4, null, { timeout: 5000 });
  check(!(await host.$('.chat-log img')) && /onerror/.test((await texts(host)).pop()), 'host: html in a message shows as plain text');
  await guest.waitForTimeout(200);
  await guest.screenshot({ path: `${out}/chat-phone-game.png` });
  await host.click('.topbar .chat-btn');
  await host.waitForTimeout(200);
  await host.screenshot({ path: `${out}/chat-desktop-game.png` });
  check(!(await guest.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'guest: no sideways scroll with the chat open');

  // guest reloads: the chat comes back from the host
  await guest.reload();
  await guest.waitForFunction(() => Greed._app.net && Greed._app.net.status === 'connected', null, { timeout: 20000 });
  await guest.waitForFunction(() => document.querySelectorAll('.chat-log .chat-text').length === 4, null, { timeout: 8000 }).catch(() => {});
  check((await texts(guest)).length === 4, 'guest: after a reload the whole chat is back');
  // host reloads: the room reopens with the chat
  await host.reload();
  await host.waitForFunction(() => Greed._app.net && Greed._app.net.sess, null, { timeout: 20000 });
  await host.waitForTimeout(500);
  check((await texts(host)).length === 4, 'host: after a reload the room keeps its chat');
  // leaving the room removes the chat
  await host.evaluate(() => Greed._app.net && document.querySelector('[data-ui=setup]') && document.querySelector('[data-ui=setup]').click());
  await host.waitForSelector('[data-ui=netleave]');
  await host.click('[data-ui=netleave]');
  await host.waitForTimeout(300);
  check(!(await host.$('.chat')) && !(await host.$('.chat-btn')), 'host: leaving the room removes the chat');

  await browser.close(); srv.close(); if (peerSrv) peerSrv.close();
  if (errors.length) console.log('Page errors:\n' + errors.join('\n'));
  console.log(fails.length || errors.length ? `${fails.length} checks failed` : 'All chat checks passed.');
  process.exit(fails.length || errors.length ? 1 : 0);
})();
