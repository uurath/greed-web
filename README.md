# Greed (browser build)

Hot-seat playtest build of Greed, rules 2.3. Dark card-table UI: real card frames, a fanned hand carousel, tap to aim, attack arrows.

## Play

Play online at https://uurath.github.io/greed-web/ (once GitHub Pages is on), or open `dist/index.html` in any browser. That one file has everything, including the card data.

## Update card data

1. In the Greed workbook, download the Cards, Encounters and Monsters tabs as CSV (File, Download, CSV, one tab at a time).
2. Either pick them on the setup screen (quick test), or save them over `data/cards.csv`, `data/encounters.csv` and `data/monsters.csv` and run `python3 build.py` (permanent).

## Add card art

Drop images into `art/` named by card or Encounter ID (`gutsmack.png`), then run `python3 build.py`. Missing art shows a placeholder.

## Develop

- `src/engine.js` rules, `src/effects.js` card and Encounter handlers by ID, `src/config.js` rules numbers and open-ruling switches, `src/ui.js` screen.
- `python3 build.py` bundles everything into `dist/index.html` (itch.io, play.uurath.com) and `dist/greed-artifact.html`.
- `node tests/sim.js 300` runs bot-vs-bot crash checks. `node tests/balance.js 400 base` runs balance sims with the test bot. `node tests/ui-smoke.js` runs a headless browser check.

See `docs/DESIGN.md` for how it fits together.
