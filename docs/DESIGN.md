# Greed browser build: technical design (milestone 1)

Rules version: 2.1 (Greed v2 doc, Nov 28 2026). Build: plain HTML and JavaScript, no engine, no install. Runs from one file.

## Why plain JS and not Godot

- The plan is itch.io first, then play.uurath.com. A static HTML file uploads to both as is.
- Phones open it with no app and no export step.
- The rules engine is ordinary JavaScript, so the same code later runs the AI opponent and the online server.
- If we ever want Godot for art and animation, the engine can still be the source of truth for rules.

## Three layers

1. **Data** (`data/*.csv`). Card and Encounter text, stats and IDs, exported from the Greed workbook. Nothing about a specific card is written into the code. Change a cost in the sheet, export, and the game changes.
   - `cards.csv` = the Cards tab as is.
   - `encounters.csv` = the Encounters tab as is.
   - `monsters.csv` = the Monsters tab (one row per monster: Count, Health, Reward Loot, Encounter ID). Total Health, Total Loot and the Encounter name are formulas in the sheet, handy for checking Mitch's 5 Health = 1 loot rule.
2. **Engine** (`src/engine.js`, `src/effects.js`). Pure rules, no screen code.
   - The whole game is one plain object, the **state** (players, zones, loot, damage, log, random seed).
   - `engine.legalActions(state)` lists every move the current player can make.
   - `engine.apply(state, action)` checks the move is legal and returns a new state. The old state is untouched, which is what makes Undo, replays and bot testing free.
   - The random seed lives in the state, so the same seed plus the same moves always replays the same game. "Copy replay" in the game exports exactly that, for bug reports.
3. **UI** (`src/ui.js`, `src/style.css`). Draws the state and turns taps into actions. It never changes the state itself. Hot-seat, the AI and online play will all just be different sources of actions.

## Systems, in build order

