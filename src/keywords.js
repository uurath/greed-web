// Keyword glossary for tooltips. Wording follows the rules doc (Greed v2.3: Stats, Card types,
// Actions, Keywords, Conditions). Change it here when the doc changes. Not card data.
(function (G) {
  G.KEYWORDS = {
    // conditions
    'Slowed': 'Cannot use Quick Actions.',
    'Disarmed': 'Attached Items have no effect. Disarmed does not affect Armor.',
    'Feared': 'Cannot use Reactions.',
    'Charmed': 'This Hero cannot attack monsters.',
    'Poisoned': 'Takes 1 magic damage every time it takes any kind of action (Free, Quick, Main or Reaction). Lasts as long as the card that gave it says.',
    // keywords
    'Flee': 'Remove your current room and its monsters, with no Rewards paid. Flip your next Encounter card and lose 3 loot. You cannot Flee a Boss or Mini-Boss.',
    'Ranged': 'Cannot be the target of a melee Counterattack, and grants a ranged Counterattack.',
    'Raid': 'Take loot from your opponent: they lose it and you gain it. Raid X takes X. Raid only works against Heroes. (2.8: was Steal.)',
    'Piercing': 'Piercing damage ignores Armor and goes straight to Health.',
    'Lose Health': 'Goes straight to Health. Armor doesn\'t stop it.',
    'Stash Action': 'Can be played from your Stash. It keeps its own action; the Stash usually lowers the cost, and Stash plays don\'t count toward your per-turn limits.',
    'Equip': 'Pay the cost of a Gear card in your Stash, minus X, and attach it to the target. It still uses the card\'s own action (Play As). Equip with no number pays full cost. Stash plays don\'t count toward your per-turn limits.',
    'Rally': 'Pay the cost minus X to play a Companion from your Stash as a Free Action.',
    'Guard': 'Reaction (wording test): when one of your other creatures is targeted by a non-spell attack, this creature takes the hit instead. Guard X: it also takes X less damage that turn.',
    'Bond': 'Pay the cost of a Familiar in your Stash, minus X, and attach it to the target as a Free Action.',
    'Counterattack': 'Every Hero has it. Reaction, 2 loot: a melee attack that deals damage equal to its Attack.',
    'Melee': 'Main Action, Melee: every Hero and Companion can make a melee attack that deals damage equal to its Attack.',
    'New Encounter': 'Triggers when the Encounter card is flipped.',
    'End Phase': 'Resolves at the end of the turn.',
    'Reward': 'What you gain for killing a monster, usually loot.',
    // actions
    'Free Action': 'Unlimited.',
    'Quick Action': '1 per Hero per turn.',
    'Main Action': '1 per creature per turn. Heroes cannot take one the turn they come into play.',
    'Reaction': '1 per creature, used in your opponent\'s Reaction Phase. Reactions from Gear still use the creature\'s one Reaction.',
    // zones and stats
    'Stash': 'A face-up backpack of cards saved for later. Stashed cards are neither in play nor removed.',
    'Exhausted': 'Cards removed for the rest of the game.',
    'Armor': 'Damage hits Armor first, then Health. Refreshes every Armor Up Phase. Piercing damage ignores it. Since 2.8 Encounter damage hits Armor too (the lessons still play 2.7, where it ignores Armor). Magic goes through Armor unless it also works against magic.',
    // card types and tribes
    'Heroic Class': 'Placed on top of a matching Hero. At the start of your next turn it is exhausted and the Hero reverts to base.',
    'Subclass': 'Slides under a matching Hero. One per Hero. Stays until the Hero dies or returns to hand.',
    'Familiar': 'A Companion that Bonds to a Hero and acts as Gear while bonded. It can attack only while it isn\'t bonded.',
    'Trap': 'Placed face down in your Pre-Combat Phase (1 per turn). Spring it in your opponent\'s Reaction Phase by paying its cost.',
    'Undead': 'If you have a Priest or Wizard in play, you may play this card from your Stash.',
    'Beast': 'You may play a number of Beasts each turn equal to the number of Beast Heroes you control.',
    'Guild': 'Elf, human, dwarf, halfling, gnome. During your Start Phase, gain 1 extra loot for every 2 Guild Heroes in your Party Zone.',
  };
  // Underlined in card text (the common words like Armor and Reaction are only listed, not underlined)
  G.KEYWORD_INLINE = ['Slowed', 'Disarmed', 'Feared', 'Charmed', 'Poisoned', 'Flee', 'Ranged', 'Raid', 'Piercing', 'Guard', 'Lose Health', 'Stash Action', 'Equip', 'Rally', 'Bond', 'Counterattack', 'Undead', 'Familiar'];
  const esc = re => re.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const all = Object.keys(G.KEYWORDS).sort((a, b) => b.length - a.length);
  const anyRe = new RegExp('\\b(' + all.map(esc).join('|') + ')(?:s|ed)?\\b', 'g');
  // keywords found in a block of text, longest first, no repeats
  G.keywordsIn = function (text) {
    const out = [];
    String(text || '').replace(anyRe, (m, k) => { if (!out.includes(k)) out.push(k); return m; });
    if (/\b[Ll]oses? \d+ Health\b/.test(text || '') && !out.includes('Lose Health')) out.push('Lose Health');
    return out;
  };
  const inRe = new RegExp('\\b(' + G.KEYWORD_INLINE.slice().sort((a, b) => b.length - a.length).map(esc).join('|') + ')\\b', 'g');
  // html-escaped text in, same text out with inline keywords wrapped for tooltips
  G.markKeywords = function (html) {
    const tip = k => G.KEYWORDS[k].replace(/"/g, '&quot;');
    return html.replace(inRe, k => `<span class="kw" data-kw="${k}" title="${tip(k)}">${k}</span>`)
      .replace(/\b(Lose|lose|loses) (\d+) Health\b/g, m => `<span class="kw" data-kw="Lose Health" title="${tip('Lose Health')}">${m}</span>`);
  };
})(globalThis.Greed = globalThis.Greed || {});
