// Move hints: the best move by the math, for the player whose turn it is.
// Uses the same look-ahead as the AI (src/ai.js): every legal move is played out a few
// times to the start of your next turn against a fair guess of what you can't see, and
// scored in loot (loot, plus what your board and hand are worth, minus the same for them).
// It never looks at hidden cards: the guess reshuffles the opponent's hand, deck and Traps.
(function (G) {
  const keyOf = a => G.moveKey(a); // engine.js

  // Returns { action, index, margin, alts, why } or null when there is nothing worth hinting.
  // margin = how much better (in loot) the hint scored than the next best move.
  // why = one plain sentence: what the hinted move does better than the next best one by the
  // start of your next turn (loot, their loot, Heroes, room), from the same look-ahead.
  G.makeHinter = function (engine, opts) {
    opts = Object.assign({ samples: 4, maxCands: 40, timeMs: 400 }, opts || {});
    return function hint(s) {
      if (!s || s.winner) return null;
      const acts = engine.legalActions(s);
      if (acts.length < 2) return null;
      // same state, same hint: seed the guesses from the state itself
      const seed = ((s.rng >>> 0) ^ Math.imul(s.turn + 1, 0x9e3779b1) ^ (s.log ? s.log.length : 0)) >>> 0;
      const look = G.makeLookahead(engine, { samples: opts.samples, maxCands: opts.maxCands, seed, timeMs: opts.timeMs, spread: true, explain: true });
      const best = look(s);
      if (!best) return null;
      const index = acts.findIndex(a => keyOf(a) === keyOf(best));
      if (index < 0) return null;
      const r = (look.last && look.last.ranked) || [];
      const mine = r.find(x => keyOf(x.a) === keyOf(best));
      const said = x => moveText(engine, s, x.a);
      // the runner-up: the best other move that reads differently (two copies of the same attack aren't a choice)
      const next = r.filter(x => keyOf(x.a) !== keyOf(best) && isFinite(x.v) && said(x) !== said(mine || { a: best }))[0];
      const margin = mine && next && isFinite(mine.v) ? mine.v - next.v : null;
      const me = engine.actor(s);
      const why = mine && next ? G.hintWhy(mine.parts, next.parts, said(next), s.players[1 - me].name, G.hintPlain(engine, s, best)) : '';
      return { action: acts[index], index, margin, alts: r.length, ms: look.last ? look.last.ms : 0, why, vs: next ? said(next) : '' };
    };
  };
  function moveText(engine, s, a) {
    const who = a.source && s.objs[a.source] ? engine.nameOf(s, a.source) + ': ' : '';
    return who + (a.label || a.type);
  }
  G.hintMoveText = moveText;

  // Plain words for "why this move": compares the average end of the look-ahead (start of your
  // next turn) after the hinted move (b) and after the runner-up (n). Parts come from src/ai.js.
  // What a kind of move is for, in a few words: said when the look-ahead finds it only a little better.
  // One reason per card, keyed by card ID. Keep this in step with data/cards.csv: when a card's
  // text changes, change its line here (tests/hints.js checks every Trap, Spell and Reaction card has one).
  // Said when the look-ahead finds the move only a little better than the next one.
  G.HINT_CARD = {
    // Traps (Spring Trap)
    'bear-trap': 'Bear Trap defeats that Companion before its hit lands',
    'hidden-spike': 'Hidden Spike deals 3 Piercing damage, and Piercing ignores Armor',
    'gummy-grenade': 'Gummy Grenade stops that Hero\'s attack: it deals 0 damage',
    'alchemical-ambush': 'Alchemical Ambush turns that attacking Companion into a 1 Health Chicken and stops its hit',
    'decoy-dummy': 'the Target Dummy has Guard, so it can soak a hit meant for a Hero',
    'shadow-clone': 'Shadow Clone lets your Rogue use two Reactions this turn at no cost',
    // Spells
    'impale': 'Impale defeats a Companion outright, whatever its Health',
    'flame-blast': 'Flame Blast hits every creature in one zone for 2, so it is best on a crowded zone',
    'holy-nova': 'Holy Nova chips every creature you don\'t control and heals all of yours',
    'fireball': 'they are far enough ahead on loot that Fireball hits every Hero',
    'poison-strikes': 'a Poisoned creature keeps losing Health until the end of their next turn',
    'heal': 'healing 4 keeps a hurt Hero alive, and a dead Hero costs you loot',
    // Gear with a play-time reason
    'war-standard': 'War Standard gives every creature you control +1 damage',
    'pocket-pistol': 'firing it with this Hero\'s Main and Quick Action adds its Attack and Raids 2 loot from a Hero it hits',
    'ancient-doubloon': 'every 5 damage this Hero deals to a Hero with a targeted attack Raids 1 loot',
    'smithing-hammer': 'this Hero gets all its Armor back at the start of both turns',
    'wolf-pelt-backpack': 'a second Weapon slot means more damage from one Hero',
    'mother-s-amulet': 'when this Hero dies you draw a card and can save another Item',
    'cloak-of-zero': 'losing this Hero costs you nothing and gives them nothing',
    'corrupted-egg': 'when this Hero dies a 5 Health Zombie takes its place',
    'radiation-robes': 'anything that targets this Hero takes 2 Piercing damage back',
    'chalice-of-the-gods': 'Spells can\'t damage this Hero',
    'tower-shield': 'Ranged attacks can\'t target this Hero',
    'shadow-hide': 'Reactions can\'t target this Hero',
    'steel-breastplate': 'every targeted attack on this Hero does 2 less',
    'hide-armor': 'as this Hero\'s Reaction, one attack on it does 2 less',
    'morning-star': 'Morning Star hits for 2 more, or 4 more if the target has Armor',
    'mana-gem': 'every Spell this Hero casts draws you a card',
    'staff-of-swiftness': 'targeted spell attacks hit 1 harder, and one Spell a turn costs a smaller action',
    'jack-of-all-bracelet': 'this Hero gains a second class, so it can use that class\'s cards',
    'flail-of-light': 'this Hero\'s hits heal a creature you pick by half the damage',
    'crossbow': 'Ranged: melee Counterattacks can\'t hit this Hero back',
    'whip': 'Whip adds 1 damage to every Counterattack',
    'main-gauche': 'Main-Gauche can take away their best Weapon instead of dealing damage',
    'deflecting-orb': 'an attack on this Hero can be sent to a creature of your choice',
    'cloak-of-sabotage': 'it can cancel one of their attack Spells'
  };
  // Card Reactions (Gear, Guard and Hero Reactions), keyed by the action's mode.
  const REACT = {
    gearguard: a => `Guard${a.n ? ' ' + a.n : ''}: this Hero takes the hit in place of the target${a.n ? `, and takes ${a.n} less of it` : ''}`,
    guard: a => `Guard${a.n ? ' ' + a.n : ''}: it takes the hit in place of the target${a.n ? `, and takes ${a.n} less of it` : ''}`,
    spellguard: () => 'Lantern Shield Guards against the spell attack',
    hide: a => `this Hero takes ${a.n || 2} less from that attack`,
    deflect: () => 'Deflecting Orb sends the attack to a creature that can take it',
    'lizardman-priest': () => 'healing now keeps that creature alive through the hits coming in',
    gutsmack: () => 'Gutsmack sends the hit to an Undead that can take it',
    werebat: () => 'Werebat sends the hit to one of your Companions instead',
    sabotage: () => 'Cloak of Sabotage cancels their attack Spell (it costs a face-down Trap)'
  };

  G.hintPlain = function (engine, s, a) {
    const c = engine.cfg, t = a.target && a.target !== 'stash' ? s.objs[a.target] : null;
    const card = u => { const d = u && engine.def(s, u); return d && G.HINT_CARD[d.id]; };
    switch (a.type) {
      case 'attack':
        if (a.mode === 'pistol') return engine.api.isHero(s, a.target) ? 'firing Pocket Pistol adds its Attack and Raids 2 loot from that Hero, for this Hero\'s Quick Action too'
          : 'firing Pocket Pistol adds its Attack, for this Hero\'s Quick Action too';
        if (a.mode === 'gauche') return 'Main-Gauche exhausts their Weapon, so that Hero hits softer until it recovers';
        if (a.target === 'stash') return `their Stash is open (no Heroes left), and each hit costs them ${c.stashHitLoss} loot`;
        if (t && t.kind === 'monster') return t.owner === s.active ? 'monsters in your room pay their Reward when they die, and a cleared room stops hurting you'
          : 'their monster pays you its Reward if it dies, but their room hits you in your End Phase';
        if (a.source && engine.api.isHero(s, a.target) && raids(engine, s, a.source, c)) return 'this Hero Raids: hitting a Hero takes loot from them as well as Health';
        return engine.api.isHero(s, a.target) ? `hurting their Heroes sets up kills: +${c.heroKillGain} for you, -${c.heroDeathLoss} for them` : 'it thins out their attackers';
      case 'counter': return a.free ? 'Shadow Clone makes this Counterattack free' : 'hitting back sets up a kill and makes attacking you cost them';
      case 'spring': return card(a.uid) || 'the Trap stops damage before it lands';
      case 'cardReaction': return REACT[a.mode] ? REACT[a.mode](a) : 'the Reaction saves more than it costs here';
      case 'doneReacting': return 'saving your loot is worth more than any Reaction here';
      case 'draw': return a.mode === 'stash' ? 'a stashed card stays face up, ready for later' : a.mode === 'exhaust' ? 'it turns a card you won\'t use into loot' : 'every card in your hand is worth keeping';
      case 'dungeon': return a.mode === 'stay' ? 'your Heroes can earn this room\'s Rewards' : 'this room costs more than it pays';
      case 'play': case 'stashPlay': {
        const d = engine.def(s, a.uid) || {};
        if (a.as) return `${d.name || 'the Spell'} goes off as a smaller action thanks to Staff of Swiftness, saving your bigger action`;
        if (G.HINT_CARD[d.id]) return G.HINT_CARD[d.id];
        if (d.type === 'Hero') return 'another Hero is another attack every turn';
        if (d.type === 'Companion') return 'a Companion adds an attacker for its cost';
        if (d.type === 'Trap') return 'a face-down Trap waits for their attack';
        if (d.isGear) return a.type === 'stashPlay' || a.fromStash ? stashEquipWhy(d)
          : 'Gear makes a Hero hit harder or last longer for the rest of the game';
        return 'its effect is worth its cost right now';
      }
      case 'ability': return a.mode === 'ashe-nightshade' ? 'both players lose 2 loot, and a stashed card stays ready for later'
        : a.mode === 'bonnie-big-back' ? 'Equip (1) puts Gear from your Stash on her for 1 less'
        : a.mode === 'thalwen-redwood' ? 'a stashed card stays face up, ready for later' : 'its effect is worth it right now';
      case 'endTurn': case 'doneAttacking': return 'no attack left is worth what it risks';
      case 'choose': return '';
      default: return '';
    }
  };
  // Equip from the Stash (rules 2.8): Equip pays full cost, Equip (X) pays X less; neither counts toward your 1 Item a turn
  function stashEquipWhy(d) {
    const x = (d.stashEquip && d.stashEquip.x) || 0;
    return x ? `Equip from your Stash puts Gear on a Hero for ${x} less, and it doesn't count toward your 1 Item a turn`
      : 'Equip from your Stash puts Gear on a Hero without using your 1 Item a turn';
  }
  // Does this attacker carry Raid (Pocket Pistol) or a Raid trinket (Ancient Doubloon)?
  // Rules 2.9: a plain Melee doesn't fire Pocket Pistol, so only Ancient Doubloon Raids on it.
  function raids(engine, s, uid, c) {
    const o = s.objs[uid];
    return !!(o && (o.gear || []).some(g => { const d = engine.def(s, g); return d && ((d.id === 'pocket-pistol' && !(c && c.pistolPlainAttack)) || d.id === 'ancient-doubloon'); }));
  }

  G.hintWhy = function (b, n, vsText, them, plain) {
    if (!b || !n) return '';
    const d = k => (b[k] || 0) - (n[k] || 0);
    const num = x => { const v = Math.round(Math.abs(x)); return v < 1 ? 1 : v; };
    const good = [];
    if (b.win > 0.5 && d('win') > 0.3) good.push([100, 'you win the game']);
    else if (n.win < -0.3 && d('win') > 0.3) good.push([90, 'you are less likely to lose']);
    if (d('loot') >= 0.75) good.push([d('loot'), `you have about ${num(d('loot'))} more loot`]);
    if (-d('theirLoot') >= 0.75) good.push([-d('theirLoot'), `${them} has about ${num(d('theirLoot'))} less`]);
    if (d('heroes') >= 0.3) good.push([2 + d('heroes'), 'more of your Heroes are still alive']);
    if (-d('theirHeroes') >= 0.3) good.push([2 - d('theirHeroes'), `${them} has fewer Heroes`]);
    if (d('party') >= 1.5) good.push([d('party') / 2, 'your party is stronger']);
    if (-d('theirParty') >= 1.5) good.push([-d('theirParty') / 2, `${them}'s party is weaker`]);
    if (-d('room') >= 2) good.push([-d('room') / 4, 'your room is closer to cleared']);
    if (d('cards') >= 0.75) good.push([d('cards') / 2, 'you keep more cards to use']);
    good.sort((x, y) => y[0] - x[0]);
    const top = good.slice(0, 2).map(x => x[1]);
    if (!top.length) return plain ? `Why: ${plain}. A close call with ${vsText}.` : `Why: a close call with ${vsText}; this scores a little better over the next round.`;
    const cost = d('loot') <= -0.75 && !good.some(x => /more loot/.test(x[1])) ? `you have about ${num(d('loot'))} less loot, but ` : '';
    return `Why: compared with ${vsText}, by your next turn ${cost}${top.join(' and ')}.`;
  };
})(globalThis.Greed = globalThis.Greed || {});