- **Phase loop**: Start, Armor Up, Draw, Dungeon Update, Pre-Combat, Combat, Reaction, End. Automatic steps run on their own and the game stops when someone has to choose.
- **Loot and costs**: start 20, +1 per Start Phase, loot never below 0, 0 at your Start Phase loses, 50 at your End Phase wins. Draw Phase stash or exhaust for half cost.
- **Playing cards**: 1 of each type from hand per turn, max 4 Heroes, draw on Hero play, Heroes can't act on the turn they enter. Heroic Class (with revert), Subclass, Gear slots (Weapon, Armor, Shield by tag), Equip (X) from Stash, Undead from Stash with a Priest or Wizard, Beast Companion limit, Traps set face down.
- **Combat**: Melee Attack, declared targets, Reaction Phase with Counterattack (2 loot, Ranged rules), then all damage at once. Armor soaks combat damage first. Encounter damage ignores Armor (switchable, it's marked Testing). Undefended Stash hits cost 3 loot.
- **Deaths and rewards**: Hero death loot swing, Companion death, Gear exhausted with its Hero, monster Rewards to the killer, The Heroes' Reward for beating your own Boss, Guild loot.
- **Conditions**: Slowed, Disarmed, Feared, Charmed, Poisoned, each with a proper end time ("this turn", "until the start of your next turn" and so on).
- **Encounters**: all 17 Dragon's Lair cards run their New Encounter, End Phase and Reward text, including choices (Ambush, Watch House, Ritual Chamber, Bellowing Pit, Loot Goblin, Oozing Hallway, Lillith). Your own room always hits you; your opponent's room only hits you if you attacked its monsters.
- **Card effects**: a small set of shared hooks (stat changes, cost changes, attack bonuses, untargetable, on stash) plus named handlers keyed by card ID. Automated now: Beastman, Fili Fireforge, Luva Lightfist, Bonnie Big Back, Werebat, Banshee, Rix the Ready (On Play), Berserker, Undead Hunter, Cavalier, Defender, Runecaster, Whip, Spear, Backpack, Belt Pouch, Flint and Steel.
- **Everything else** shows its text in the log and on the card, and you resolve it with the Manual fixes panel (loot, damage, Armor, conditions, move a card). This keeps every card playable today while automation catches up. Biggest manual group: the 9 older Heroes' "Action" lines (waiting on R11) and most Reactions other than Counterattack.

## Card art

- Every card and Encounter has an art window, keyed by its ID from the workbook: `art/gutsmack.png`, `art/battle-axe.png`, `art/enc-lightfist-inn.png`.
- Until a card has art, the window shows a placeholder (initials on the card type's colour), so cards can get art one at a time.
- Frame is 4:3 (400x300 is plenty). PNG, JPG or WebP. Pixel art works: one CSS setting (`--art-render: pixelated`) keeps pixels sharp instead of blurry.
- `build.py` embeds everything in `art/` into the single file, so itch.io and the playable link still need just one file. Very large art sets can move to separate files later without changing the cards.
- Next art steps: monster art per monster, full card view when you tap a card, and the Chapter panoramas Mitch planned (each chapter's cards forming one picture side by side).

## Open rulings are switches, not guesses

Each open ruling is a flag on the setup screen. The default is how the 2.1 doc reads today. Flip one to playtest the other answer. Nothing here settles a ruling.

- R28: Slave Pens Human Soldier Health (default 1).
- R29 Traps: max face down at once (default no cap), springs per Reaction Phase (default any), springing uses a creature's Reaction (default no).
- R30 Poisoned: magic damage ignores Armor (default yes, read from Banshee's text), Free Actions count (yes), Reactions count (yes). Duration: until removed by hand.
- R31 Melee Attack: Main Action (default) or Quick, Companions attack (default yes), starting Heroes act on turn 1 (default yes).
- R32 Heroic Class revert: damage carries over (default no).
- R11 older Heroes' Action: not automated, so no flag needed yet.
- R33 Familiars: no Familiar cards exist yet, so not built.

## Gaps the doc doesn't answer (candidates for new rulings)

The engine needed an answer for these. Each is a flag or a noted default, and none is written into the rules doc.

1. Can Counterattack hit any enemy creature, or only ones that attacked this turn? Default: only attackers.
2. Is there a Reaction Phase when nobody attacked? Default: skipped.
3. Where does a non-Gear Item go after use (Backpack, Flint and Steel)? Default: Exhausted.
4. Ties for "highest/lowest Health Hero": default random.
5. Hero cost is blank: default 0.
6. Drawing from an empty Main deck: nothing happens.
7. Lillith's forced attack happens when that player enters Combat (or ends Pre-Combat).
8. Loot Goblin's New Encounter: every Hero on both sides hits it once, automatically, without using its action.
9. Bellowing Pit: the opponent picks among the victim's creatures, 2 different creatures per Troll.
10. Ritual Knife End Phase and Reward: wording is ambiguous, left to resolve by hand.

## Testing

- `node tests/sim.js 300`: 300 random-bot games plus 50 with every switch flipped. Checks no crashes, every game ends, loot never negative, all 40 cards accounted for. Current result: 0 crashes. Note that random bots spend loot badly, so their game length (median 11 turns) says nothing about balance.
- `node tests/balance.js 400 base`: balance sims with the test bot (`src/smartbot.js`), which plays to win and skips manual-only cards. Other scenarios: `armorOn`, `aggroVsPve`, `r31quick`, `heroCost3`, `rewardsX2`, `shortDungeon` and more (see the `sets` list in the file). `node tests/balance.js 200 arch` runs the archetype decks against each other. Prints game length, win reasons, first-player edge and a loot-flow breakdown.
- `node tests/ui-smoke.js`: opens the built page in a headless browser at desktop and phone size, clicks random moves, takes screenshots.

## Next milestones

1. Jacob playtests hot-seat, logs bugs with Copy replay.
2. Automate the manual list card by card as rulings land (R11 first).
3. Deck builder (pick 4 starters, 36 cards, Encounter deck) instead of random test decks.
4. AI opponent on the same engine (it only needs legalActions and a way to score a state).
5. Online play: send actions, not states, between two browsers. Then itch.io, then play.uurath.com.
