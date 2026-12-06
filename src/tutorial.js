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
  T.startOpts = name => ({ seed: T.SEED, names: [name || 'You', T.AI_NAME], decks: JSON.parse(JSON.stringify(T.decks)), first: 1, stacked: true, tutorial: 1, cardSet: G.LESSON_CARD_SET });
  // The lessons are pinned to the 2.7 cards and rules (Mitch's big item patch, Dec 2026, changed Hero
  // stats, Gear and Encounter damage), so every step, number and tip stays true. Refresh them for 2.8
  // once the new numbers settle.
  G.LESSON_CARD_SET = '2.7';
  G.LESSON_RULES = { encounterIgnoresArmor: true, encounterDamage30: false, stashEquipFree: false, oneTrinket: false };
  T.rules = G.LESSON_RULES;

  // ---------- matching moves ----------
  const cid = (s, u) => { const o = u && s.objs[u]; return o ? (o.kind === 'monster' ? o.base : o.id) : null; };
  const is = (s, u, id) => cid(s, u) === id || (!!u && !!s.objs[u] && s.objs[u].kind === 'monster' && s.objs[u].name === id);
  // a move matcher: { type, mode, uid, target, id } where uid/target/id are card ids or monster names
  // a raw object id (u47) matches only that object: for lessons with two copies of a card on the table
  const raw = x => typeof x === 'string' && /^u\d+$/.test(x);
  const same = (s, u, id) => raw(id) ? u === id : is(s, u, id);
  function matches(m, a, s) {
    if (m.type && a.type !== m.type) return false;
    if (m.mode && a.mode !== m.mode) return false;
    if (m.uid && !same(s, a.uid, m.uid)) return false;
    if (m.target && !(a.target === m.target || same(s, a.target, m.target))) return false;
    if (m.id && !(a.id === m.id || same(s, a.id, m.id))) return false;
    return true;
  }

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
  // when it's made. kind 'choice': two options, each a real move (or `skip`: carry on without one);
  // the lesson goes on either way and later text follows what you picked. kind 'ui': a screen
  // button (the room reveal). `when` says when the step shows (default: it's your move). `skip`
  // drops a step that doesn't fit the path you took. `point` is a CSS selector to spotlight.
  // `tip` is the strategy line (why it matters for the race to 75). Text is short for phones.
  const youAct = (e, s) => e.actor(s) === 0 && !s.winner;
  const unit = (s, p, id) => s.players[p].party.find(u => s.objs[u] && s.objs[u].id === id);
  const atk = (e, s, id) => { const u = unit(s, 0, id) || unit(s, 1, id); return u ? e.stats(s, u).attack : 0; };
  const hp = (e, s, id) => { const u = unit(s, 0, id) || unit(s, 1, id); return u ? e.health(s, u) : 0; };
  const inZone = (s, p, z, id) => s.players[p][z].some(u => s.objs[u] && s.objs[u].id === id);
  // what you picked, read back from the game itself (so a reload or Resume needs no extra save)
  const P = T.picked = {
    exhausted: s => inZone(s, 0, 'exhausted', 'battle-axe'),
    helmet: s => { const b = unit(s, 0, 'bonnie-big-back'); return !!b && (s.objs[b].gear || []).some(g => s.objs[g] && s.objs[g].id === 'helmet'); },
    hunted: s => (s.attacks || []).some(a => a.target && s.objs[a.target] && s.objs[a.target].id === 'gutsmack') || inZone(s, 1, 'exhausted', 'gutsmack'),
  };
  const loot = (s, p) => s.players[p].loot;
  T.steps = [
    { id: 'welcome', kind: 'info', modal: true, title: 'Welcome to Greed',
      text: (e, s) => `Greed is a race for loot. You and the AI both start with ${e.cfg.startingLoot}. The first player to end their own turn with ${e.cfg.winLoot} loot wins.`,
      list: (e, s) => [
        `Earn loot: kill monsters in your room for their Rewards, kill enemy Heroes (+${e.cfg.heroKillGain} for you, -${e.cfg.heroDeathLoss} for them), and get +1 every Start Phase.`,
        'Spend loot: cards, Counterattacks and Traps cost loot. Spend it when it earns more back.',
        'Drain them: start your turn with 0 loot and you lose. Hero kills and hits on an empty party\'s Stash drain the other player.'] },
    { id: 'pick', kind: 'do', move: { type: 'choose', id: 'bonnie-big-back' }, title: 'Pick a starting Hero',
      text: 'Every game starts with 1 Hero from your deck in your Party Zone. Take Bonnie Big Back: 5 Attack, 3 Armor, 10 Health.',
      tip: 'Heroes earn your loot: they kill monsters and enemy Heroes. More Heroes in play means more attacks every turn.' },
    { id: 'reveal', kind: 'ui', ui: 'revealdone', title: 'Your first room',
      text: 'Each player has their own Encounter deck. The top card is your room, full of monsters. Lightfist Inn\'s New Encounter (stash the Items from your top 3) waits for your first turn, after you draw.',
      tip: 'Your room is your loot farm: each monster pays its Reward when it dies.' },
    { id: 'mull', kind: 'do', move: { type: 'choose', id: 'keep' }, title: 'Your opening hand',
      text: 'You draw 7. A hand with no Hero must mulligan, and the AI draws 1 extra card for each one. Yours has Rix the Ready, so keep it.',
      tip: 'A Hero in hand matters: only creatures in play can earn loot.' },
    { id: 'table', kind: 'info', point: '.half.top', title: 'The AI went first',
      text: 'The AI is on top, you are at the bottom. It played a second Hero, Beastman. Its monster was still alive, so the End Phase hit Gutsmack for 3.',
      tip: 'Monsters you leave alive hurt your Heroes every End Phase. Clearing your room protects them and pays Rewards.' },
    { id: 'goal', kind: 'info', point: '.race', title: 'The race to 75',
      text: (e, s) => `This bar is the race: you have ${loot(s, 0)}, the AI has ${loot(s, 1)}. Every Reward, Hero kill and card you buy moves it. Tap it any time to see how to win.` },
    { id: 'phases', kind: 'info', point: '.phases', title: 'Turn phases',
      text: 'Each turn runs Start, Draw, Dungeon Update, Pre-Combat, Combat, Reaction, End. Your Start Phase gave you 1 loot and refreshed your Armor (Armor Up).' },
    { id: 'stash', kind: 'choice', title: 'Draw Phase: card or loot?',
      text: 'Before you draw, you may Stash a card from your hand (it waits face up to play later) or Exhaust it for half its cost in loot. Battle Axe: keep it, or cash it in?',
      options: [
        { label: 'Stash Battle Axe', note: 'Keep it for later. Bonnie gets +1 Attack (her Passive).', move: { type: 'draw', mode: 'stash', uid: 'battle-axe' } },
        { label: 'Exhaust it for 1 loot', note: '+1 loot now. The card is gone for good.', move: { type: 'draw', mode: 'exhaust', uid: 'battle-axe' } }],
      tip: 'Early on, cards that grow your party earn back more than they cost. Late in the race, cash in cards you won\'t use.' },
    { id: 'stash2', kind: 'info', point: '[data-plate="0"] [data-zone="stash"]', title: 'The Stash',
      text: (e, s) => P.exhausted(s)
        ? `Battle Axe is gone and you have ${loot(s, 0)} loot. Then Lightfist Inn looked at your top 3 and stashed One-Handed Sword. That gave Bonnie +1 Attack (her Passive): ${atk(e, s, 'bonnie-big-back')} now. Stashing the Axe would have made it ${atk(e, s, 'bonnie-big-back') + 1}.`
        : `Battle Axe waits face up in your Stash. Then Lightfist Inn looked at your top 3 and stashed One-Handed Sword too. Each card stashed on your turn gave Bonnie +1 Attack (her Passive): ${atk(e, s, 'bonnie-big-back')} now.` },
    { id: 'stay', kind: 'do', move: { type: 'dungeon', mode: 'stay' }, title: 'Dungeon Update',
      text: 'Your Mattress Goblin (5 Health, Reward 2 loot) is still alive. Stay and fight. Fleeing flips your next Encounter but costs 3 loot and pays no Rewards.',
      tip: 'Stay when your Heroes can kill what is there: Rewards are free loot. Flee only when a room would cost you more than it pays.' },
    { id: 'hero', kind: 'do', move: { type: 'play', uid: 'rix-the-ready' }, title: 'Pre-Combat: play cards',
      text: 'You may play 1 card of each type per turn, up to 4 Heroes. Heroes are free and draw you a card. Tap Rix the Ready, then Play Hero.',
      tip: 'Get Heroes out early: each one is another attack every turn, and costs no loot.' },
    { id: 'onplay', kind: 'do', move: { type: 'choose', id: 'one-handed-sword' }, title: 'On Play',
      text: 'Rix\'s On Play: Equip (2), so a Gear from your Stash costs 2 less. One-Handed Sword costs 3, so you pay 1 loot for +2 Attack.' },
    { id: 'trap', kind: 'do', move: { type: 'play', uid: 'rusty-bear-trap' }, title: 'Set a Trap',
      text: 'Traps go face down for free, 1 per turn. You pay the cost when you spring one in the AI\'s Reaction Phase. Tap Rusty Bear Trap and set it.',
      tip: 'The AI can\'t see a face-down Trap. Spring it only when it saves you more loot than it costs.' },
    { id: 'attack', kind: 'do', move: { type: 'attack', uid: 'bonnie-big-back', target: 'Mattress Goblin' }, title: 'Attack',
      text: 'Each creature has 1 Main Action per turn, like a Melee attack for its Attack. Tap Bonnie, then the red-ringed Mattress Goblin. Rix just came in, so he waits a turn.',
      tip: 'Mattress Goblin\'s Reward (2 loot) pays in your End Phase, and an empty room deals no End Phase damage.' },
    { id: 'done1', kind: 'do', move: { type: 'doneAttacking' }, point: '.mid-pv', title: 'Combat',
      text: 'Damage doesn\'t land yet: the AI gets a Reaction Phase first. The skull line shows what the End Phase will do. Tap Done attacking.' },
    { id: 'attacked', kind: 'info', when: (e, s) => youAct(e, s) && s.phase === 'reaction', title: 'You\'re under attack',
      text: 'Gutsmack attacks Bonnie and Beastman attacks Rix. In your Reaction Phase you answer first. Then all the damage lands at once.',
      tip: 'The AI is hunting your Heroes: each kill is +2 loot for it and -2 for you.' },
    { id: 'counter', kind: 'do', move: { type: 'counter', uid: 'bonnie-big-back', target: 'gutsmack' }, title: 'Counterattack',
      text: 'Each Hero can Counterattack once: pay 2 loot to hit an attacker back for its Attack. Tap Bonnie, then Gutsmack.',
      tip: (e, s) => `2 loot is worth it when it sets up a kill. Bonnie hits for ${atk(e, s, 'bonnie-big-back')}, enough to break all 5 of Gutsmack's Armor.` },
    { id: 'spring', kind: 'do', move: { type: 'spring', uid: 'rusty-bear-trap' }, point: '[data-plate="0"] .traps', title: 'Spring your Trap',
      text: 'Tap your face-down Trap by your loot and spring it for 3 loot.' },
    { id: 'springt', kind: 'do', move: { type: 'choose', id: 'gutsmack' }, title: 'Rusty Bear Trap',
      text: 'It deals 3 damage to one attacker. Pick Gutsmack.' },
    { id: 'done2', kind: 'do', move: { type: 'doneReacting' }, title: 'Damage lands',
      text: 'Tap Done reacting and watch the Armor badges.' },
    { id: 'armor', kind: 'info', point: '.half.top .unit', title: 'Armor',
      text: (e, s) => `Damage hits Armor first, then Health. Bonnie's 3 Armor took Gutsmack's whole hit, and yours came back at your Start Phase. Gutsmack's Armor stays broken until the AI's turn: ${hp(e, s, 'gutsmack')} Health, no Armor.`,
      tip: 'Armor soaks combat hits and comes back every Start Phase. Encounter damage skips it.' },
    { id: 'draw', kind: 'do', move: { type: 'draw', mode: 'none' }, title: 'Draw',
      text: 'This time, just draw.' },
    { id: 'room', kind: 'do', move: { type: 'choose', id: 'rix-the-ready' }, title: 'A new room',
      text: 'Your room was cleared, so Dungeon Update flipped your next Encounter. Its New Encounter effect Slows a Hero this turn (no Quick Actions). Pick Rix.' },
    { id: 'cost', kind: 'choice', title: 'Spend or save?',
      text: (e, s) => `A card's gold number is its cost in loot (+1 in this build, a test rule). Helmet gives Bonnie +1 Armor for 2 loot. You have ${loot(s, 0)}, and every loot you spend must be earned again on the way to ${e.cfg.winLoot}.`,
      options: [
        { label: 'Equip Helmet (2 loot)', note: 'Bonnie\'s Armor goes from 3 to 4: 1 less damage from every combat turn.', move: { type: 'play', uid: 'helmet', target: 'bonnie-big-back' } },
        { label: 'Save the loot', note: 'Keep 2 loot toward the win. Bonnie stays at 3 Armor.', skip: true }],
      tip: 'Spend when it pays back: Armor that keeps a Hero alive saves the 2 loot a Hero death costs.' },
    { id: 'kill', kind: 'choice', title: 'Attack: hunt or farm?',
      text: (e, s) => `Bonnie and Rix hit for 5 each. Hunt: Bonnie kills Gutsmack (${hp(e, s, 'gutsmack')} Health, no Armor) and Rix kills a Goblin. Farm: both hit the Orc Brute (10 Health, Reward 4) and kill it.`,
      options: [
        { label: 'Hunt: kill Gutsmack', note: 'You +3, the AI -2, and one less Hero attacks you. The Orc Brute lives and hits each of your creatures for 2.', move: { type: 'attack', uid: 'bonnie-big-back', target: 'gutsmack' } },
        { label: 'Farm: kill the Orc Brute', note: 'You +4 and the room only hits for 1. Gutsmack lives and gets its Armor back.', move: { type: 'attack', uid: 'bonnie-big-back', target: 'Orc Brute' } }],
      tip: 'A Hero kill moves the race twice: you gain and they lose. Rewards only move your side, but monsters can\'t hit back.' },
    { id: 'goblin', kind: 'do', title: 'Rix attacks',
      move: s => P.hunted(s) ? { type: 'attack', uid: 'rix-the-ready', target: 'Goblin 1' } : { type: 'attack', uid: 'rix-the-ready', target: 'Orc Brute' },
      text: (e, s) => P.hunted(s)
        ? 'Rix attacks Goblin 1 (3 Health, Reward 1 loot). Rewards pay out in the End Phase.'
        : 'Rix adds his 5 to Bonnie\'s 5: exactly the Orc Brute\'s 10 Health. Rewards pay out in the End Phase.' },
    { id: 'done3', kind: 'do', move: { type: 'doneAttacking' }, point: '.mid-pv', title: 'End Phase',
      text: (e, s) => `Monsters left alive hit you in the End Phase, and Encounter damage skips Armor. ${P.hunted(s) ? 'The Orc Brute is alive, so each of your creatures takes 2.' : 'The Orc Brute will be dead, so each of your creatures takes only 1.'} Tap Done attacking.` },
    { id: 'result', kind: 'info', when: (e, s) => s.turn >= 5 || !!s.winner, point: '.race', title: 'What your choices did',
      text: (e, s) => P.hunted(s)
        ? `Gutsmack died: you +2, the AI -2, and it can't attack you again. Goblin 1 paid 1. The Orc Brute lived and hit each Hero for 2. Farming would have paid 4 but left Gutsmack alive.`
        : `The Orc Brute paid 4 and the room only hit for 1. Gutsmack lived: the AI kept its 2 loot and gets its Armor back. Hunting would have been +3 for you and -2 for the AI.`,
      list: (e, s) => [
        P.exhausted(s) ? 'Draw Phase: you cashed in Battle Axe for 1 loot.' : 'Draw Phase: you kept Battle Axe. It waits in your Stash to equip later.',
        P.helmet(s) ? 'Helmet: you spent 2 loot. Bonnie has 4 Armor when the AI attacks.' : 'Helmet: you saved 2 loot. Bonnie has 3 Armor when the AI attacks.',
        `The race: you ${loot(s, 0)}, the AI ${loot(s, 1)}.`] },
    { id: 'win', kind: 'info', when: (e, s) => s.turn >= 5 || !!s.winner, point: '.race', title: 'How to win',
      text: (e, s) => `End your turn with ${e.cfg.winLoot} loot to win: you need ${Math.max(0, e.cfg.winLoot - loot(s, 0))} more. Or drain the AI: kill its Heroes (-2 each), then hit its Stash (-3 a hit) until it starts a turn with 0. Keep some loot back yourself.` },
    { id: 'end', kind: 'end', when: (e, s) => s.turn >= 5 || !!s.winner, title: 'You know the basics',
      text: 'Next, Lesson 2 shows the other way to win. Or finish this game against the AI. Hold or hover any card to read it. Hints star a good move and say why.' },
  ];
  T.id = 'basics'; T.label = 'Lesson 1'; T.title = 'The basics'; T.minutes = 5;
  T.blurb = 'How to win, the turn phases, attacking, Counterattacks and Traps, in a guided game against the AI.';
  T.learn = ['Both ways to win: race to the loot goal, or drain the other player to 0.', 'What each phase of a turn is for.', 'When to spend loot and when to save it.'];
  makeLesson(T);

  // ---------- any lesson: the step machinery ----------
  // A lesson is { id, label, steps, startOpts(name), aiMove(e, s) } plus these, added by G.makeLesson.
  // A 'do' step's move may be a function of the state, and `repeat(e, s)` keeps the step up
  // after its move while there is more of the same to do. src/lesson-drain.js is Lesson 2.
  function makeLesson(L) {
    L.count = L.steps.length;
    L.index = id => L.steps.findIndex(st => st.id === id);
    L.matches = matches;
    const moveOf = (m, s) => typeof m === 'function' ? m(s) : m;
    // the moves a step allows
    L.moves = function (step, s) {
      if (!step) return [];
      if (step.kind === 'do') return [moveOf(step.move, s)];
      if (step.kind === 'choice') return step.options.filter(o => o.move).map(o => moveOf(o.move, s));
      return [];
    };
    // Is this step on screen now?
    L.showing = function (step, e, s) {
      if (!step) return false;
      if (step.when) return !!step.when(e, s);
      if (step.kind === 'do' || step.kind === 'choice') {
        if (!youAct(e, s)) return false;
        const ms = L.moves(step, s), A = e.legalActions(s);
        return ms.some(m => A.some(a => matches(m, a, s)));
      }
      return youAct(e, s);
    };
    const val = (v, e, s) => typeof v === 'function' ? v(e, s) : v;
    L.text = (step, e, s) => val(step.text, e, s);
    L.tip = (step, e, s) => val(step.tip, e, s) || '';
    L.list = (step, e, s) => val(step.list, e, s) || [];
    // While a lesson step shows, only its move(s) may be made (none for a page you read).
    L.filter = function (step, acts, s) {
      if (!step) return acts;
      const ms = L.moves(step, s);
      return acts.filter(a => ms.some(m => matches(m, a, s)));
    };
    // Which option of a choice step a move is (-1: none).
    L.option = (step, a, s) => !step || step.kind !== 'choice' ? -1 : step.options.findIndex(o => o.move && matches(moveOf(o.move, s), a, s));
    // Steps that don't fit the path you took are passed over.
    function settle(i, e, s) {
      while (e && s && L.steps[i] && L.steps[i].skip && L.steps[i].skip(e, s)) i++;
      return i;
    }
    // After a move: move to the next step if this one was it. e and s1 (the state after the move)
    // let it pass over steps that don't fit what you picked.
    L.after = function (i, a, s0, e, s1) {
      const step = L.steps[i];
      if (!step || !L.moves(step, s0).some(m => matches(m, a, s0))) return i;
      if (step.repeat && step.repeat(e, s1)) return i; // a step made of several moves (attack with each Hero)
      return settle(i + 1, e, s1);
    };
    // Next (an info page), the reveal button, or a choice's option that makes no move.
    L.pass = (i, e, s) => settle(i + 1, e, s);
    return L;
  }
  G.makeLesson = makeLesson;
  G.lessons = G.lessons || {};
  G.lessons.basics = T;
  G.LESSONS = ['basics']; // the menu's order. Later lessons add themselves.
})(globalThis.Greed = globalThis.Greed || {});
