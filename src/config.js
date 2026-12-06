// Greed rules config. Numbers from the rules doc (2.8: the big item patch and Mitch's R38 answers), the 2.2 rulings as
// switches, and sim-test knobs. Defaults always match the doc. Flip one from the
// Rules flags screen to test the other answer.
(function (G) {
  G.RULES_VERSION = '2.9';

  // [key, default, label, group, note]
  const FLAGS = [
    // Settled numbers (doc 2.3)
    ['startingLoot', 20, 'Starting loot', 'Rules 2.3', 'Setting up'],
    ['winLoot', 75, 'Win at end of turn with this much loot', 'Rules 2.5', 'Jacob and Mitch, Nov 28 2026, in the doc since 2.5 (was 50)'],
    ['startingHeroes', 1, 'Starting Heroes picked from your deck at setup (4 = the 2.3 setup)', 'Rules 2.5', 'Jacob and Mitch, Nov 28 2026, in the doc since 2.5: start with 1 Hero, build up to 4 by playing them from hand (was 4 basic creatures)'],
    ['mulligan', true, 'Mulligan: an opening hand with no Hero is revealed, shuffled back and redrawn until it has one (Pokemon style)', 'Rules 2.5', 'Jacob, Nov 29 2026, in the doc since 2.5. Off = no mulligan (2.4 and earlier)'],
    ['mulliganBonus', 1, 'Mulligan: the opponent starts with this many extra cards per mulligan you take', 'Rules 2.5', 'Jacob, Nov 29 2026, in the doc since 2.5: 1 per mulligan. 0 = no extra cards'],
    ['mulliganCancel', false, 'Mulligan: if both players mulligan, only the difference counts (Pokemon)', 'Rules 2.5', 'Jacob, Nov 29 2026, in the doc since 2.5: off, every mulligan gives the opponent a card'],
    ['roomsBeforeDraw', true, 'Flip your Chapter 1 Encounter and resolve it before you draw your opening hand', 'Rules 2.5', 'Jacob, Nov 29 2026, in the doc since 2.5. Off = the old order (draw 7, then flip)'],
    ['lastHeroRevive', true, 'When deaths would leave you with no Heroes, you may pay loot to keep one', 'Rules 2.5', 'Jacob, Nov 29 2026, in the doc since 2.5 (Last stand)'],
    ['reviveCost', 3, 'Cost (loot) to keep your last Hero', 'Rules 2.5', 'In the doc since 2.5. Picked from sims, see greed-2.4-round2-old-vs-new.md'],
    ['reviveLimit', 1, 'Times per game each player may save their last Hero (0 = no limit)', 'Rules 2.5', 'In the doc since 2.5 (once per game). With no limit a Hero-light deck pays to save the same Hero every turn'],
    ['reviveHealthPct', 50, 'A saved Hero keeps this % of its max Health (rounded up)', 'Rules 2.5', 'In the doc since 2.5 (half Health)'],
    ['costPlus', 1, 'Testing only: every non-Hero card costs this much more to play (exhausting pays half the printed cost, or half the play cost with exhaustPlayCost)', 'Rules 2.5', 'From Mitch, Nov 29 2026: cards cost more, so each turn is a real choice. Jacob: +1 on every card except Heroes. In the doc since 2.5, marked Testing only. 0 = printed costs'],
    ['skipEmptyReaction', true, 'Skip the Reaction Phase (and its hand-off) when the defender has no Reaction they could use', 'Rules 2.5', 'Jacob, Nov 29 2026, in the doc since 2.5. Shows the attacker that the defender had nothing to react with'],
    ['guildPerHeroes', 2, 'Guild: in your Start Phase, gain 1 extra loot for every this many Guild Heroes in your Party Zone (0 = the 2.3 rule: 1 loot per different Guild race at the end of your turn)', 'Rules 2.4', 'From Mitch, Nov 29 2026 (hotfix), in the doc since 2.4. Counts Guild Heroes only, not Guild Companions, and two of the same race both count'],
    ['roomNewAfterDraw', true, 'With rooms flipped before the draw, your Chapter 1 New Encounter resolves on your 1st turn, right after your Draw Phase', 'Rules 2.4', 'From Mitch, Nov 29 2026, in the doc since 2.4: the look at the top 3 should happen after you have seen your hand. Off = it resolves at setup, before your opening hand'],
    ['mulliganByChoice', true, 'Mulligan: also allow 1 mulligan by choice when your hand has a Hero (the opponent still draws the extra card)', 'Rules 2.5', 'Jacob, Nov 29 2026, in the doc since 2.5. Not in Pokemon (forced only)'],
    // Rules 2.7 (Jacob and Mitch agreed in Discord, Nov 30 2026; in the doc since 2.7)
    ['uniqueHeroes', true, 'Only 1 copy of each Hero in your Party Zone at a time', 'Rules 2.7', 'Mitch and Jacob, Nov 30 2026: 3 Banshees made every attack fizzle. A copy that would come into play from an effect does not, like a 5th Hero'],
    ['heroesNoStash', true, 'Heroes can\'t be stashed', 'Rules 2.7', 'Mitch and Jacob, Nov 30 2026. Off = any card can be stashed'],
    ['exhaustPlayCost', true, 'Draw Phase exhaust pays half the card\'s cost to play (printed + the cost test, before discounts) instead of half its printed cost', 'Rules 2.7', 'Mitch and Jacob, Nov 30 2026: a card that shows 4 should give 2. Off = half the printed cost (the 2.6 doc)'],
    ['neutralHeroes', true, 'Random test decks include Mitch\'s 11 Neutral Heroes', 'Rules 2.7', 'From the Neutral Cards doc, Nov 30 2026. Off = the 15 class Heroes only (old saves and replays deal the same decks)'],
    // Rules 2.8: Mitch's big item patch and his R38 answers (Dec 5 2026). Jacob: release it as 2.8, not 3.0 (Dec 5 2026).
    ['encounterDamage30', true, 'Encounter damage: Mitch\'s Dec 1 numbers from the doc (Inns 5, Orc Brute 3, Zombies 3, Orcs 4, Ogre 8, Worgs 4, Cube 4)', 'Rules 2.8', 'From Mitch, Dec 1 2026 (edited in the doc, not logged yet). Off = the 2.7 numbers (3, 2, 2, 3, 6, 3, 2)'],
    ['stashEquipFree', false, 'Equip from your Stash is a Free Action, whatever the card\'s own action', 'Rules 2.8', 'Off (from Mitch, Dec 5 2026, R38): a stashed card keeps its own action; the Stash lowers the cost, and Stash plays don\'t count toward per-turn limits. On = the Dec 5 build test'],
    ['oneTrinket', true, 'Each Hero can equip only 1 Trinket', 'Rules 2.8', 'From Mitch, Dec 5 2026 (R38): limit 1 Trinket per Hero, like Weapon, Armor and Shield. Off = no Trinket limit'],
    // Rules 2.9: Mitch's answers on Wolf Pelt Backpack and Pocket Pistol (Dec 5 2026, relayed by Jacob)
    ['wolfPeltChoose', true, 'When Wolf Pelt Backpack leaves a Hero with 2 Weapons, its owner chooses which Weapon goes to their Stash', 'Rules 2.9', 'From Mitch, Dec 5 2026: "choose one to add to stash". Off = the 2.8 build: the Weapon equipped last goes to the Stash'],
    ['pistolPlainAttack', true, 'Pocket Pistol: the Hero uses its Quick and Main Actions as normal, and may attack with just its Main Action with no Pistol bonus; firing the Pistol takes both', 'Rules 2.9', 'From Mitch, Dec 5 2026. Off = 2.8: every attack takes the Main and Quick Action, and the Hero can\'t use them for anything else'],
    ['startHand', 7, 'Opening hand size', 'Rules 2.3', 'Setting up'],
    ['maxHeroes', 4, 'Max Heroes in Party Zone', 'Rules 2.3', 'Decks and zones'],
    ['heroDeathLoss', 2, 'Loot lost when your Hero dies', 'Rules 2.3', 'End Phase'],
    ['heroKillGain', 2, 'Loot gained for killing an enemy Hero', 'Rules 2.3', 'End Phase'],
    ['companionDeathLoss', 1, 'Loot lost when your Companion dies', 'Rules 2.3', 'End Phase'],
    ['fleeLoss', 3, 'Loot lost when you Flee', 'Rules 2.3', 'Keywords: Flee'],
    ['stashHitLoss', 3, 'Loot lost per hit on an undefended Stash', 'Rules 2.3', 'Combat Phase'],
    ['counterattackCost', 2, 'Counterattack cost (loot)', 'Rules 2.3', 'Card types: Hero'],
    ['encounterIgnoresArmor', false, 'Encounter damage ignores Armor (testing)', 'Rules 2.8', 'Off from the big item patch: Mitch, Nov 30 2026, "monsters dont ignore armor" (Jacob agreed in Discord). On = the 2.7 doc (Stats: Armor, Testing only)'],
    ['blankHeroCost', 0, 'Cost used for Heroes (their cost is blank)', 'Rules 2.3', 'Hero costs are on hold until the other classes are built'],
    // Settled in 2.2 (Mitch, Nov 28 2026). Kept as switches so old replays and A/B tests still work.
    ['R28_soldierHealth', 1, 'Slave Pens Human Soldier Health (R28)', 'Rulings (2.2 and 2.3)', 'Settled 2.2: Soldiers are 1/1/1'],
    ['R29_trapsAtOnce', 0, 'Traps: max face-down at once, 0 = no cap (R29)', 'Rulings (2.2 and 2.3)', 'Settled 2.2: place 1 per turn, no cap face down'],
    ['R29_springsPerReaction', 0, 'Traps: max springs per Reaction Phase, 0 = any (R29)', 'Rulings (2.2 and 2.3)', 'Settled 2.2: spring any number'],
    ['R29_springUsesReaction', false, 'Traps: springing uses a creature\'s Reaction', 'Rulings (2.2 and 2.3)', 'Settled 2.3: no, springing is its own Reaction, not tied to a creature'],
    ['R30_magicIgnoresArmor', true, 'Magic damage goes through Armor that does not stop magic (R30)', 'Rulings (2.2 and 2.3)', 'Settled 2.2. Banshee\'s Armor stops magic'],
    ['R30_poisonOnFree', true, 'Poisoned: Free Actions count as actions (R30)', 'Rulings (2.2 and 2.3)', 'Settled 2.2: Free, Quick, Main and Reactions are all actions'],
    ['R30_poisonOnReaction', true, 'Poisoned: Reactions count as actions (R30)', 'Rulings (2.2 and 2.3)', 'Settled 2.2'],
    ['R31_meleeIsMain', true, 'Melee is a Main Action, off = Quick (R31)', 'Rulings (2.2 and 2.3)', 'Settled 2.2: "Main Action, Melee"'],
    ['R31_companionsAttack', true, 'Companions can attack (R31)', 'Rulings (2.2 and 2.3)', 'Settled 2.2: 1 Main Action each, using their Attack'],
    ['R31_entryBlocksMainOnly', true, 'New Heroes only lose their Main Action on entry, off = all actions (R31)', 'Rulings (2.2 and 2.3)', 'Settled 2.2. Heroic Class and Subclass are not new Heroes'],
    ['R31_startersActTurn1', true, 'Starting Heroes can act on turn 1 (R34, open; the switch keeps its old R31 name for replays)', 'Rulings (2.2 and 2.3)', 'They come into play during setup, not on turn 1'],
    ['R32_revertCarriesDamage', true, 'Heroic Class revert: damage carries over, set to 1 Health if lethal (R32)', 'Rulings (2.2 and 2.3)', 'Settled 2.2: 15 Health with 14 damage reverts to 10 Health with 9 damage'],
    // Sim tests Mitch asked for (Nov 28 2026). Not rules: defaults match the doc.
    ['monsterLootPer5Health', 0, 'Sim test: monster Reward = this much loot per 5 Health (0 = use the card)', 'Sim tests (not rules)', '2.3 made 2 per 5 Health the card Rewards, so leave at 0. Bonus loot text is unchanged'],
    ['suspendedCards', '', 'Suspended cards: IDs kept out of random test decks, comma separated', 'Sim tests (not rules)', 'For outliers like beastman while cards are still being made'],
    // Gaps: the doc is silent, the engine needs an answer. Candidates for new rulings.
    ['gap_counterOnlyAttackers', true, 'Gap: Counterattack can only target creatures that attacked this turn', 'Doc is silent', ''],
    ['gap_reactionWithoutAttacks', false, 'Gap: Reaction Phase happens even with no attacks', 'Doc is silent', 'Off skips the hand-off when nobody attacked'],
    ['gap_usedItemsExhaust', true, 'Gap: non-Gear Items are Exhausted after use (off = Stash)', 'Doc is silent', ''],
  ];
  // A save from before a switch existed replays with the rule it was played under.
  G.LEGACY_DEFAULTS = { startingHeroes: 4, mulligan: false, mulliganByChoice: false, roomsBeforeDraw: false, lastHeroRevive: false, costPlus: 0, skipEmptyReaction: false, mulliganCancel: true, guildPerHeroes: 0, roomNewAfterDraw: false, uniqueHeroes: false, heroesNoStash: false, exhaustPlayCost: false, neutralHeroes: false, encounterDamage30: false, stashEquipFree: false, oneTrinket: false, wolfPeltChoose: false, pistolPlainAttack: false };
  G.CONFIG_FLAGS = FLAGS.map(([key, def, label, group, note]) => ({ key, def, label, group, note }));
  G.defaultConfig = function () {
    const c = { rulesVersion: G.RULES_VERSION };
    FLAGS.forEach(f => { c[f[0]] = f[1]; });
    return c;
  };
})(globalThis.Greed = globalThis.Greed || {});
