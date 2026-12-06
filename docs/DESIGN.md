# Greed browser build: technical design (milestone 1)

Rules version: 2.3 (Greed v2.3 doc, Nov 28 2026). Build: plain HTML and JavaScript, no engine, no install. Runs from one file.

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

## The screen (UI overhaul, Nov 29 2026)

Added later on Nov 29: an End Phase preview line under the centre message (what the rest of your turn does if nobody reacts: damage, deaths, conditions, loot; it runs the turn on a copy with the same seed), a confirm before ending the turn while creatures can still attack, and Undo that never crosses a hand-off in hot-seat (against the bot it steps back to your last move). Since Nov 30 2026 Undo also never steps back past something new coming out (a card drawn or looked at, a room flipped, a shuffle, a roll) or past the AI's moves: the button dims and a tap says why. Before that you could draw, see the card, undo and choose differently.

Layout and habits borrowed from digital card games, with Greed's own look (dark dungeon, gold coins, blood red, iron and bone).

- **Table**: opponent on top, you at the bottom, mirrored. Each side has a player plate (loot coin with a ring that fills toward the win number, deck, hand, Stash and Exhausted piles, face-down Traps), its Encounter room with monster tokens, and its Party Zone. The centre bar holds the turn, the phase track and the main button (Draw, Stay, Done attacking, End turn and so on). In hot-seat the acting player is always at the bottom.
- **Cards are cards**: cost coin, name, art window, type banner, effect text with each label (Passive, Free Action, Quick Action, Main Action, Reaction, On Play, On Death, When Attacking) in its own colour, and Attack (gold), Armor (iron shield) and Health (blood drop) badges. Creatures in play are compact board cards with live stats, condition letters, Gear pips, and a New tag on the turn they enter. Encounter cards keep the physical deck's black and bone look.
- **Hand**: a fanned carousel. If the hand fits it fans in place; if not, it scrolls and the card at the centre sits straight while cards toward the edges tilt and drop. In solo test mode the carousel shows whoever is acting.
- **Playing**: glowing gold means a card has moves. Tap it and the tray above the hand lists its moves; any target it can aim at gets a red ring, and tapping the target fires the move. Tap the same card again (or Look) for the big readable card with live stats, attached Gear and per-card Manual fixes.
- **Zoom** (Nov 29 2026, Mitch's ask): on a computer, hovering a hand card shows a big readable copy straight above it (about 2x), and hovering any other card shows one beside it. On a phone, hold any card (hand, board, piles, the starting Hero picker) for about a third of a second: a big copy fills the screen until you let go. A hold never counts as a tap, and a drag to scroll the hand cancels it.
- **Starting Hero picker** (Rules 2.5): before the game, each player sees every Hero in their 40-card deck as full cards and taps one. The screen is opaque, so in hot-seat the second player can't see the first pick.
- **Threats**: declared attacks draw red arrows from attacker to target (Counterattacks gold, forced attacks dashed), each target shows its incoming damage, and the centre bar turns red in the Reaction Phase.
- **Choices** from Encounters and card effects appear in the tray; if the options are cards on the table, those cards get red rings too.
- **Drawers**: Log (with Copy log and Copy replay), Manual fixes (loot and draw), and each player's Stash and Exhausted piles.
- Nothing about specific cards is in the UI. It reads names, text, stats and the move list from the data and the engine, so rule changes (new flags in config.js) and new cards show up without UI changes. Art drops into the art windows by ID as before.

## Systems, in build order

- **Setup** (Rules 2.5, flag `startingHeroes`, default 1): each player picks 1 Hero from their 40-card Main deck, face down. Then shuffle, draw 7, flip, Chapter 1, roll for first. Its On Play does not trigger and it does not draw a card. More Heroes come from hand, 1 per turn (the normal 1 Hero per turn limit), up to 4. Setting the flag to 4 gives the 2.3 setup (the deck's 4 starting creatures, no pick) and plays old replays back exactly; saves from before this change load with 4.
- **First rooms before the draw** (Rules 2.5, flag `roomsBeforeDraw`, default on): after the Hero picks, both Chapter 1 rooms flip and run their New Encounter (look at the top 3, stash some) before anyone draws, so they dig the deck, not the cards under your hand. A full-screen reveal shows both rooms and what each stashed before anyone sees a hand. Off = the 2.3 order (draw, mulligan, then flip).
- **Room effect after your first draw** (Rules 2.4, from Mitch, Nov 29 2026, flag `roomNewAfterDraw`, default on): with `roomsBeforeDraw`, the rooms still flip before the opening hands, but each Chapter 1 New Encounter waits for its owner's 1st turn and resolves right after their Draw Phase (the first player skips that Draw Phase, so theirs resolves before their Dungeon Update on turn 1). So the look at the top 3 happens once you have seen your hand. A stash it makes on your turn counts for Bonnie Big Back. Off = it resolves at setup. Saves from before this load with it off.
- **Mulligan** (Rules 2.5, flags `mulligan` (default on), `mulliganBonus` (default 1), `mulliganByChoice` (default on, Jacob Nov 29 2026)): Pokemon style. An opening hand with no Hero is revealed, shuffled back and redrawn, again until it has a Hero (or the deck has none left; capped at 30). Then each player draws `mulliganBonus` extra cards per mulligan the other player took. Every mulligan counts (flag `mulliganCancel`, default off; on = Pokemon, only the difference counts). The extra draw is automatic (Pokemon makes it optional, but drawing fewer is never better in a 40-card game). `mulliganByChoice` lets a hand with a Hero take 1 mulligan by choice, and the opponent still draws the extra card (not in Pokemon). Saves from before this load with the mulligan off, and with it on a game that needs no mulligan plays out exactly as before.
- **Phase loop**: Start, Armor Up, Draw, Dungeon Update, Pre-Combat, Combat, Reaction, End. Automatic steps run on their own and the game stops when someone has to choose.
- **Guild** (Rules 2.4, from Mitch, Nov 29 2026, flag `guildPerHeroes`, default 2): in your Start Phase, after the +1, gain 1 extra loot for every 2 Guild Heroes in your Party Zone (2 or 3 = +1, 4 = +2). Guild Companions (Footmen) don't count, and two Heroes of the same race both count. 0 = the 2.3 rule (1 loot per different Guild race you control, any creature, at the end of your turn). Saves from before this load with 0. `node tests/balance.js 400 guild` compares the two.
- **Loot and costs**: start 20, +1 per Start Phase, loot never below 0, 0 at your Start Phase loses, 75 at your End Phase wins (`winLoot`, Rules 2.5; was 50 up to 2.4). Draw Phase stash or exhaust for half the printed cost (half the play cost with `exhaustPlayCost`, Rules 2.7).
- **Card costs +1** (Rules 2.5, from Mitch, Nov 29 2026, flag `costPlus`, default 1): every non-Hero card costs 1 more whenever its cost is paid (hand, Stash, Equip, Rally, Bond, springing a Trap). Discounts like Fili apply after. The cost coin shows the play cost; its tooltip spells it out ("printed 3, +1 cost test, -1 discount"), and it only turns green or red for a real discount or surcharge (Mitch read the +1 as Fili not working, Nov 30 2026). Exhausting pays half the printed cost unless `exhaustPlayCost` is on (below).
- **Rules 2.7** (Mitch and Jacob agreed in chat, Nov 30 2026; in the doc since 2.7, Jacob's OK Nov 30 2026). Four flags, all on by default, all off for saves and replays from before:
  - `uniqueHeroes`: only 1 copy of each Hero (by card) in your Party Zone. Play Hero, Undead from Stash, Worm's spring, Ritual Chamber and Ghost Girl all check it (`heroRoom`, `heroRoomWhy` in engine.js); a 2nd copy brought in by an effect stays Exhausted, like a 5th Hero.
  - `heroesNoStash`: Heroes can't be stashed. `canStash` gates the Draw Phase, Backpack, Flint and Steel, Floating Eye, Loot Goblin, Ashe and Thalwen, and `stashCard` refuses a Hero as a backstop.
  - `exhaustPlayCost`: the Draw Phase exhaust gives half the play cost before discounts (printed + `costPlus`), rounded down. Fili and other discounts never lower it. Off = half the printed cost. Mitch's report: a card showing 4 gave 1 loot.
  - `neutralHeroes`: random test decks include Mitch's 11 Neutral Heroes (Greed: Neutral Cards, Nov 30 2026). Off keeps old seeds dealing the same decks.
- **Why can't I play this?** (Nov 30 2026): when a card in your hand or Stash has no move, its big view says why (`whyNot` in engine.js): wrong phase, 1-per-type limit used, cost vs loot, no Hero room, class only, Quick or Main Action used, Stash rules.
- **Hero actions** (Nov 30 2026): a Hero with an automated action gets its own move when you tap it (type `ability`, kinds quick, main and once). Ashe Nightshade (Quick Action, from Mitch, Nov 30 2026), Bonnie Big Back's Main Action Equip (1) and Thalwen Redwood's once-a-turn stash. The other 7 older Heroes that just say Action are still manual (R11).
- **Last stand** (Rules 2.5, flags `lastHeroRevive` on, `reviveCost` 3, `reviveLimit` 1, `reviveHealthPct` 50): when the deaths step would leave a player with no Heroes, they may pay loot to keep one of the dying Heroes at half Health. Asked once per player per turn, up to `reviveLimit` times a game. Sims picked the numbers (greed-2.4-round2-old-vs-new.md).
- **Empty Reaction Phase skipped** (flag `skipEmptyReaction`, default on): when the defender has nothing they could use, the phase (and its hand-off) is skipped and the log says so.
- **Playing cards**: 1 of each type from hand per turn, max 4 Heroes, draw on Hero play, new Heroes can't take their Main Action on the turn they enter. Heroic Class (with revert), Subclass, Gear slots (Weapon, Armor, Shield by tag), Equip (X) from Stash, Undead from Stash with a Priest or Wizard, Beast Companion limit, Traps set face down.
- **Combat**: Main Action, Melee (Heroes and Companions), declared targets, Reaction Phase with Counterattack (2 loot, Ranged rules), then all damage at once. Armor soaks combat damage first. Encounter damage ignores Armor (switchable, it's marked Testing). Undefended Stash hits cost 3 loot.
- **Deaths and rewards**: Hero death loot swing, Companion death, Gear exhausted with its Hero, monster Rewards to the killer, The Heroes' Reward for beating your own Boss, Guild loot.
- **Conditions**: Slowed, Disarmed, Feared, Charmed, Poisoned, each with a proper end time ("this turn", "until the start of your next turn" and so on).
- **Encounters**: all 17 Dragon's Lair cards run their New Encounter, End Phase and Reward text, including choices (Ambush, Watch House, Ritual Chamber, Bellowing Pit, Loot Goblin, Oozing Hallway, Lillith). Your own room always hits you; your opponent's room only hits you if you attacked its monsters.
- **Card effects**: a small set of shared hooks (stat changes, cost changes, attack bonuses, untargetable, on stash) plus named handlers keyed by card ID. Automated now: Beastman, Fili Fireforge, Luva Lightfist, Bonnie Big Back, Werebat (including its Reaction), Gutsmack's Reaction, Banshee, Rix the Ready (On Play), Berserker, Undead Hunter, Cavalier, Defender, Runecaster, Whip, Spear, Buckler, Tower Shield, Hide, Backpack, Belt Pouch, Flint and Steel, and all 8 placeholder cards.
- **Neutral Heroes** (Greed: Neutral Cards, Mitch, Nov 30 2026, in cards.csv as Draft): Ghoul Knight (Rally, On Death Rally (2)), Ghost Boy (Guard 2, +2 Attack with Ghost Girl), Ghost Girl (Wizard Spells for your Heroes, brings Ghost Boy), Lizardman Priest (heal 3 Reaction, Soldier token), Turtle Sage (Priest Spells, On Death shell for 1 loot), Krag the Crabman (vanilla), Thalwen Redwood (stash once a turn, non-attack Spell from Stash when attacking), Bombur Stoutaxe (2nd Gear for +2, Gear back from Exhausted), Pip Cogwhistle (Items from Stash, no slot limit for non-Weapon, non-Armor Items), Bree Tealeaf (no Counterattacks, draw on a Hero kill), Grace Bennett (1st Companion each turn: +1 loot and it can attack). How each reading was picked is in the card's Notes column. On Death prompts queue in `s.deathQueue` and run in the deaths step.
- **Card Reactions** (Nov 29 2026): in the Reaction Phase the defender also gets Guard (Buckler, Tower Shield: this Hero takes the hit), Hide (2 less from one attack), Gutsmack (send a hit to one of your Undead) and Werebat (send a hit on it to one of your Companions). Disarmed turns off Gear Reactions, Feared turns off all of them, and each creature still gets 1 Reaction.
- **Spells**: cast by a Hero of the Spell's class (Runecaster counts as a Wizard), using that Hero's Quick Action when the Spell says Quick Action.
- **Traps**: a Trap with a handler resolves when sprung. Rusty Bear Trap's 3 damage lands with the rest of combat damage.
- **Placeholder cards** (Nov 29 2026, Status "Placeholder" in cards.csv, for Mitch to rewrite): Zombie, Lynx Medic, Footmen, Giant Spider (Companions), Fireball, Heal, Poison Strikes (Spells), Rusty Bear Trap. Before these, the build had no Companions, Spells or Traps, so 10 Heroes had lines that never did anything. Notes and old vs new text: greed-2.4-draft-cards.md in the project files.
- **Simplified card text (draft)**: Buckler and Tower Shield use a Guard keyword; Werebat, Zed, Fili, Whip, Spear, Banshee and Ashe have shorter text. Each card's Notes column keeps the old text. Not in the rules doc until Mitch OKs it.
- **Everything else** shows its text in the log and on the card, and you resolve it with the Manual fixes panel (loot, damage, Armor, conditions, move a card). This keeps every card playable today while automation catches up. Biggest manual group: the 9 older Heroes' "Action" lines (waiting on R11) and most Reactions other than Counterattack.

## Card art

- Every card and Encounter has an art window, keyed by its ID from the workbook: `art/gutsmack.png`, `art/battle-axe.png`, `art/enc-lightfist-inn.png`.
- Until a card has art, the window shows a placeholder (initials on the card type's colour), so cards can get art one at a time.
- Frame is 4:3 (400x300 is plenty). PNG, JPG or WebP. Pixel art works: one CSS setting (`--art-render: pixelated`) keeps pixels sharp instead of blurry.
- `build.py` embeds everything in `art/` into the single file, so itch.io and the playable link still need just one file. Very large art sets can move to separate files later without changing the cards.
- Next art steps: monster art per monster, full card view when you tap a card, and the Chapter panoramas Mitch planned (each chapter's cards forming one picture side by side).

## Rulings are switches, not guesses

Every ruling the engine needs is a flag on the setup screen. Defaults always match the doc. Settled ones stay as switches so old replays still play back and we can A/B a change.

Settled in 2.2 (Mitch, Nov 28 2026):

- R28: Slave Pens Human Soldiers are 1/1/1 (Health, Attack, Armor).
- R29 Traps: place 1 per turn, no cap face down, spring any number. Zed pays the Trap's cost (his Action is still manual, R11).
- R30 Poisoned: 1 magic damage per action of any kind (Free, Quick, Main, Reaction). Magic damage goes through Armor unless that Armor works against magic (Banshee). Duration comes from the card that gave it.
- R31 "Main Action, Melee": Heroes and Companions get 1 Main Action each. A new Hero only loses its Main Action on the turn it comes in (flag `R31_entryBlocksMainOnly`). Heroic Class and Subclass cards don't count as new Heroes.
- R32 Heroic Class revert: damage carries over, set to 1 Health if lethal (default now on).

Settled in 2.3: monster Rewards are 2 loot per 5 Health (in monsters.csv), Hero death swing is 2, Rogue/Priest/Wizard Heroes have 10 Health (Werebat 6), Banshee's Charm fixed, Zed's On Play confirmed, springing a Trap isn't tied to a creature, a 5th Hero fizzles into the Exhausted pile (Ritual Chamber return checks this), Familiar rules done (no Familiar cards yet, so not built).

New card: Worm the Avarice. "Play this card like it's a Trap" is automated: set it face down as your 1 Trap, spring it in your opponent's Reaction Phase (not with 4 Heroes out), it comes into play, you draw 1, On Play is shown to resolve by hand. Its Attack Action and On Death are manual until R35 is answered.

Still open: R34 starting Heroes on turn 1 (with 1 starting Hero this matters less: it still acts on turn 1 by default), R35 Worm questions, R11 older Heroes' Action (manual).

## Sim tests (not rules)

- `monsterLootPer5Health`: 0 uses the card's Reward. 2 pays 2 loot per 5 Health, rounded, for monsters whose card gives a base loot Reward. Bonus Reward text (all die in one turn, last Skeleton, Zayvrot) is unchanged.
- `heroKillGain` / `heroDeathLoss`: the Hero death swing, 2 in the doc (2.3).
- `suspendedCards`: card IDs kept out of random test decks, for outliers like `beastman` while cards are still being made. Mitch's call: suspend, don't nerf, until the game works.
- `node tests/balance.js 1000 current` runs the doc as is (Beastman suspended): a mirror match and hunter vs fighter in both seats. Mitch's 2.2 tests are recorded in greed-2.2-sims.md; 2.3 adopted test 3.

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
10. Ritual Knife End Phase: automated (Jacob, Nov 29 2026, so the AI side gets resolved too). The active player answers first, then the other player: exhaust up to 2 of your Companions one at a time, or keep the rest. Every Companion you keep in play counts, so with 3 Companions you can't keep the other player from gaining at least 2. The Knife's Reward (both players may play a Hero from any zone) is still resolved by hand.
11. Attack Spells (Fireball): the doc says Combat starts when you declare an attack spell and all damage lands after Reactions, so a Fireball target is declared, the Reaction Phase runs, and the damage lands with combat. Open bits: can the caster be Counterattacked (default: no, Counterattack only targets melee attackers), and do Hide or Zed's evade reduce it (default: no, they aren't automated for Spells).

Engine behaviour worth knowing: a prompt with only one option (a lone "No", or a single target) is answered automatically and logged as "Only one choice". Setup Hero picks always ask. Same-name options get the owner and Health added to their buttons.

## Moves

- Every legal move has a key (`Greed.moveKey` in engine.js: type, mode, card, target, id, plus `asTrap` for Worm). A tapped move, a saved replay, the AI's pick and the hint star are all matched to the legal list by that key, so two moves must never share one. `tests/sim.js` checks it in every game. (Nov 30 2026: "Play Hero" and "Set face down as a Trap" on Worm shared a key, so Play Hero set it as a Trap.)
- Disarmed (doc 2.1+): the Hero's Gear gives no Attack, Ranged or Reactions, but its Gear Armor still counts ("Disarmed does not affect Armor"). Fixed Nov 30 2026; before that Disarmed also removed Gear Armor.

## Testing

- `node tests/sim.js 300`: 300 random-bot games plus 50 with every switch flipped. Checks no crashes, every game ends, loot never negative, all 40 cards accounted for. Current result: 0 crashes. Note that random bots spend loot badly, so their game length (median 11 turns) says nothing about balance.
- `node tests/balance.js 400 base`: balance sims with the test bot (`src/smartbot.js`), which plays to win and skips manual-only cards. Other scenarios: `armorOn`, `aggroVsPve`, `r31quick`, `heroCost3`, `rewardsX2`, `shortDungeon` and more (see the `sets` list in the file). `node tests/balance.js 200 arch` runs the archetype decks against each other. Prints game length, win reasons, first-player edge and a loot-flow breakdown.
- `node tests/sims-cards.js 400 [other checkout]`: per-card and per-class sims with the test bot. For every playable card: how often a player who drew it used it (played, equipped, cast, sprung or its Reaction used), the win rate of players who used it, and Traps sprung and Reactions used per game. Point it at another checkout for "before" numbers.
- `node tests/coverage.js`: the test bot uses every automated card (each card stacked 3 times in a random deck with Heroes of its class and a few helper cards), plus a fair-play check on its Trap and Reaction picks. A card the engine can't run yet goes in its `NOT_AUTOMATED` list with the reason. In CI.
- Test bot Reactions (Dec 2026): in the Reaction Phase the bot tries each Trap and card Reaction it could use, finishes the phase with its plain rules, and scores the board the moment combat damage lands (`engine.afterCombat`, before the End Phase draws, flips or rolls anything hidden). The AI's look-ahead rollouts use the plain rules (`lookReact: false`) for speed.
- `node tests/balance.js 1000 setup`: Proposed 2.4 setup (1 picked Hero) against the 2.3 setup (4 starters), mirror and aggro vs PvE.
- `node tests/ui-zoom.js`: headless checks for the starting Hero picker and card zoom (hover on desktop, hold on phone), with screenshots.
- `node tests/cards.js`: rules checks for the placeholder cards, Guard, Hide, Gutsmack, Werebat, class Spells, Rusty Bear Trap, the 2.7 flags, Ashe and Bonnie's actions, Fireball (Mitch's text), every Neutral Hero, and the End Phase preview (the preview must match the real End Phase in 400 bot turns).
- `node tests/ui-undo.js`: hot-seat check that Undo can't cross a hand-off or a move that showed a new card, room or roll (and still works for a Stay), vs AI that it can't step back past the AI's turn, plus the end-turn confirm.
- GitHub Actions (`.github/workflows/tests.yml`) runs sim.js, ai.js, online.js, replays.js, cards.js and tutorial.js on every push and pull request, then builds the single file and keeps it as the run's **greed-single-file** download. `.github/workflows/build.yml` builds it again after every merge to main and puts it on the Latest build release (greed.html, greed-itch.zip, greed-artifact.html). Since Nov 30 2026 dist/ is not committed: it was a 455 KB generated file that changed in more than half the commits and made every pair of open PRs conflict.
- `node tests/ai.js 40`: Play vs AI checks. Fair play first (Hard must pick the same move when the hidden cards are swapped around), then the in-game AI against Normal and Hard, and Normal against Random, with seats swapped every game. Prints win rate, game length and ms per move. Exits non-zero on a stuck game or a fair-play miss. `node tests/ai.js 200 hard normal` runs one pairing.
- `node tests/balance.js 1000 mulligan`: mulligan on and off with random test decks, a Hero-light 4-Hero deck (`lean4`) and the warrior deck. Prints opening hands with no Hero, mulligans per game, how often the player who mulliganed more wins, and players with a 0-Hero turn.
- `node tests/sims-2-7.js 1000`: the 2.7 rules, each change alone against 2.6 and all together, plus a 3-Banshee deck with and without 1 copy of each Hero. Prints rounds, drain wins, first-player edge, turns with 2 copies of a Hero, Heroes stashed, exhaust loot, Fireball hits, and how often each Hero's player won.
- `node tests/ui-mitch.js`: Mitch's Nov 30 2026 reports in a browser, desktop and phone: Fili's discount on the cost coin, Ashe's Quick Action when you tap her, the new Fireball, the "can't play it now" note, and Krag the Crabman's big card, with screenshots.
- `node tests/ui-setup.js`: headless check of the first-rooms reveal, the mulligan screen, the halos and the hint star and toggle, desktop and phone, with screenshots.
- `node tests/balance.js 400 round2`: card costs +0/+1/+2 and the last stand at different costs and limits, with random, Warrior and Hero-light decks.
- `node tests/ui-round2.js`: biome shroud, keyword tooltips, turn recap banner, combat effects and sound events, Flee confirm and the Sound button, desktop and phone, with screenshots.
- `node tests/ui-ai.js`: headless Play vs AI check at desktop and phone size (mode picker, no hand-off screen, the AI's hand stays hidden, Hot-seat still starts), with screenshots.
- `node tests/online.js 60` and `node tests/ui-online.js`: online play (see Online play below).
- `node tests/replays.js`: real games kept as regression tests (`tests/replays/`). Jacob's vs AI game from Nov 29 2026 plays back to turn 10, then checks the Ritual Knife prompt (keep or exhaust, both players, the 2-exhaust cap) and that the AI Flees Den of Scattered Bones on turn 7 instead of losing its last Hero. His second game plays back to the win, including the AI's 4 Cave Troll picks.
- `node tests/ui-hand.js`: the hand carousel keeps its place (hotfix Dec 1 2026), on a short phone screen (390x664) and desktop: a redraw, a move and a draw leave the hand on the card you were looking at, and Lesson 1 plays through by tapping only what glows (step 11's Rix is on screen without scrolling yourself).
- `node tests/ui-visuals.js`: Sarah's look notes (Dec 2026), on a 390x664 phone and desktop, by playing Lesson 1: the suggested target keeps its red ring and only gets the green star (step 14); attack arrows sit inside the table under the turn bar, lesson box, tray and hand (step 16); broken Armor is a dark split shield (step 21); every phase has its own colour (Start green, Draw blue, Dungeon Update purple, Pre-Combat orange, Combat red, Reaction teal, End gold); the Stash icon is a backpack.
- `node tests/ui-smoke.js`: opens the built page in a headless browser at desktop and phone size, clicks random moves, takes screenshots.

## Play vs AI (`src/ai.js`)

- Setup screen: pick Hot-seat or Play vs AI. There is one AI level for now (Jacob, Nov 29 2026: hold off on difficulty settings until there are more cards). The AI always sits in Player 2's seat. Vs AI there is no pass-the-device screen and the AI's hand is never shown; Undo steps back to your last move.
- Every AI move is one of `engine.legalActions(state)`, so it plays by the same rules and flags as you, open rulings included.
- **In-game AI** (`default`): Hard with 2 look-aheads instead of 4, and 65% of the time it plays the test bot's pick without looking ahead. That puts it between Normal and Hard: it wins about 79% against Normal and 18% against Hard (180 games each, seats swapped). Raise `trust` to make it easier, lower it to make it harder.
- The levels below are kept in the code for sims and tests, and for a difficulty setting later.
- **Easy**: the test bot playing a PvE game (rarely attacks your Heroes, keeps a bigger loot reserve), with a loose move about 1 in 4 times. It never Flees or exhausts cards on a loose move.
- **Normal**: the test bot (`src/smartbot.js`) as is.
- Every level (through the test bot) Flees its room when that room's End Phase would kill all its Heroes left, unless the Flee would drop it to 0 loot. The look-ahead never overrides that move. Ritual Knife: it exhausts a Companion worth 2 or less (Attack plus Armor, 1 loot = 1 point) instead of giving away 2 loot, and keeps the rest.
- **Hard**: look-ahead. For each legal move it plays the rest of the round out (its turn, then yours) with the test bot on both sides, 4 times, and keeps the move with the best average position. Position = loot difference plus Heroes on the field (Health, Attack, Armor, Gear, death swing), cards in hand, Traps, Rewards still in your room and closeness to the win.
- Fair play: before each look-ahead Hard reshuffles everything it can't see: your hand and deck (and which cards your face-down Traps are), its own deck order, both Encounter decks' order and the dice. The shuffle starts from a sorted list, so its guess is the same whatever your real cards are; `tests/ai.js` checks this.
- Speed: the in-game AI takes about 10 ms a move on a laptop, Hard about 50 ms. In the browser the AI stops after 600 ms of thinking (at least 2 look-aheads per move), so slow phones stay responsive.

## Round 2 polish (Nov 29 2026)

- **Keywords** (`src/keywords.js`): the glossary uses the rules doc 2.3 wording. Conditions and rarer keywords (Slowed, Flee, Ranged, Lose N Health, Equip, Rally, Bond...) get a dotted underline with a tooltip in card text, and the inspector lists every keyword on the card with its meaning.
- **Turn recap banner**: when control comes back to you (vs AI, or after a hand-off) a banner lists what the other player did on their turn (plays, attacks, damage, deaths, flips, Flees, Traps) and the net loot. Got it, or any move, closes it. It stays hidden during your Reaction Phase, when the attack is on screen anyway.
- **Combat effects**: each render is compared with the last one. Damage, heals, Armor soaks, deaths and loot changes float over the creature or purse, hit creatures shake, attackers lunge. Reduced-motion settings get still numbers.
- **Biomes**: Encounters have a Biome column (CSV and workbook). Each half of the table takes a tint and slow particles from its current room (embers rise in Fire, Infernal and Lair, dust falls in Crypt, Castle, Dungeon and Cavern, motes drift in Tavern, Town and Graveyard, sparks twinkle in Arcane and Treasure, bubbles rise in Ooze).
- **Sounds** (`src/sfx.js`, `sfx/`): drop `sfx/<event>.mp3|ogg|wav` in and run build.py, which embeds them and writes `sfx/index.json`. Event names are in `sfx/README.txt`. A Sound button shows in the top bar once there is at least one file.
- **Flee confirm**: Flee asks first and names the loot cost.

## Move hints (`src/hints.js`) and halos

- Every button that makes a move has a soft gold halo (red for Flee). Reduced-motion settings get a still glow.
- Hints: the Hints button in the top bar (on by default, remembered on the device) stars the best move by the math. It runs the Hard AI's look-ahead (`G.makeLookahead` in `src/ai.js`, shared with the AI whatever the difficulty menu offers) on every legal move, up to 40 moves taken from every kind of move in turn (so a long list of plays can't push the attacks off the end), 400 ms. It marks the move's button, the card that makes it, and its target.
- Why (Nov 30 2026): the tray says why in one sentence. The look-ahead also keeps the parts of each ending position (your loot, their loot, your party, theirs, Heroes alive, your room, cards) and `G.hintWhy` names the biggest gains over the runner-up move (the best other move that reads differently): "Why: compared with Melee Goblin 2, by your next turn you have about 2 more loot and AI has about 2 less." A near tie says what that kind of move is for instead (`G.hintPlain`). The parts are only for words; the AI picks moves exactly as before.
- Fair: the look-ahead reshuffles what you can't see, so a hint never leaks the other player's hand. Hints only show for the player whose turn it is, never for the AI, and not when there is only one move. The same position always gives the same hint (seeded from the state).

## Online play (`src/net.js`, `src/online.js`, Nov 29 2026)

- **How players meet.** One player makes a room and gets a 5-character code (no 0/O or 1/I/L). The other picks Online and types it, or opens the invite link (`?room=CODE`). The two browsers then talk directly over WebRTC. The free PeerJS cloud server (`0.peerjs.com`) only introduces them; no account, no key, nothing to host. PeerJS 1.5.4 is vendored in `src/vendor/` (MIT), so there's no CDN to go down. It works from GitHub Pages, itch.io and play.uurath.com alike.
- **Strict networks.** PeerJS's defaults include Google's STUN server and PeerJS's free TURN relay, which covers most home, phone and work networks. A very strict network (some school or office Wi-Fi) can still block it; a paid TURN service (Twilio, Metered, Cloudflare) is the fix if that ever bites, and is one line in `peerOpts()`.
- **Who runs the game.** The host's browser runs the real engine, the same as hot-seat; the host is always Player 1. After every change it sends the guest `Greed.online.viewFor(engine, state, 1)` plus the guest's legal moves (and, on the guest's turn, its End Phase preview and move hint, worked out on the host). The guest taps a move, the host checks it against `legalActions` and applies its own copy of that move (never the guest's object). A move with an old move number is ignored and the host resends the state.
- **Hidden info.** Log lines can be private to one player (`logPrivate`: the room look at your top 3 cards); everyone else reads the line's public version, in the guest's copy and in the hot-seat Log. The guest's copy has no card behind the host's hand or face-down Traps, both Main decks are only a count (order never sent, even for cards you know), both Encounter decks are a count, the host's deck list is gone, and the seed and dice state are stripped (the seed would rebuild the test decks). The host's open choices are blank. During the starting-Hero pick the host's Party is hidden too; a forced mulligan shows that hand to both, as the rules say. The other player's open prompt is shown only if it names no face-down card (`safePrompt`), and any field that still points at a face-down card (a last hit, a log event) is blanked. The host's own browser holds everything, the same as a dealer; fine between friends, and the only way to avoid it would be a game server.
- **Lobby.** The host sees the code, Copy invite link, both seats with a connected dot, Who goes first, and Start game (on once the guest is in). The host's rules flags and card data (even custom CSVs) go to the guest. After a game, Rematch takes both back to the lobby.
- **Reconnecting.** Both sides ping every 2 s; 9 s of silence counts as a drop. The guest redials on its own with backoff and shows Reconnecting over the board. The host keeps the game; the guest's seat is held by a token stored on its device, so the same browser (or a reload, or a phone that killed the tab) takes the seat back and gets the full state. The host's game is saved after every move (`greed.netsave`), and `?host=CODE` in its address reopens the same room on reload; if the server still holds the old code it retries for up to 2 minutes. A third browser with the code is turned away while the guest is connected. Rooms are remembered for 24 hours.
- **Guest checks** (Dec 6 2026, audit N3, N4, D4). Every guest message goes through `Greed.online.checkGuestAction` on the host. Manual fixes are rebuilt from scratch: whole numbers 1 to 10 only (a loot fix of "5" used to glue on and make 205), a card the guest can see, a zone and condition from the panel's list, extra fields dropped. A fix to the guest's own cards, loot or room goes straight through and the host gets a note; a fix to the host's side opens an Allow / Say no box on the host (one at a time, checked again when allowed). Floating Eye's drawn Hero and a lone auto-answered hidden card are private log lines. The hello carries a fingerprint of the engine and card handler code (`online.fingerprint`, PROTO 3), so two different builds (an old cached copy after a merge) can't share a room. Pieces of a network message are capped (400 pieces, 4 open at once), guest game messages are capped at 40 in 4 seconds, guest names are cleaned.
- **Online differences.** No Undo (a move can reveal a card or a roll). No pass-the-device screen. Hints on the guest's side come from the host. Copy replay is host only. The connection pill in the top bar shows the other player and turns red when they drop.
- **Testing alone.** `?net=local` swaps WebRTC for BroadcastChannel, so two tabs of one browser can play each other. `?peer=host:port` points at your own PeerJS server.
- **Tests.** `node tests/online.js 60`: redaction checked over every few states of 60 bot games for both seats, then host and guest over an in-memory network (a dropped link mid-game, a stale move, a third player, leaving and coming back, Keep or Mulligan over the network). `node tests/ui-online.js`: desktop host and phone guest in separate browsers over real WebRTC with a local PeerJS server (`npm i peer`; falls back to `?net=local` without it), including both tabs reloading mid-game and the Manual fix checks (a forged text loot fix, own fix, Allow, Say no). `online.js` also searches every log line and prompt of its bot games for the name of a card the reader can't see (lines the rules make public are listed in `PUBLIC_BY_RULE`), and checks every legal move passes the host's check.

## Tutorial (`src/tutorial.js`)
"Play the tutorial" on the menu starts a guided game against the AI (about 5 minutes, 30 short steps). It leads with the goal (first to end their own turn with 75 loot) because a new player who finished the first version didn't know what they were playing for (Sarah, Nov 30 2026).
- Stacked decks: `engine.newGame({ stacked: true })` keeps each Main deck in the listed order (top first, starting Heroes at the bottom) and the Encounter deck in the listed order. Nothing is shuffled at setup, the AI goes first and the seed is fixed, so the lesson plays the same every time.
- The AI follows a script for rounds 1 and 2 (`T.aiMove`): it picks Gutsmack, keeps, plays Beastman on turn 1 without attacking, attacks your Heroes on turn 3 and never reacts. After that the normal AI takes over.
- Each step is `info` (read, Next), `do` (only the taught move is legal on screen; it gets the hint star and halo, and its target the red ring), `choice` or `end`. Most steps carry a `tip`, shown as "Why it matters" (the strategy, in terms of the race to 75).
- Choices: 3 steps offer two real options as buttons in the coach (or make the move on the board): stash or exhaust Battle Axe, buy Helmet or save the loot, hunt Gutsmack or farm the Orc Brute. The lesson goes on either way; later text reads what you picked from the game state (`T.picked`), so a reload needs nothing extra saved. "What your choices did" sums up before the wrap-up. `tests/tutorial.js` plays all 8 paths and checks each quoted number. The coach box sits between the two halves of the table (top of the page on the setup screens). Undo, Fixes and Hints are hidden; the AI waits while a page is up.
- Covers: Hero pick, the first room and New Encounter, mulligan, the table, turn phases, Draw Phase stash, the Stash and Stash Actions, Dungeon Update (stay or Flee), playing cards (1 of each type, Heroes free and draw 1), On Play and Equip (X), Traps, attacking, Main Actions, Reactions, Counterattack, springing a Trap, Armor and Armor Up, a forced flip, card costs (+1, Rules 2.5 testing), killing a Hero, Rewards, the End Phase and its preview, how to win.
- Open rulings it steers around: nobody attacks on turn 1 (R34), no Fili (R23), Worm (R35), older Heroes' Action lines (R11) or positive conditions (R07).
- Skip ends the lesson and the game carries on as a normal game vs the AI (or go to the menu). Progress saves to `greed.tutsave` (never over your real game), so "Resume tutorial" picks up at the same step after a reload.
- Lessons: the menu's "Learn to play" box lists every lesson in order (`G.LESSONS`), each with a short blurb, so any lesson can be replayed. A ticked lesson is one you reached the last page of (`greed.lessonsDone`). The last page of Lesson 1 offers "Next: Lesson 2", which opens a short page about Lesson 2 (what it's about, what you'll learn) with Start and Back to menu. The step machinery is shared (`G.makeLesson`); a step can repeat (attack with each Hero) with `repeat`.
- Lesson 2, "Drain them dry" (`src/lesson-drain.js`): turn 17 of Jacob's game vs the AI (Nov 29 2026, seed 96098), where he followed the hints and won by draining. It starts from a saved position (`G.scenarios.drain`; the engine's `newGame({ scenario })` copies it and puts in your names). You kill the AI's last Hero, watch it pay for its Last stand, then choose: all in (4 Counterattacks, 8 loot, drop to 2) or keep your loot and kill it on your turn. Both win by drain, all in 2 turns sooner. Then you hit its Stash. `tests/lessons.js` plays both choices against every AI level and checks the quoted numbers.
- `node tests/tutorial.js` plays it through headless and checks the facts the text quotes (who attacks whom, Armor numbers, costs). If card or Encounter data changes break the lesson, this test fails in CI. `node tests/ui-tutorial.js` taps through it in a browser on desktop and phone.

## The race bar and How to win (Nov 30 2026)
- Every game shows a "Race to 75" bar in the center bar: both players' loot against the win (you at the bottom, gold). Tap it for How to win: the goal, the 0-loot loss, every way loot is earned, lost and spent, with this game's numbers from the rules flags. `node tests/ui-goal.js` checks both, and that a hint says why.

## Next milestones

1. Jacob playtests hot-seat, logs bugs with Copy replay.
2. Automate the manual list card by card as rulings land (R11 first).
3. Deck builder (pick 4 starters, 36 cards, Encounter deck) instead of random test decks.
4. Play vs AI is in (see above). Next for the AI: let it build its own deck once the deck builder exists.
5. Online play is in (see above). Next: itch.io, then play.uurath.com. Later maybe a spectator seat and a take-back request.

## Card collection (`src/collection.js`, `src/collection.css`, Nov 30 2026)

- **What it is.** A full-screen view over the menu (Card collection button) that lists every card and Encounter from the loaded CSVs, so it always matches the workbook (including CSVs picked on the setup screen). Card faces come from `ui.js` (`Greed.cardUI`), so a card looks the same as in a game. It never touches the game state.
- **Filters** follow the usual faceted-search rules: OR inside a group (Hero or Spell), AND across groups, live counts on every chip (counted with the other groups applied), chips with 0 results greyed out. Groups: Type, Item kind, Class, Tribe, Race, Cost (0 to 4, 5+, None), Abilities (Passive, Reaction...), Keywords (Rally, Equip, Flee...), Status, and minimum Health, Attack and Armor. Encounters: Chapter, Slot, Biome, Status. The values are read from the data, so a new class or biome in the sheet shows up on its own.
- **Search** matches every word anywhere in the name, type line or card text (Encounters: monster names too). Sort by name, cost, type, stats or status (Encounters: chapter, name, total monster Health, total Reward loot); blanks sort last.
- **Blank cards** (names only, 64 at the moment) are hidden until "Show blank cards" is ticked, so the grid shows real cards first.
- **Links.** The view lives in the address hash: `#collection?type=Hero~Spell&cls=Warrior&hp=10&sort=cost&dir=desc&card=gutsmack`. Opening such a link goes straight there; the phone's Back button closes the collection. Grid or list layout is remembered on the device.
- **Big view.** Tap a card: big card, printed and in-build cost (with the cost +1 test), stats, keyword glossary, status, source, workbook notes and ID; Encounters list their monsters with totals. Previous and Next buttons, arrow keys, or a swipe on a phone. Escape closes the big view, then the filter sheet, then the collection.
- **Layout.** Wide screens: filters in a sticky sidebar. Under 900px: a Filters button with a count badge opens a bottom sheet with a "Show N cards" button. Two cards per row on a phone.
- Tests: `node tests/collection.js` (search, filters, counts, sorting, links; in CI) and `node tests/ui-collection.js` (desktop and phone in a headless browser).

## Room chat (`src/chat.js`, `src/chat.css`, Nov 30 2026)

- **Protocol** (`src/online.js`, PROTO 2, now 3): the guest sends `{t:'chat', text}`; the host cleans it (no control characters, 200 characters max), stamps it `{id, from, name, text, at}`, keeps the last 80 and sends it to the guest, so both screens show the same list in the same order. The host's own messages go the same way. A guest that joins or comes back gets the whole list (`chatlog`). More than 6 messages in 8 seconds from the guest are dropped with a "slow down" note. The host saves the list with the room (`greed.net.chat`), so reopening the room after a reload keeps it; leaving the room clears it.
- **Screen**: a Chat button next to the opponent's name in every online top bar and in the lobby, with an unread badge. The panel sits outside `#app`, so the board redrawing never wipes a half-typed message. Right-hand panel on wide screens, bottom sheet on phones. Quick messages (Good luck!, Nice play!, Thinking..., Oops, Well played, Good game). A pop-up shows new messages while the panel is closed; Quiet turns pop-ups off (remembered on the device). Text is always drawn escaped. Optional sound event `chat`.
- Not in hot-seat or vs AI. Tests: chat section of `node tests/online.js` (in CI) and `node tests/ui-chat.js` (two browsers).

## Board polish (`src/board.js`, Nov 30 2026)

From Jacob's backlog (items 1 to 7, 10 and 12). Display only: nothing here changes the game state. `ui.js` hands its helpers to `Greed.board.init` and calls into it while drawing.

- **Stash box**: each plate ends with a box of small face-up Stash cards (art and cost; up to 6 on desktop, 3 on phone, then +N), so you see what's stashed at a glance. Hover a mini (desktop) or hold it (phone) to magnify it. Tap the box to open the Stash: the cards at a readable size, each with its moves right under it (Play from Stash and so on), and hover zoom. When the Stash can be attacked, the box takes the red ring and tapping it aims the attack, as before.
- **Loot chest**: a treasure chest (original SVG) with the loot number on its front and a bar to `winLoot`. It fills in 5 steps (empty, a gold floor, a heap, spilling over, overflowing with sparkles), bumps and throws coins when loot comes in, and shakes when loot goes out. The bar pulses inside 10 of the win.
- **Stat totals and breakdowns**: badges always show totals. A green ▲ or red ▼ marks a stat above or below the printed card, and the badge's tooltip spells it out ("Attack 5: Printed 3, One-Handed Sword +2"). Hovering a creature (or holding it on a phone) shows the card with a stat sheet beside it: each line that makes up Attack, Armor and Health, Armor broken this round, damage taken, bonuses that only count when it attacks or reacts, every attached card with its effect, and its Conditions. Selecting a creature puts a short stat line in the tray; the inspector shows the full sheet. The numbers come from `engine.statParts`, which mirrors `stats()` line by line; `effects.js modifyStats` names each change it makes. `node tests/board.js` checks the lines add up to the real stats after every move of 120 bot games, and that no change is unnamed.
- **Hero frames**: Heroes get a gold winged frame and crest, a Hero with a Subclass gets a violet gem in the crest, and a Hero in a Heroic Class gets a burning frame. Companions keep the plain frame. Hero card faces get a thin gold inner line. Original CSS and SVG.
- **Card draw**: a card you draw rises from your deck, shows itself big in the middle of the screen for about half a second, then drops into its place in the hand (which scrolls to it). Draws of 4+ cards at once skip the pause. Sound event `draw`.
- **Traps**: springing one darkens the screen with a red flash, the jaws snap and the Trap's name shows for about 1.5 seconds, and the board shakes. Setting one face down puffs a shadow over the Trap row.
- **Recap cards**: after combat or the End Phase, anything that left play pops up as a card (Died, Exhausted, Stashed, Back to hand, monsters Slain, a Last stand save) with the loot each player gained or lost. A tap closes it, and it steps aside on its own after 8 seconds. The Log keeps the full detail. Off in the tutorial (the coach explains those moments).
- **Cobblestone floor**: the page background is a tiled SVG of generated cobblestones under a dark wash, lit warm in the middle.
- Everything that moves respects `prefers-reduced-motion`.
- `node tests/ui-board.js`: desktop and phone checks for all of the above, with screenshots.
