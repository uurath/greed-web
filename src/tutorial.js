// Tutorial: a guided first game against the AI with stacked decks.
// The decks are in a fixed order (engine option `stacked`), the AI follows a short script for the
// first two rounds, and each lesson step only allows the move it teaches, so the whole lesson
// plays out the same way every time. tests/tutorial.js plays it through and checks the numbers
// the text quotes. After the last step the same game carries on against the normal AI.
// Words follow the rules doc (Hero, Armor, Encounter deck, Stash, Exhausted). It steers around
// the open rulings: no Hero attacks on turn 1 (R34), no Fili (R23), Worm (R35) or older Heroes'
// Action lines (R11), no positive conditions (R07).
(function (G) {
  const T = G.tutorial = {};
  T.SEED = 7; // picked so the AI's first End Phase hits Gutsmack (ties for highest Health are random)
  T.AI_NAME = 'AI';

  // Main decks are listed top card first. The starting Heroes sit under them at the bottom.
  T.decks = [
    { // you: Warriors
      ch1: 'enc-lightfist-inn',
      mids: ['enc-ambush-at-the-inn', 'enc-madman-s-pathway', 'enc-local-graveyard', 'enc-the-dark-gates', 'enc-castle-courtyard', 'enc-watch-house-on-fire', 'enc-oozing-hallway', 'enc-den-of-scattered-bones'],
      boss: 'enc-zayvrot-the-red-death',
      start: ['bonnie-big-back', 'rix-the-ready'],
      main: [
        // opening hand
        'rix-the-ready', 'rusty-bear-trap', 'battle-axe', 'helmet', 'lynx-medic', 'tower-shield', 'backpack',
        // your first Draw Phase
        'ring-armor',
        // then Lightfist Inn looks at these 3 (Proposed 2.4: after your first Draw Phase): the Item is stashed, the rest go to the bottom
        'one-handed-sword', 'footmen', 'giant-spider',
        // draws
        'sickle', 'zombie', 'bow', 'spear', 'hide', 'knife', 'buckler', 'lynx-medic', 'footmen',
        'full-plate', 'javelin', 'zombie', 'whip', 'giant-spider', 'crossbow', 'helmet', 'rusty-bear-trap', 'berserker',
        'ring-armor', 'sickle', 'tower-shield', 'battle-axe', 'lynx-medic', 'footmen', 'bow', 'hide', 'knife'],
    },
    { // the AI
      ch1: 'enc-stockade',
      mids: ['enc-local-graveyard', 'enc-madman-s-pathway', 'enc-ambush-at-the-inn', 'enc-the-dark-gates', 'enc-castle-courtyard', 'enc-watch-house-on-fire', 'enc-oozing-hallway', 'enc-den-of-scattered-bones'],
      boss: 'enc-zayvrot-the-red-death',
      start: ['gutsmack', 'beastman'],
      main: [
        'beastman', 'giant-spider', 'helmet', 'zombie', 'ring-armor', 'one-handed-sword', 'whip', // opening hand
        'footmen', 'sickle', 'bow', // Stockade looks at these on turn 1 (the first player has no Draw Phase)
        'lynx-medic', 'knife', 'hide', 'spear', 'footmen', 'zombie', 'battle-axe', 'tower-shield', 'rusty-bear-trap', 'buckler',
        'full-plate', 'javelin', 'giant-spider', 'crossbow', 'helmet', 'lynx-medic', 'ring-armor', 'sickle', 'bow', 'footmen',
        'zombie', 'whip', 'hide', 'knife', 'spear', 'battle-axe', 'tower-shield', 'helmet'],
    },
  ];
  T.startOpts = name => ({ seed: T.SEED, names: [name || 'You', T.AI_NAME], decks: JSON.parse(JSON.stringify(T.decks)), first: 1, stacked: true, tutorial: 1 });

  // ---------- matching moves ----------
  const cid = (s, u) => { const o = u && s.objs[u]; return o ? (o.kind === 'monster' ? o.base : o.id) : null; };
  const is = (s, u, id) => cid(s, u) === id || (!!u && !!s.objs[u] && s.objs[u].kind === 'monster' && s.objs[u].name === id);
  // a move matcher: { type, mode, uid, target, id } where uid/target/id are card ids or monster names
  function matches(m, a, s) {
    if (m.type && a.type !== m.type) return false;
    if (m.mode && a.mode !== m.mode) return false;
    if (m.uid && !is(s, a.uid, m.uid)) return false;
    if (m.target && !is(s, a.target, m.target)) return false;
    if (m.id && !(a.id === m.id || is(s, a.id, m.id))) return false;
    return true;
  }
  T.matches = matches;

  // ---------- the AI's script (rounds 1 and 2) ----------
  // Returns the AI's move, or null to let the normal AI decide.
  T.aiMove = function (e, s) {
    if (s.winner || s.turn > 4) return null;
    const A = e.legalActions(s);
    const f = m => A.find(a => matches(m, a, s)) || null;
    if (s.pending) {
      if (s.pending.handler === 'pickStarter') return f({ id: 'gutsmack' });
      if (s.pending.handler === 'mulligan') return f({ id: 'keep' });
      return null;
    }
    if (s.phase === 'reaction') return f({ type: 'doneReacting' }); // the AI never reacts in the lesson
    if (s.turn === 1) { // goes first: plays a second Hero, no attacks on turn 1 (R34 is open)
      if (s.phase === 'dungeon') return f({ type: 'dungeon', mode: 'stay' });
      if (s.phase === 'precombat') return f({ type: 'play', uid: 'beastman' }) || f({ type: 'endTurn' });
    }
    if (s.turn === 3) { // attacks your Heroes so you can react
      if (s.phase === 'draw') return f({ type: 'draw', mode: 'none' });
      if (s.phase === 'dungeon') return f({ type: 'dungeon', mode: 'stay' });
      if (s.phase === 'precombat' || s.phase === 'combat')
        return f({ type: 'attack', uid: 'gutsmack', target: 'bonnie-big-back' }) || f({ type: 'attack', uid: 'beastman', target: 'rix-the-ready' })
          || f({ type: 'doneAttacking' }) || f({ type: 'endTurn' });
    }
    return null;
  };

  // ---------- the lesson ----------
  // kind 'info': read, then Next. kind 'do': only the matching move is allowed; the step is done
  // when it's made. kind 'ui': a screen button (the room reveal). `when` says when the step shows
  // (default: it's your move). `point` is a CSS selector to spotlight. Text is short for phones.
  const youAct = (e, s) => e.actor(s) === 0 && !s.winner;
  T.steps = [
    { id: 'welcome', kind: 'info', modal: true, title: 'Welcome to Greed',
      text: 'You and the AI each crawl your own dungeon. Kill monsters and enemy Heroes for loot. End your turn with 75 loot to win. You start with 20.' },
    { id: 'pick', kind: 'do', move: { type: 'choose', id: 'bonnie-big-back' }, title: 'Pick a starting Hero',
      text: 'Every game starts with 1 Hero from your deck in your Party Zone. Take Bonnie Big Back: 5 Attack, 3 Armor, 10 Health.' },
    { id: 'reveal', kind: 'ui', ui: 'revealdone', title: 'Your first room',
      text: 'Each player has their own Encounter deck. The top card is your room, full of monsters. Lightfist Inn\'s New Encounter (stash the Items from your top 3) waits for your first turn, after you draw.' },
    { id: 'mull', kind: 'do', move: { type: 'choose', id: 'keep' }, title: 'Your opening hand',
      text: 'You draw 7. A hand with no Hero must mulligan, and the AI draws 1 extra card for each one. Yours has Rix the Ready, so keep it.' },
    { id: 'table', kind: 'info', point: '.half.top', title: 'The AI went first',
      text: 'The AI is on top, you are at the bottom. It played a second Hero, Beastman. Its monster was still alive, so the End Phase hit Gutsmack for 3.' },
    { id: 'phases', kind: 'info', point: '.phases', title: 'Turn phases',
      text: 'Each turn runs Start, Draw, Dungeon Update, Pre-Combat, Combat, Reaction, End. Your Start Phase gave you 1 loot and refreshed your Armor (Armor Up).' },
    { id: 'stash', kind: 'do', move: { type: 'draw', mode: 'stash', uid: 'battle-axe' }, title: 'Draw Phase',
      text: 'Before you draw, you may Stash a card or Exhaust it for half its cost in loot. Tap Battle Axe, then Stash, then draw.' },
    { id: 'stash2', kind: 'info', point: '[data-plate="0"] [data-zone="stash"]', title: 'The Stash',
      text: 'Stashed cards wait face up, out of play. Then Lightfist Inn looked at your top 3 and stashed One-Handed Sword. Stashing on your turn gave Bonnie +1 Attack each time (her Passive).' },
    { id: 'stay', kind: 'do', move: { type: 'dungeon', mode: 'stay' }, title: 'Dungeon Update',
      text: 'Your Mattress Goblin (5 Health, Reward 2 loot) is still alive. Stay and fight. Fleeing flips your next Encounter but costs 3 loot and pays no Rewards.' },
    { id: 'hero', kind: 'do', move: { type: 'play', uid: 'rix-the-ready' }, title: 'Pre-Combat: play cards',
      text: 'You may play 1 card of each type per turn, up to 4 Heroes. Heroes are free and draw you a card. Tap Rix the Ready, then Play Hero.' },
    { id: 'onplay', kind: 'do', move: { type: 'choose', id: 'one-handed-sword' }, title: 'On Play',
      text: 'Rix\'s On Play: Equip (2), so a Gear from your Stash costs 2 less. One-Handed Sword costs 3, so you pay 1 loot for +2 Attack.' },
    { id: 'trap', kind: 'do', move: { type: 'play', uid: 'rusty-bear-trap' }, title: 'Set a Trap',
      text: 'Traps go face down for free, 1 per turn. You pay the cost when you spring one in the AI\'s Reaction Phase. Tap Rusty Bear Trap and set it.' },
    { id: 'attack', kind: 'do', move: { type: 'attack', uid: 'bonnie-big-back', target: 'Mattress Goblin' }, title: 'Attack',
      text: 'Each creature has 1 Main Action per turn, like a Melee attack for its Attack. Tap Bonnie, then the red-ringed Mattress Goblin. Rix just came in, so he waits a turn.' },
    { id: 'done1', kind: 'do', move: { type: 'doneAttacking' }, point: '.mid-pv', title: 'Combat',
      text: 'Damage doesn\'t land yet: the AI gets a Reaction Phase first. The skull line shows what the End Phase will do. Tap Done attacking.' },
    { id: 'attacked', kind: 'info', when: (e, s) => youAct(e, s) && s.phase === 'reaction', title: 'You\'re under attack',
      text: 'Gutsmack attacks Bonnie and Beastman attacks Rix. In your Reaction Phase you answer first. Then all the damage lands at once.' },
    { id: 'counter', kind: 'do', move: { type: 'counter', uid: 'bonnie-big-back', target: 'gutsmack' }, title: 'Counterattack',
      text: 'Each Hero can Counterattack once: pay 2 loot to hit an attacker back for its Attack. Tap Bonnie, then Gutsmack.' },
    { id: 'spring', kind: 'do', move: { type: 'spring', uid: 'rusty-bear-trap' }, point: '[data-plate="0"] .traps', title: 'Spring your Trap',
      text: 'Tap your face-down Trap by your loot and spring it for 3 loot.' },
    { id: 'springt', kind: 'do', move: { type: 'choose', id: 'gutsmack' }, title: 'Rusty Bear Trap',
      text: 'It deals 3 damage to one attacker. Pick Gutsmack.' },
    { id: 'done2', kind: 'do', move: { type: 'doneReacting' }, title: 'Damage lands',
      text: 'Tap Done reacting and watch the Armor badges.' },
    { id: 'armor', kind: 'info', point: '.half.top .unit', title: 'Armor',
      text: 'Damage hits Armor first, then Health. Bonnie\'s 3 Armor took Gutsmack\'s whole hit, and yours came back at your Start Phase. Gutsmack\'s Armor stays broken until the AI\'s turn: 2 Health, no Armor.' },
    { id: 'draw', kind: 'do', move: { type: 'draw', mode: 'none' }, title: 'Draw',
      text: 'This time, just draw.' },
    { id: 'room', kind: 'do', move: { type: 'choose', id: 'rix-the-ready' }, title: 'A new room',
      text: 'Your room was cleared, so Dungeon Update flipped your next Encounter. Its New Encounter effect Slows a Hero this turn (no Quick Actions). Pick Rix.' },
    { id: 'cost', kind: 'do', move: { type: 'play', uid: 'helmet', target: 'bonnie-big-back' }, title: 'Card costs',
      text: 'The gold number on a card is its cost in loot. In this build every non-Hero card costs 1 more (a proposed rule). Equip Helmet to Bonnie for 2 loot: +1 Armor.' },
    { id: 'kill', kind: 'do', move: { type: 'attack', uid: 'bonnie-big-back', target: 'gutsmack' }, title: 'Hit their Hero',
      text: 'Killing an enemy Hero gains you 2 loot and costs its owner 2. Bonnie attacks Gutsmack.' },
    { id: 'goblin', kind: 'do', move: { type: 'attack', uid: 'rix-the-ready', target: 'Goblin 1' }, title: 'Fight for Rewards',
      text: 'Rix attacks a Goblin (3 Health, Reward 1 loot). Rewards pay out in the End Phase.' },
    { id: 'done3', kind: 'do', move: { type: 'doneAttacking' }, point: '.mid-pv', title: 'End Phase',
      text: 'Monsters left alive hit you in the End Phase, and Encounter damage skips Armor. The skull line shows the Orc Brute\'s hit. Tap Done attacking.' },
    { id: 'win', kind: 'info', when: (e, s) => s.turn >= 5 || !!s.winner, point: '[data-plate="0"] .purse', title: 'How to win',
      text: (e, s) => `End your turn with ${e.cfg.winLoot} loot to win. Start your turn with 0 loot and you lose. You have ${s.players[0].loot} now. Loot comes from Rewards, Hero kills and your Start Phase. You spend it on cards, Counterattacks and Traps.` },
    { id: 'end', kind: 'end', when: (e, s) => s.turn >= 5 || !!s.winner, title: 'You know the basics',
      text: 'Finish this game against the AI, or head back to the menu. Hold or hover any card to read it, and Hints star a good move.' },
  ];
  T.count = T.steps.length;

  // Is this step on screen now?
  T.showing = function (step, e, s) {
    if (!step) return false;
    if (step.when) return !!step.when(e, s);
    if (step.kind === 'do') return youAct(e, s) && e.legalActions(s).some(a => matches(step.move, a, s));
    return youAct(e, s);
  };
  T.text = (step, e, s) => typeof step.text === 'function' ? step.text(e, s) : step.text;
  // While a lesson step shows, only its move may be made (none for a page you read).
  T.filter = function (step, acts, s) {
    if (!step) return acts;
    if (step.kind === 'do') return acts.filter(a => matches(step.move, a, s));
    return [];
  };
  // After a move: move to the next step if this one was it.
  T.after = function (i, a, s0) {
    const step = T.steps[i];
    if (step && step.kind === 'do' && matches(step.move, a, s0)) return i + 1;
    return i;
  };
})(globalThis.Greed = globalThis.Greed || {});
