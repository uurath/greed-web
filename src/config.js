// Greed rules config. Numbers from the rules doc (2.3), the 2.2 rulings as
// switches, and sim-test knobs. Defaults always match the doc. Flip one from the
// Rules flags screen to test the other answer.
(function (G) {
  G.RULES_VERSION = '2.3';

  // [key, default, label, group, note]
  const FLAGS = [
    // Settled numbers (doc 2.3)
    ['startingLoot', 20, 'Starting loot', 'Rules 2.3', 'Setting up'],
    ['winLoot', 50, 'Win at end of turn with this much loot', 'Rules 2.3', 'How to win'],
    ['startingHeroes', 1, 'Starting Heroes picked from your deck at setup (4 = the 2.3 setup)', 'Proposed 2.4', 'Jacob and Mitch, Nov 28 2026: start with 1 Hero, build up to 4 by playing them from hand. The doc still says 4 basic creatures'],
    ['mulligan', true, 'Mulligan: an opening hand with no Hero is revealed, shuffled back and redrawn until it has one (Pokemon style)', 'Proposed 2.4', 'Jacob, Nov 29 2026. Off = the 2.3 rules (no mulligan)'],
    ['mulliganBonus', 1, 'Mulligan: the opponent draws this many extra cards per mulligan (both mulligan: only the difference counts)', 'Proposed 2.4', 'Pokemon: 1 per mulligan. 0 = no extra cards'],
    ['mulliganByChoice', false, 'Mulligan: also allow 1 mulligan by choice when your hand has a Hero', 'Proposed 2.4', 'Not in Pokemon (forced only). For testing'],
    ['startHand', 7, 'Opening hand size', 'Rules 2.3', 'Setting up'],
    ['maxHeroes', 4, 'Max Heroes in Party Zone', 'Rules 2.3', 'Decks and zones'],
    ['heroDeathLoss', 2, 'Loot lost when your Hero dies', 'Rules 2.3', 'End Phase'],
    ['heroKillGain', 2, 'Loot gained for killing an enemy Hero', 'Rules 2.3', 'End Phase'],
    ['companionDeathLoss', 1, 'Loot lost when your Companion dies', 'Rules 2.3', 'End Phase'],
    ['fleeLoss', 3, 'Loot lost when you Flee', 'Rules 2.3', 'Keywords: Flee'],
    ['stashHitLoss', 3, 'Loot lost per hit on an undefended Stash', 'Rules 2.3', 'Combat Phase'],
    ['counterattackCost', 2, 'Counterattack cost (loot)', 'Rules 2.3', 'Card types: Hero'],
    ['encounterIgnoresArmor', true, 'Encounter damage ignores Armor (testing)', 'Rules 2.3', 'Stats: Armor, marked Testing only'],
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
  G.CONFIG_FLAGS = FLAGS.map(([key, def, label, group, note]) => ({ key, def, label, group, note }));
  G.defaultConfig = function () {
    const c = { rulesVersion: G.RULES_VERSION };
    FLAGS.forEach(f => { c[f[0]] = f[1]; });
    return c;
  };
})(globalThis.Greed = globalThis.Greed || {});
