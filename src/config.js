// Greed rules config. Numbers from the rules doc (2.1) plus one flag per open
// ruling. Open rulings are NOT decided here: each default is "how the doc
// currently reads" and can be flipped from the Rules flags screen to test.
(function (G) {
  G.RULES_VERSION = '2.1';

  // [key, default, label, group, note]
  const FLAGS = [
    // Settled numbers (doc 2.1)
    ['startingLoot', 20, 'Starting loot', 'Rules 2.1', 'Setting up'],
    ['winLoot', 50, 'Win at end of turn with this much loot', 'Rules 2.1', 'How to win'],
    ['startHand', 7, 'Opening hand size', 'Rules 2.1', 'Setting up'],
    ['maxHeroes', 4, 'Max Heroes in Party Zone', 'Rules 2.1', 'Decks and zones'],
    ['heroDeathLoss', 3, 'Loot lost when your Hero dies', 'Rules 2.1', 'End Phase'],
    ['heroKillGain', 3, 'Loot gained for killing an enemy Hero', 'Rules 2.1', 'End Phase'],
    ['companionDeathLoss', 1, 'Loot lost when your Companion dies', 'Rules 2.1', 'End Phase'],
    ['fleeLoss', 3, 'Loot lost when you Flee', 'Rules 2.1', 'Keywords: Flee'],
    ['stashHitLoss', 3, 'Loot lost per hit on an undefended Stash', 'Rules 2.1', 'Combat Phase'],
    ['counterattackCost', 2, 'Counterattack cost (loot)', 'Rules 2.1', 'Card types: Hero'],
    ['encounterIgnoresArmor', true, 'Encounter damage ignores Armor (testing)', 'Rules 2.1', 'Stats: Armor, marked Testing only'],
    ['blankHeroCost', 0, 'Cost used for Heroes (their cost is blank)', 'Rules 2.1', 'Hero costs are on hold until the other classes are built'],
    // Open rulings
    ['R29_trapsAtOnce', 0, 'R29 Traps: max face-down at once (0 = no cap)', 'Open rulings', 'Doc says place up to 1 per turn, no cap stated'],
    ['R29_springsPerReaction', 0, 'R29 Traps: max springs per Reaction Phase (0 = any)', 'Open rulings', 'Doc says spring any number'],
    ['R29_springUsesReaction', false, 'R29 Traps: springing uses a creature\'s Reaction', 'Open rulings', 'Doc lists Traps separately from creature Reactions'],
    ['R30_magicIgnoresArmor', true, 'R30 Poisoned: magic damage ignores Armor', 'Open rulings', 'Read from Banshee: "Its Armor also works against magic attacks"'],
    ['R30_poisonOnFree', true, 'R30 Poisoned: Free Actions count as actions', 'Open rulings', 'Doc: "any kind of action"'],
    ['R30_poisonOnReaction', true, 'R30 Poisoned: Reactions count as actions', 'Open rulings', 'Doc: "any kind of action"'],
    ['R31_meleeIsMain', true, 'R31 Melee Attack is a Main Action (off = Quick)', 'Open rulings', 'Doc just says Action'],
    ['R31_companionsAttack', true, 'R31 Companions can attack', 'Open rulings', 'Doc: "attack with any eligible creatures"'],
    ['R31_startersActTurn1', true, 'R31 Starting Heroes can act on turn 1', 'Open rulings', 'Doc: first player\'s creatures can only attack monsters on turn 1'],
    ['R32_revertCarriesDamage', false, 'R32 Heroic Class revert: damage carries over (set to 1 if lethal)', 'Open rulings', 'Doc: Hero goes back to the damage it had'],
    ['R28_soldierHealth', 1, 'R28 Slave Pens Human Soldier Health', 'Open rulings', 'Soldiers are 1 Attack, 1 Armor, Health not set'],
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
