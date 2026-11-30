# Greed (browser build)

Playtest build of Greed, rules 2.3 plus the Proposed 2.4 changes (1 starting Hero, Pokemon-style mulligan, rooms before the draw, 75 loot to win, cards cost 1 more, a once-per-game last stand). Each one is a switch on the Rules flags screen. Hot-seat (two players, one screen), Play vs AI, or Online with a room code, plus a Tutorial that teaches a new player in a guided game. Dark card-table UI: real card frames, a fanned hand carousel, tap to aim, attack arrows, a first-rooms reveal, a "Race to 75" bar with a How to win screen, and move hints (the best move by the math gets a green star and a one-line reason; turn them off with the Hints button).

## Play

Play online at https://uurath.github.io/greed-web/ (once GitHub Pages is on), or open `dist/index.html` in any browser. That one file has everything, including the card data.

## Play online (two devices)

1. Host: open the game, pick **Online**, type your name, tap **Create a room**. You get a 5-character code.
2. Send the code (or **Copy invite link**) to your opponent.
3. Guest: open the game (or the link), pick **Online**, type your name and the code, tap **Join**.
4. Host: pick who goes first and tap **Start game**. The host's rules flags are used.

If a tab drops or a phone goes to sleep, open the same page again: the game picks up where it was. Free, no account (PeerJS introduces the two browsers, then they talk directly). `?net=local` plays two tabs of one browser against each other for testing.

## Update card data

1. In the Greed workbook, download the Cards, Encounters and Monsters tabs as CSV (File, Download, CSV, one tab at a time).
2. Either pick them on the setup screen (quick test), or save them over `data/cards.csv`, `data/encounters.csv` and `data/monsters.csv` and run `python3 build.py` (permanent).

## Add sounds

Name each file after its event (list in `sfx/README.txt`), put it in `sfx/` as .mp3, .ogg or .wav, and run `python3 build.py`. Missing sounds are silent.

## Add card art

Drop images into `art/` named by card or Encounter ID (`gutsmack.png`), then run `python3 build.py`. Missing art shows a placeholder.

## Develop

- `src/engine.js` rules, `src/effects.js` card and Encounter handlers by ID, `src/config.js` rules numbers and open-ruling switches, `src/ui.js` screen.
- `python3 build.py` bundles everything into `dist/index.html` (itch.io, play.uurath.com) and `dist/greed-artifact.html`.
- `node tests/sim.js 300` runs bot-vs-bot crash checks. `node tests/balance.js 400 base` runs balance sims with the test bot. `node tests/ai.js 40` checks the AI (fair play, win rates). `node tests/online.js 60` checks online play (hidden info, reconnects) and `node tests/ui-online.js` plays a host and a guest in two browsers. `node tests/ui-smoke.js`, `node tests/ui-ai.js`, `node tests/ui-setup.js`, `node tests/ui-round2.js`, `node tests/ui-tutorial.js` and `node tests/ui-goal.js` run headless browser checks. `node tests/tutorial.js` plays every path through the tutorial (its 3 choices) and checks the numbers its text quotes. `node tests/balance.js 1000 mulligan` compares the mulligan on and off.

See `docs/DESIGN.md` for how it fits together.
