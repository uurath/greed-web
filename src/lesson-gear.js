// Lesson 3, "Gear up" (DRAFT for Jacob's approval, Dec 6 2026): Gear on the rules 2.9 cards.
// It starts mid-game (G.scenarios.gear, built below from a short list, so card changes flow in) and
// teaches: Gear slots and Beastman's any-number-of-Weapons, 1 Gear card from hand a turn, Equip (X)
// from the Stash (cheaper, and Stash plays don't count toward the limit), Morning Star's bonus on
// Armor, a Shield's Guard Reaction, and a Trinket that Raids (Ancient Doubloon).
// One real choice: hunt the AI's Gutsmack (Morning Star's Armor bonus kills it) or farm a Zombie.
// tests/lessons.js plays both paths at every AI level and checks the numbers the text quotes.
// It steers around the open rulings: no Fili (R23), Worm (R35), Neutral Heroes or Fireball (R37),
// older Heroes' Action lines (R11) or positive conditions (R07), and it's not turn 1 (R34).
(function (G) {
  const L = { id: 'gear', label: 'Lesson 3', title: 'Gear up', minutes: 4, AI_NAME: 'AI', draft: true,
    blurb: 'Arm Beastman with two Weapons, equip from your Stash for less, Guard a hurt Hero with a Shield, and Raid loot with a Trinket.',
    learn: ['Gear slots, and the 1 Gear card a turn from your hand.', 'Why Gear in your Stash is cheaper, and doesn\'t count toward that limit.', 'Shields Guard your other Heroes. Trinkets like Ancient Doubloon Raid loot.'] };
  L.startOpts = name => ({ scenario: 'gear', names: [name || 'You', L.AI_NAME], tutorial: 3 });
  L.rules = G.LESSON_RULES;

  // ---------- the position: your turn 7, Draw Phase ----------
  // ids below are object ids in the built state (see build()): fixed so steps can name them
  const BEAST = 'u1', RIX = 'u2', SHIELD = 'u3', GUTS = 'u4', BONNIE = 'u5', AXE = 'u6';
  function build() {
    const objs = {}; let n = 0;
    const card = (id, owner, extra) => { const uid = 'u' + (++n); objs[uid] = Object.assign({ uid, kind: 'card', id, owner }, extra || {}); return uid; };
    const unit = (id, owner, extra) => card(id, owner, Object.assign({ damage: 0, armorDmg: 0, conds: [], mods: [], gear: [], bonded: [], subclass: null, heroic: null, used: { main: false, quick: false, reaction: false }, entered: 1 }, extra));
    const mon = (owner, enc, name, base, maxHealth, reward, extra) => { const uid = 'u' + (++n); objs[uid] = Object.assign({ uid, kind: 'monster', owner, enc, name, base, maxHealth, reward, damage: 0 }, extra || {}); return uid; };
    // the table (order fixes the ids above)
    unit('beastman', 0, { gear: ['u3'], entered: 0 });
    unit('rix-the-ready', 0, { damage: 7, entered: 3 });          // hurt: 3 Health left
    card('steel-shield', 0, { attachedTo: 'u1' });
    unit('gutsmack', 1, { damage: 3, entered: 0 });               // 7 Health left
    unit('bonnie-big-back', 1, { gear: ['u6'], entered: 2 });
    card('battle-axe', 1, { attachedTo: 'u5' });
    const list = (owner, ids) => ids.map(id => card(id, owner));
    const you = {
      hand: list(0, ['short-sword', 'morning-star', 'ancient-doubloon', 'footmen', 'lynx-medic']),
      deck: list(0, ['knife', 'zombie', 'iron-helmet', 'giant-spider', 'leather-armor', 'footmen', 'crossbow', 'wooden-shield', 'lynx-medic', 'zombie', 'knife', 'ring-armor', 'hidden-spike', 'tower-shield', 'short-sword']),
      exhausted: list(0, ['bonnie-big-back', 'hide-armor', 'zombie']),
    };
    const ai = {
      hand: list(1, ['giant-spider', 'iron-helmet', 'zombie', 'whip']),
      // the AI draws its top card; Madman's Pathway then reveals the next (a Hero: cost 0, so 0 damage)
      deck: list(1, ['lynx-medic', 'rix-the-ready', 'knife', 'footmen', 'ring-armor', 'zombie', 'short-sword', 'leather-armor', 'giant-spider', 'crossbow', 'lynx-medic', 'iron-helmet', 'footmen', 'knife']),
      exhausted: list(1, ['beastman', 'wooden-shield', 'footmen']),
    };
    // your room: Local Graveyard, Zombie 1 already dead. The AI's: Madman's Pathway.
    const z1 = mon(0, 'enc-local-graveyard', 'Zombie 1', 'Zombie', 5, 2, { dead: true, diedTurn: 5, killer: 0, rewardTo: 0, damage: 5 });
    const z2 = mon(0, 'enc-local-graveyard', 'Zombie 2', 'Zombie', 5, 2);
    const z3 = mon(0, 'enc-local-graveyard', 'Zombie 3', 'Zombie', 5, 2);
    const eye = mon(1, 'enc-madman-s-pathway', 'Floating Eye', 'Floating Eye', 5, 2);
    const deckList = (start, P) => ({ start, main: P.hand.concat(P.deck, P.exhausted).map(u => objs[u].id), ch1: 'enc-lightfist-inn', mids: [], boss: 'enc-zayvrot-the-red-death' });
    const player = (name, loot, P, party, encounter, encDeck, start) => ({ name, loot, deck: P.deck, hand: P.hand, stash: [], exhausted: P.exhausted, party, traps: [],
      encDeck, encounter, ch1: 'enc-lightfist-inn', heroesReward: false, deckList: deckList(start, P), startPicks: 0 });
    return { v: 1, rulesVersion: G.RULES_VERSION, seed: 3303, rng: 3303, turn: 7, active: 0, phase: 'draw', step: 0, pending: null, winner: null, winReason: '',
      nextUid: n + 1, objs,
      players: [
        player('You', 18, you, [BEAST, RIX], { id: 'enc-local-graveyard', monsters: [z1, z2, z3], noFlee: false, newPending: false },
          ['enc-castle-courtyard', 'enc-the-dark-gates', 'enc-oozing-hallway', 'enc-zayvrot-the-red-death'], ['beastman']),
        player('AI', 22, ai, [GUTS, BONNIE], { id: 'enc-madman-s-pathway', monsters: [eye], noFlee: false, newPending: false },
          ['enc-watch-house-on-fire', 'enc-castle-courtyard', 'enc-ritual-chamber', 'enc-zayvrot-the-red-death'], ['gutsmack'])],
      attacks: [], counters: [], flags: { played: {}, attackedOpp: false, trapsPlaced: 0, springs: 0 }, forced: [], log: [],
      setup: { picks: true, stacked: true, flipped: true, mull: [0, 0], kept: [true, true] }, first: 1, spellHits: [], trapHits: [] };
  }
  G.scenarios = G.scenarios || {};
  G.scenarios.gear = { intro: 'Lesson 3 starts at turn 7 of a game against the AI.', get state() { return build(); } };

  // ---------- helpers ----------
  const youAct = (e, s) => e.actor(s) === 0 && !s.winner;
  const loot = (s, p) => s.players[p].loot;
  const up = (s, u) => s.players.some(P => P.party.includes(u));
  const hp = (e, s, u) => up(s, u) ? e.health(s, u) : 0;
  const arm = (e, s, u) => up(s, u) ? e.armorNow(s, u) : 0;
  const atk = (e, s, u) => up(s, u) ? e.stats(s, u).attack : 0;
  const zone = (s, p, z, id) => s.players[p][z].find(u => s.objs[u] && s.objs[u].id === id);
  const costOf = (e, s, p, z, id) => { const u = zone(s, p, z, id); return u ? e.listCost(s, u) : 0; };
  // what you picked, read back from the game: Beastman attacked Gutsmack on turn 7
  const hunted = s => s.log.some(l => l.turn === 7 && / declares Main Action, Melee on Gutsmack/.test(l.text)) || (s.attacks || []).some(a => a.uid === BEAST && a.target === GUTS);
  // the AI's Hero Beastman hits on turn 9: Gutsmack if it lived, else Bonnie
  const prey = s => up(s, GUTS) ? GUTS : BONNIE;
  const preyName = s => prey(s) === GUTS ? 'Gutsmack' : 'Bonnie Big Back';
  const raided = s => s.log.filter(l => l.turn === 9 && /\(Raid \(Ancient Doubloon\)\)/.test(l.text)).reduce((t, l) => t + (Number((l.text.match(/gains (\d+) loot/) || [])[1]) || 0), 0);
  const guardHit = s => { const l = s.log.find(x => x.turn === 8 && /^Beastman takes \d+ combat damage/.test(x.text)); return l ? Number(l.text.match(/takes (\d+)/)[1]) : 0; };

  // ---------- the AI: its turn 8 is scripted, then the normal AI ----------
  L.aiMove = function (e, s) {
    if (s.winner || s.turn > 8) return null;
    const A = e.legalActions(s);
    const f = m => A.find(a => L.matches(m, a, s)) || null;
    if (s.pending) return null;
    if (s.phase === 'reaction') return f({ type: 'doneReacting' }); // the AI never reacts in the lesson
    if (s.turn === 8) {
      if (s.phase === 'draw') return f({ type: 'draw', mode: 'none' });
      if (s.phase === 'dungeon') return f({ type: 'dungeon', mode: 'stay' });
      if (s.phase === 'precombat' || s.phase === 'combat') // both its Heroes go for your hurt Rix
        return f({ type: 'attack', uid: BONNIE, target: RIX }) || f({ type: 'attack', uid: GUTS, target: RIX }) || f({ type: 'doneAttacking' }) || f({ type: 'endTurn' });
    }
    return null;
  };

  L.steps = [
    { id: 'intro', kind: 'info', modal: true, title: 'Lesson 3: Gear up',
      text: (e, s) => `Turn 7 against the AI. You have ${loot(s, 0)} loot, it has ${loot(s, 1)}. Beastman wears a Steel Shield, and Rix is down to ${hp(e, s, RIX)} Health. Gear is how your Heroes grow: this lesson arms Beastman and puts his Gear to work.`,
      list: () => [
        'Slots: each Hero holds 1 Weapon, 1 Armor, 1 Shield and 1 Trinket. Equip a 2nd one and the old one goes to your Stash. Beastman holds any number of Weapons.',
        'From your hand: 1 Gear card a turn, in your Pre-Combat Phase. It uses the action on the card (Play As).',
        'From your Stash: Equip (X) costs X less, and Stash plays don\'t count toward the 1 a turn.'] },
    { id: 'draw', kind: 'do', move: { type: 'draw', mode: 'stash', uid: 'short-sword' }, title: 'Draw Phase: stash a Weapon',
      text: 'Stash Short Sword before you draw. It says Stash Action: Equip (1), so from your Stash it costs 1 less.',
      tip: 'Stash Gear you will use soon: it gets cheaper, and it leaves your 1 Gear from hand free for another card.' },
    { id: 'stay', kind: 'do', move: { type: 'dungeon', mode: 'stay' }, title: 'Dungeon Update',
      text: 'Stay. Two Zombies are left in your room (5 Health each, Reward 2 loot). Each one alive hits your highest Health Hero for 3 in your End Phase.' },
    { id: 'weapon', kind: 'do', move: { type: 'play', uid: 'morning-star', target: BEAST }, point: '[data-plate="0"]', title: 'Gear from your hand',
      text: (e, s) => `Play Morning Star on Beastman for ${costOf(e, s, 0, 'hand', 'morning-star')} loot. It gives +2 Attack, and +2 more when the target has Armor. Beastman's Passive adds +1 Attack per Weapon.`,
      tip: 'Weapons are a Free Action: they never use up a Hero\'s Main Action.' },
    { id: 'stashgear', kind: 'do', move: { type: 'stashPlay', uid: 'short-sword', target: BEAST }, point: '[data-plate="0"] [data-zone="stash"]', title: 'Gear from your Stash',
      text: (e, s) => `That was your 1 Gear card from hand this turn. Your Stash still works: Equip (1) makes Short Sword ${Math.max(0, costOf(e, s, 0, 'stash', 'short-sword') - 1)} loot, not ${costOf(e, s, 0, 'stash', 'short-sword')}. Put it on Beastman as his 2nd Weapon.`,
      tip: 'Any other Hero would swap Weapons. Beastman keeps both.' },
    { id: 'hunt', kind: 'choice', title: 'Attack: Armor or a monster?',
      text: (e, s) => `Beastman hits for ${atk(e, s, BEAST)}, ${atk(e, s, BEAST) + 2} on a target with Armor (Morning Star). Gutsmack has ${arm(e, s, GUTS)} Armor and ${hp(e, s, GUTS)} Health: ${arm(e, s, GUTS) + hp(e, s, GUTS)} to get through. A Zombie has 5 Health, no Armor.`,
      options: [
        { label: 'Hunt Gutsmack', note: 'The Armor bonus kills it: you +2, the AI -2, one less attacker. Both Zombies hit Beastman.', move: { type: 'attack', uid: BEAST, target: GUTS } },
        { label: 'Farm a Zombie', note: 'Reward 2 and only one Zombie hits Beastman. Gutsmack lives and attacks.', move: { type: 'attack', uid: BEAST, target: 'Zombie 2' } }],
      tip: 'Morning Star wants Armor: aim it at Heroes, not monsters. Rix stays home: he is too hurt to risk.' },
    { id: 'done1', kind: 'do', move: { type: 'doneAttacking' }, point: '.mid-pv', title: 'Combat',
      text: 'Rix sits this one out. Tap Done attacking.' },
    { id: 'attacked', kind: 'info', when: (e, s) => youAct(e, s) && s.turn === 8 && s.phase === 'reaction', point: '[data-plate="0"]', title: 'Rix is the target',
      text: (e, s) => `The AI goes for your hurt Rix: ${hp(e, s, RIX)} Health, ${arm(e, s, RIX)} Armor. Bonnie hits for ${atk(e, s, BONNIE)} with her Battle Axe, enough to kill him.${up(s, GUTS) ? ' Gutsmack attacks him too.' : ''}`,
      tip: 'A Hero death costs you 2 loot and pays the AI 2.' },
    { id: 'guard', kind: 'do', move: { type: 'cardReaction', uid: BEAST, mode: 'gearguard', target: BONNIE }, title: 'Shield: Guard',
      text: 'Beastman\'s Steel Shield has Guard 2: he takes an attack aimed at one of your other creatures, and takes 2 less of it. Tap Beastman, then Guard against Bonnie.' },
    { id: 'done2', kind: 'do', move: { type: 'doneReacting' }, title: 'Damage lands',
      text: 'Tap Done reacting.' },
    { id: 'guarded', kind: 'info', when: (e, s) => youAct(e, s) && s.turn >= 9, point: '[data-plate="0"]', title: 'Guarded',
      text: (e, s) => `Beastman took Bonnie's hit with Guard 2: ${guardHit(s)} damage, not ${atk(e, s, BONNIE)}. Rix lived (${hp(e, s, RIX)} Health), so you kept 2 loot and the AI didn't gain 2.${up(s, GUTS) ? ' Gutsmack\'s hit landed on Rix\'s Armor.' : ''}`,
      tip: 'Guard is a Reaction: each Hero gets 1 on the other player\'s turn. A Shield on your toughest Hero protects the rest.' },
    { id: 'draw2', kind: 'do', move: { type: 'draw', mode: 'none' }, title: 'Draw',
      text: 'Just draw.' },
    { id: 'stay2', kind: 'do', move: { type: 'dungeon', mode: 'stay' }, title: 'Dungeon Update',
      text: 'Stay. Beastman has a better target this turn.' },
    { id: 'trinket', kind: 'do', move: { type: 'play', uid: 'ancient-doubloon', target: BEAST }, point: '[data-plate="0"]', title: 'A Trinket',
      text: (e, s) => `New turn, new Gear card from hand. Ancient Doubloon (${costOf(e, s, 0, 'hand', 'ancient-doubloon')} loot) is a Trinket: when Beastman hits a Hero with a targeted attack, Raid 1 loot for every 5 damage.`,
      tip: 'Raid takes loot from the other player: they lose it and you gain it. It only works against Heroes.' },
    { id: 'raid', kind: 'do', move: s => ({ type: 'attack', uid: BEAST, target: prey(s) }), point: '.half.top', title: 'Raid',
      text: (e, s) => `${preyName(s)} has ${arm(e, s, prey(s))} Armor, so Morning Star's bonus counts: ${atk(e, s, BEAST) + 2} damage, Raid ${Math.floor((atk(e, s, BEAST) + 2) / 5)}. Tap Beastman, then ${preyName(s)}.` },
    { id: 'done3', kind: 'do', move: { type: 'doneAttacking' }, point: '.mid-pv', title: 'Combat',
      text: 'Tap Done attacking.' },
    { id: 'result', kind: 'info', when: (e, s) => s.turn >= 10 || !!s.winner, point: '.race', title: 'What Gear did',
      text: (e, s) => hunted(s)
        ? `Morning Star's Armor bonus killed Gutsmack on turn 7, so only Bonnie could attack. Then the Doubloon Raided ${raided(s)} from Bonnie. You ${loot(s, 0)}, the AI ${loot(s, 1)}.`
        : `The Zombie paid 2 and one less Zombie hit Beastman. Gutsmack lived a turn, then Beastman's ${atk(e, s, BEAST) + 2} on Armor killed it and the Doubloon Raided ${raided(s)}. You ${loot(s, 0)}, the AI ${loot(s, 1)}.`,
      list: () => [
        'From hand: 1 Gear card a turn. From the Stash: Equip (X) is cheaper and doesn\'t count.',
        'Match Gear to targets: Morning Star on Armor, Raid on Heroes.',
        'A Shield\'s Guard keeps a hurt Hero, and 2 loot, alive.'] },
    { id: 'end', kind: 'end', when: (e, s) => s.turn >= 10 || !!s.winner, title: 'You can gear up',
      text: 'Finish this game against the AI, or go back to the menu. Hold or hover any Gear card to read its slot and action.' },
  ];
  G.makeLesson(L);
  G.lessons = G.lessons || {};
  G.lessons.gear = L;
  G.LESSONS = (G.LESSONS || ['basics']).concat(['gear']);
})(globalThis.Greed = globalThis.Greed || {});
