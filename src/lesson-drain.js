// Lesson 2, "Drain them dry": the end of a real game. Jacob played it vs the AI on Nov 29 2026
// (seed 96098), took every hint and won by draining the AI to 0 instead of racing to 75.
// The lesson starts at his turn 17 (G.scenarios.drain, a saved position) and asks one real
// choice: spend 8 loot on Counterattacks to kill the AI's last Hero now, or keep the loot and
// kill it on your own turn. Both paths win; tests/lessons.js plays both and checks the numbers.
// It steers around the open rulings: Fili's Equip (R23) and Worm (R35) never come up, and the
// only moves are draws, Stay, attacks, Counterattacks and the Stash.
(function (G) {
  const L = { id: 'drain', label: 'Lesson 2', title: 'Drain them dry', minutes: 3, AI_NAME: 'AI',
    blurb: 'From a real game: the AI is down to its last Hero. Finish it off, decide whether to go all in, and drain it to 0.',
    learn: ['Win without reaching the loot goal: drain the other player to 0.', 'Kill the last Hero first, then hit the Stash.', 'When going low on loot is safe, and when it isn\'t.'] };
  L.startOpts = name => ({ scenario: 'drain', names: [name || 'You', L.AI_NAME], tutorial: 2 });
  L.rules = G.LESSON_RULES; // the live rules, like Lesson 1 (src/tutorial.js)
  L.VERSION = 2; // Dec 6 2026: live cards (retired Items swapped for 2.8 Gear), live rules

  // the table: your Heroes and the AI's last one (raw ids: there are two Rix the Ready)
  const FILI = 'u2', MYRIX = 'u7', BANSHEE = 'u26', ASHE = 'u4', AIRIX = 'u47', BRUTE = 'u91', FIREBALL = 'u38';
  const HEROES = [FILI, MYRIX, BANSHEE, ASHE];
  const youAct = (e, s) => e.actor(s) === 0 && !s.winner;
  const loot = (s, p) => s.players[p].loot;
  const up = (s, u) => s.players[1].party.includes(u) || s.players[0].party.includes(u);
  const mon = (s, u) => !!s.objs[u] && s.objs[u].kind === 'monster' && !s.objs[u].dead;
  const hp = (e, s, u) => up(s, u) || mon(s, u) ? e.health(s, u) : 0;
  // what a Hero hits for: Attack plus its When Attacking bonus (Fili's +1 per Gear), or its Counterattack bonus
  const hits = (e, s, u, counter) => { const p = e.statParts(s, u); return p.total.attack + ((counter ? p.whenReacting : p.whenAttacking) || 0); };
  // how many Counterattacks, in the coach's order, it takes to get through Rix's Armor and Health
  const COUNTERS = [FILI, MYRIX, BANSHEE, ASHE];
  const countersNeeded = (e, s) => { let left = arm(e, s, AIRIX) + hp(e, s, AIRIX), n = 0; for (const u of COUNTERS) { if (left <= 0) break; left -= hits(e, s, u, true); n++; } return left <= 0 ? n : 0; };
  const arm = (e, s, u) => up(s, u) ? e.armorNow(s, u) : 0;
  // what you picked, read back from the game: the AI's Rix died to your Counterattacks on turn 18
  const allIn = s => (s.counters || []).some(c => c.uid === FILI && c.target === AIRIX)
    || s.log.some(l => l.turn === 18 && l.ev && l.ev.t === 'dies' && l.ev.id === 'rix-the-ready');
  // a step that repeats: the next of these creatures that hasn't acted yet, at one target
  const busy = (s, type, u) => (type === 'counter' ? s.counters : s.attacks || []).some(a => a.uid === u);
  const nextOf = (list, type, target) => s => {
    const u = list.find(x => s.players[0].party.includes(x) && !busy(s, type, x));
    return { type, uid: u || 'u0', target };
  };
  const more = (list, type, target) => (e, s) => {
    const m = nextOf(list, type, target)(s);
    return e.legalActions(s).some(a => L.matches(m, a, s));
  };
  // Counterattack damage declared on the AI's Rix so far
  const countered = (e, s) => (s.counters || []).filter(c => c.target === AIRIX).reduce((n, c) => n + hits(e, s, c.uid, true), 0);
  const stashHits = s => (s.attacks || []).filter(a => a.target === 'stash').length;

  // ---------- the AI: what it really did on turn 18, then the normal AI ----------
  L.aiMove = function (e, s) {
    if (s.winner || s.turn > 18) return null;
    const A = e.legalActions(s);
    const f = m => A.find(a => L.matches(m, a, s)) || null;
    if (s.pending) return s.pending.handler === 'reviveHero' ? f({ type: 'choose', id: AIRIX }) : null;
    if (s.phase === 'reaction') return f({ type: 'doneReacting' });
    if (s.turn === 18) {
      if (s.phase === 'draw') return f({ type: 'draw', mode: 'none' });
      if (s.phase === 'dungeon') return f({ type: 'dungeon', mode: 'stay' });
      if (s.phase === 'precombat' || s.phase === 'combat') return f({ type: 'attack', uid: AIRIX, target: 'u39' }) || f({ type: 'doneAttacking' }) || f({ type: 'endTurn' });
    }
    return null;
  };

  L.steps = [
    { id: 'intro', kind: 'info', modal: true, title: 'Lesson 2: Drain them dry',
      text: (e, s) => `Turn 17 of a real game (Jacob vs the AI, Nov 29 2026, with today's cards). He took every hint and won by draining the AI, not by racing. You play his side. You have ${loot(s, 0)} loot, the AI has ${loot(s, 1)}, and ${e.cfg.winLoot} is a long way off.`,
      list: e => [
        'Drain: whoever starts their turn with 0 loot loses.',
        `Hero kills: the owner loses ${e.cfg.heroDeathLoss}, the killer gains ${e.cfg.heroKillGain}.`,
        `The Stash: once a party has no Heroes, each hit on its Stash takes ${e.cfg.stashHitLoss} loot.`,
        `Last stand: once a game, a player may pay ${e.cfg.reviveCost} to save their last Hero at half Health.`] },
    { id: 'look', kind: 'info', point: '.half.top', title: 'One Hero left',
      text: (e, s) => `The AI (top) is down to one Hero: Rix the Ready, ${hp(e, s, AIRIX)} Health and no Armor. You have 4 Heroes and a Zombie. Kill its last Hero and the AI has nothing left to attack with.`,
      tip: 'A party with no Heroes earns no loot and can\'t hurt you. That\'s when a drain starts.' },
    { id: 'exhaust', kind: 'do', move: { type: 'draw', mode: 'exhaust', uid: FIREBALL }, title: 'Draw Phase: cash in',
      text: (e, s) => `Fireball needs a Wizard to cast it, and you have none. Exhaust it for ${e.api.exhaustValue(s, FIREBALL)} loot before you draw.`,
      tip: 'Close to 0, every loot counts. Cash in cards you can\'t use.' },
    { id: 'stay', kind: 'do', move: { type: 'dungeon', mode: 'stay' }, title: 'Dungeon Update',
      text: (e, s) => `Stay. The Orc Brute (${hp(e, s, BRUTE)} Health, Reward 4 loot) is still in your room, and your Heroes can kill it this turn.` },
    { id: 'kill', kind: 'do', move: { type: 'attack', uid: FILI, target: AIRIX }, point: '.half.top', title: 'Kill the last Hero',
      text: (e, s) => `Fili Fireforge hits for ${hits(e, s, FILI)} (his Iron Helmet adds 1 When Attacking), enough for the AI's Rix (${hp(e, s, AIRIX)} Health, no Armor). Tap Fili, then the AI's Rix the Ready at the top.`,
      tip: 'A Hero kill moves the race twice: you gain 2 and they lose 2.' },
    { id: 'farm', kind: 'do', move: nextOf([MYRIX, BANSHEE, ASHE], 'attack', BRUTE), repeat: more([MYRIX, BANSHEE, ASHE], 'attack', BRUTE), title: 'Farm with the rest',
      text: (e, s) => `Your Rix the Ready, Banshee and Ashe hit for ${hits(e, s, MYRIX)} each: ${[MYRIX, BANSHEE, ASHE].reduce((n, u) => n + hits(e, s, u), 0)}, enough for the Orc Brute's ${hp(e, s, BRUTE)} Health and its Reward of 4. Attack it with all three.`,
      tip: 'Put just enough on the kill, and the rest on Rewards.' },
    { id: 'done1', kind: 'do', move: { type: 'doneAttacking' }, point: '.mid-pv', title: 'Combat',
      text: 'Leave the Zombie home and tap Done attacking. Damage lands after the AI\'s Reaction Phase.' },
    { id: 'laststand', kind: 'info', when: (e, s) => youAct(e, s) && s.turn === 18 && s.phase === 'reaction', point: '.half.top .unit', title: 'Last stand',
      text: (e, s) => `Rix died, but the AI paid ${e.cfg.reviveCost} for its Last stand. He came back at half Health, so his death cost it nothing and paid you nothing. It can't do that again. The Orc Brute paid you 4: you have ${loot(s, 0)}, the AI has ${loot(s, 1)}.`,
      tip: 'Now the AI\'s Rix attacks your Zombie, and you get to answer.' },
    { id: 'allin', kind: 'choice', title: 'All in, or keep your loot?',
      text: (e, s) => `Rix has ${arm(e, s, AIRIX)} Armor and ${hp(e, s, AIRIX)} Health: ${arm(e, s, AIRIX) + hp(e, s, AIRIX)} to get through. Each of your Heroes can Counterattack him for ${hits(e, s, MYRIX, true)}, at ${e.cfg.counterattackCost} loot each. It takes ${countersNeeded(e, s)} to kill him now. You have ${loot(s, 0)} loot.`,
      options: [
        { label: 'All in: 3 Counterattacks', note: 'Pay 6 and drop to 5 loot. Rix dies now, and the AI has no Heroes and no Last stand left.', move: { type: 'counter', uid: FILI, target: AIRIX } },
        { label: 'Keep your loot', note: 'Stay at 11. Rix lives until your turn, then your 4 Heroes kill him for free.', move: { type: 'doneReacting' } }],
      tip: 'Loot only wins at the end. Going low is safe when nothing on their side can hit you back.' },
    { id: 'counters', kind: 'do', skip: (e, s) => !allIn(s), move: nextOf([MYRIX, BANSHEE, ASHE], 'counter', AIRIX), title: 'All in',
      repeat: (e, s) => countered(e, s) < arm(e, s, AIRIX) + hp(e, s, AIRIX) && more([MYRIX, BANSHEE, ASHE], 'counter', AIRIX)(e, s),
      text: (e, s) => { const n = countersNeeded(e, s) - (s.counters || []).filter(c => c.target === AIRIX).length; return `Fili is in. ${n} more to kill him: tap another of your Heroes, then the AI's Rix.`; } },
    { id: 'done2', kind: 'do', skip: (e, s) => !allIn(s) || s.phase !== 'reaction', move: { type: 'doneReacting' }, title: 'Damage lands',
      text: (e, s) => `Tap Done reacting. ${countered(e, s)} damage meets Rix's ${arm(e, s, AIRIX)} Armor and ${hp(e, s, AIRIX)} Health.` },
    { id: 'after', kind: 'info', when: (e, s) => youAct(e, s) && s.turn >= 19, point: '.race', title: 'Your turn',
      text: (e, s) => allIn(s)
        ? `Rix died: the AI lost 2 and you gained 2. Your Zombie died too (-1). You have ${loot(s, 0)}, which is low, but the AI has no Heroes to hit you with. It has ${loot(s, 1)}, and its Stash is open.`
        : `You kept your loot: ${loot(s, 0)}. Your Zombie died (-1). The AI's Rix is up with ${arm(e, s, AIRIX)} Armor and ${hp(e, s, AIRIX)} Health, and your 4 Heroes hit for 3 or more each. That's enough to kill him this turn for free.` },
    { id: 'draw', kind: 'do', move: { type: 'draw', mode: 'none' }, title: 'Draw',
      text: 'Just draw. Your room is clear, so a new Encounter flips.' },
    { id: 'hunt', kind: 'do', skip: (e, s) => allIn(s), move: nextOf(HEROES, 'attack', AIRIX), repeat: more(HEROES, 'attack', AIRIX), point: '.half.top', title: 'Kill Rix on your turn',
      text: 'Attack the AI\'s Rix with all four Heroes. This costs no loot. The AI may Counterattack once, but he still dies.',
      tip: 'Attacking on your turn is free. Counterattacks cost 2 each but hit right away.' },
    { id: 'done3', kind: 'do', skip: (e, s) => allIn(s), move: { type: 'doneAttacking' }, point: '.mid-pv', title: 'Combat',
      text: 'Tap Done attacking.' },
    { id: 'open', kind: 'info', skip: (e, s) => allIn(s), when: (e, s) => youAct(e, s) && s.turn >= 21, point: '.race', title: 'Its Stash is open',
      text: (e, s) => `Rix died: the AI lost 2 and you gained 2. It has no Heroes and no Last stand left. You have ${loot(s, 0)}, the AI has ${loot(s, 1)}.` },
    { id: 'draw2', kind: 'do', skip: (e, s) => allIn(s), move: { type: 'draw', mode: 'none' }, title: 'Draw',
      text: 'Just draw.' },
    { id: 'stay2', kind: 'do', skip: (e, s) => allIn(s), move: { type: 'dungeon', mode: 'stay' }, title: 'Dungeon Update',
      text: 'Stay. Fleeing costs 3 loot, and your Heroes have a better target than the room this turn.' },
    { id: 'stash', kind: 'do', move: nextOf(HEROES, 'attack', 'stash'), point: '[data-plate="1"] [data-zone="stash"]', title: 'Hit the Stash',
      repeat: (e, s) => stashHits(s) * e.cfg.stashHitLoss < loot(s, 1) && more(HEROES, 'attack', 'stash')(e, s),
      text: (e, s) => `The AI has no Heroes, so each hit on its Stash takes ${e.cfg.stashHitLoss} loot. It has ${loot(s, 1)}. Tap a Hero, then the AI's Stash, until the hits cover it all.`,
      tip: 'Stash hits only work on an empty party. Kill the Heroes first, then drain.' },
    { id: 'done4', kind: 'do', move: { type: 'doneAttacking' }, point: '.mid-pv', title: 'Drained',
      text: 'Tap Done attacking. The AI will start its next turn with 0 loot, and that\'s the game.' },
    { id: 'result', kind: 'info', when: (e, s) => !!s.winner, point: '.race', title: 'What your choice did',
      text: (e, s) => allIn(s)
        ? `You won as the AI's turn ${s.turn} began, with ${loot(s, 0)} loot. All in dropped you to 5, but Rix died a turn sooner and a party with no Heroes never hit back. Keeping your loot also wins here, 2 turns later with more left over.`
        : `You won as the AI's turn ${s.turn} began, with ${loot(s, 0)} loot. Keeping your loot was safe and still won. All in drops you to 5 but wins 2 turns sooner: Rix dies at once and the Stash opens on turn 19.`,
      list: e => [
        `Kill Heroes first: each kill is a ${e.cfg.heroKillGain + e.cfg.heroDeathLoss} loot swing, and a party with no Heroes can't earn or hurt you.`,
        `Then hit the Stash: ${e.cfg.stashHitLoss} loot a hit.`,
        'Go low only when they can\'t punish it.'] },
    { id: 'end', kind: 'end', when: (e, s) => !!s.winner || s.turn >= 24, title: 'You can drain a game',
      text: 'Watch the race bar in your own games. When the other side is short on loot and Heroes, kill the Heroes, then hit the Stash. Next, Lesson 3 is about Gear.' },
  ];
  G.makeLesson(L);
  G.lessons = G.lessons || {};
  G.lessons.drain = L;
  G.LESSONS = (G.LESSONS || ['basics']).concat(['drain']);

  // ---------- the position: Jacob's game at the start of his turn 17 ----------
  G.scenarios = G.scenarios || {};
  G.scenarios.drain = { intro: 'Lesson 2 starts at turn 17 of a real game (Jacob vs the AI, Nov 29 2026, seed 96098).', state:
{"v":1,"rulesVersion":"2.9","seed":96098,"rng":3632922524,"turn":17,"active":0,"phase":"draw","step":0,"pending":null,"winner":null,"winReason":"","nextUid":92,"objs":{"u1":{"uid":"u1","kind":"card","id":"banshee-of-lady-rose","owner":0},"u2":{"uid":"u2","kind":"card","id":"fili-fireforge","owner":0,"damage":7,"armorDmg":0,"conds":[],"mods":[],"gear":["u27"],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":1},"u3":{"uid":"u3","kind":"card","id":"bonnie-big-back","owner":0,"damage":12,"armorDmg":3,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":0,"killer":1},"u4":{"uid":"u4","kind":"card","id":"ashe-nightshade","owner":0,"damage":6,"armorDmg":0,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":5},"u5":{"uid":"u5","kind":"card","id":"gladiator","owner":0},"u6":{"uid":"u6","kind":"card","id":"knife","owner":0},"u7":{"uid":"u7","kind":"card","id":"rix-the-ready","owner":0,"damage":5,"armorDmg":0,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":3},"u8":{"uid":"u8","kind":"card","id":"blackguard","owner":0},"u9":{"uid":"u9","kind":"card","id":"knife","owner":0},"u10":{"uid":"u10","kind":"card","id":"leather-armor","owner":0},"u11":{"uid":"u11","kind":"card","id":"lynx-medic","owner":0,"damage":4,"armorDmg":0,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":5,"killer":1},"u12":{"uid":"u12","kind":"card","id":"smithing-hammer","owner":0},"u13":{"uid":"u13","kind":"card","id":"knife","owner":0},"u14":{"uid":"u14","kind":"card","id":"steel-shield","owner":0},"u15":{"uid":"u15","kind":"card","id":"rondel","owner":0},"u16":{"uid":"u16","kind":"card","id":"short-sword","owner":0},"u17":{"uid":"u17","kind":"card","id":"ring-armor","owner":0},"u18":{"uid":"u18","kind":"card","id":"whip","owner":0},"u19":{"uid":"u19","kind":"card","id":"blackguard","owner":0},"u20":{"uid":"u20","kind":"card","id":"defender","owner":0},"u21":{"uid":"u21","kind":"card","id":"ring-armor","owner":0},"u22":{"uid":"u22","kind":"card","id":"old-tombtongue","owner":0},"u23":{"uid":"u23","kind":"card","id":"old-tombtongue","owner":0},"u24":{"uid":"u24","kind":"card","id":"bonnie-big-back","owner":0},"u25":{"uid":"u25","kind":"card","id":"lynx-medic","owner":0,"damage":7,"armorDmg":0,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":15,"killer":1},"u26":{"uid":"u26","kind":"card","id":"banshee-of-lady-rose","owner":0,"damage":6,"armorDmg":0,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":5},"u27":{"uid":"u27","kind":"card","id":"iron-helmet","owner":0,"attachedTo":"u2"},"u28":{"uid":"u28","kind":"card","id":"blackguard","owner":0},"u29":{"uid":"u29","kind":"card","id":"morwen","owner":0},"u30":{"uid":"u30","kind":"card","id":"knife","owner":0},"u31":{"uid":"u31","kind":"card","id":"undead-hunter","owner":0},"u32":{"uid":"u32","kind":"card","id":"werebat","owner":0},"u33":{"uid":"u33","kind":"card","id":"old-tombtongue","owner":0},"u34":{"uid":"u34","kind":"card","id":"knife","owner":0},"u35":{"uid":"u35","kind":"card","id":"ashe-nightshade","owner":0},"u36":{"uid":"u36","kind":"card","id":"heal","owner":0},"u37":{"uid":"u37","kind":"card","id":"leather-armor","owner":0},"u38":{"uid":"u38","kind":"card","id":"fireball","owner":0},"u39":{"uid":"u39","kind":"card","id":"zombie","owner":0,"damage":2,"armorDmg":0,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":15},"u40":{"uid":"u40","kind":"card","id":"giant-spider","owner":0},"u41":{"uid":"u41","kind":"card","id":"phoenix","owner":1},"u42":{"uid":"u42","kind":"card","id":"bonnie-big-back","owner":1},"u43":{"uid":"u43","kind":"card","id":"luva-lightfist","owner":1,"damage":11,"armorDmg":3,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":4,"killer":0},"u44":{"uid":"u44","kind":"card","id":"zed-the-ripper","owner":1,"damage":11,"armorDmg":3,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":0,"killer":0},"u45":{"uid":"u45","kind":"card","id":"footmen","owner":1},"u46":{"uid":"u46","kind":"card","id":"whip","owner":1},"u47":{"uid":"u47","kind":"card","id":"rix-the-ready","owner":1,"damage":7,"armorDmg":3,"conds":[{"name":"Charmed","until":{"at":"end","turn":18}}],"mods":[],"gear":["u53"],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":14},"u48":{"uid":"u48","kind":"card","id":"fili-fireforge","owner":1},"u49":{"uid":"u49","kind":"card","id":"fili-fireforge","owner":1},"u50":{"uid":"u50","kind":"card","id":"battle-axe","owner":1},"u51":{"uid":"u51","kind":"card","id":"battle-axe","owner":1},"u52":{"uid":"u52","kind":"card","id":"ashe-nightshade","owner":1},"u53":{"uid":"u53","kind":"card","id":"battle-axe","owner":1,"attachedTo":"u47"},"u54":{"uid":"u54","kind":"card","id":"giant-spider","owner":1},"u55":{"uid":"u55","kind":"card","id":"heal","owner":1},"u56":{"uid":"u56","kind":"card","id":"berserker","owner":1},"u57":{"uid":"u57","kind":"card","id":"stalker","owner":1},"u58":{"uid":"u58","kind":"card","id":"hide-armor","owner":1},"u59":{"uid":"u59","kind":"card","id":"iron-helmet","owner":1},"u60":{"uid":"u60","kind":"card","id":"wooden-shield","owner":1},"u61":{"uid":"u61","kind":"card","id":"hidden-spike","owner":1},"u62":{"uid":"u62","kind":"card","id":"giant-spider","owner":1},"u63":{"uid":"u63","kind":"card","id":"knife","owner":1},"u64":{"uid":"u64","kind":"card","id":"phoenix","owner":1},"u65":{"uid":"u65","kind":"card","id":"crossbow","owner":1},"u66":{"uid":"u66","kind":"card","id":"lizardman","owner":1,"damage":10,"armorDmg":3,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":2,"killer":0},"u67":{"uid":"u67","kind":"card","id":"steel-shield","owner":1},"u68":{"uid":"u68","kind":"card","id":"iron-helmet","owner":1},"u69":{"uid":"u69","kind":"card","id":"hidden-spike","owner":1},"u70":{"uid":"u70","kind":"card","id":"wooden-shield","owner":1},"u71":{"uid":"u71","kind":"card","id":"ashe-nightshade","owner":1,"damage":10,"armorDmg":3,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":4,"killer":0},"u72":{"uid":"u72","kind":"card","id":"stalker","owner":1},"u73":{"uid":"u73","kind":"card","id":"leather-armor","owner":1},"u74":{"uid":"u74","kind":"card","id":"lizardman","owner":1,"damage":12,"armorDmg":3,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":10,"killer":0},"u75":{"uid":"u75","kind":"card","id":"knife","owner":1},"u76":{"uid":"u76","kind":"card","id":"runecaster","owner":1},"u77":{"uid":"u77","kind":"card","id":"zombie","owner":1,"damage":3,"armorDmg":0,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":2,"killer":0},"u78":{"uid":"u78","kind":"card","id":"knife","owner":1},"u79":{"uid":"u79","kind":"card","id":"worm-the-avarice","owner":1},"u80":{"uid":"u80","kind":"card","id":"werebat","owner":1,"damage":6,"armorDmg":2,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":12,"killer":0},"u86":{"uid":"u86","kind":"monster","owner":1,"enc":"enc-lillith-the-succubus","name":"Succubus","base":"Succubus","maxHealth":30,"reward":12,"damage":16},"u89":{"uid":"u89","kind":"monster","owner":0,"enc":"enc-ambush-at-the-inn","name":"Goblin 1","base":"Goblin","maxHealth":3,"reward":1,"damage":3,"killer":0,"diedTurn":15,"dead":true,"rewardTo":0},"u90":{"uid":"u90","kind":"monster","owner":0,"enc":"enc-ambush-at-the-inn","name":"Goblin 2","base":"Goblin","maxHealth":3,"reward":1,"damage":3,"killer":0,"diedTurn":15,"dead":true,"rewardTo":0},"u91":{"uid":"u91","kind":"monster","owner":0,"enc":"enc-ambush-at-the-inn","name":"Orc Brute","base":"Orc Brute","maxHealth":10,"reward":4,"damage":3}},"players":[{"name":"Jacob","loot":5,"deck":["u29","u34","u33","u30","u20","u10","u17","u21","u24","u35","u40","u14","u8","u22","u15","u9","u28","u23","u13","u6"],"hand":["u38","u12","u32","u1"],"stash":["u36","u11","u16","u37","u25"],"exhausted":["u31","u18","u3","u5","u19"],"party":["u2","u7","u26","u4","u39"],"traps":[],"encDeck":["enc-oozing-hallway","enc-the-loot-goblin","enc-the-dark-gates","enc-slave-pens","enc-watch-house-on-fire","enc-zayvrot-the-red-death"],"encounter":{"id":"enc-ambush-at-the-inn","monsters":["u89","u90","u91"],"noFlee":false,"newPending":false},"ch1":"enc-fireforge-tavern","heroesReward":false,"deckList":{"start":["banshee-of-lady-rose","fili-fireforge","bonnie-big-back","ashe-nightshade"],"main":["gladiator","knife","rix-the-ready","blackguard","knife","leather-armor","lynx-medic","smithing-hammer","knife","steel-shield","rondel","short-sword","ring-armor","whip","blackguard","defender","ring-armor","old-tombtongue","old-tombtongue","bonnie-big-back","lynx-medic","banshee-of-lady-rose","iron-helmet","blackguard","morwen","knife","undead-hunter","werebat","old-tombtongue","knife","ashe-nightshade","heal","leather-armor","fireball","zombie","giant-spider"],"ch1":"enc-fireforge-tavern","mids":["enc-the-dark-gates","enc-ambush-at-the-inn","enc-bellowing-pit","enc-oozing-hallway","enc-local-graveyard","enc-slave-pens","enc-the-loot-goblin","enc-watch-house-on-fire"],"boss":"enc-zayvrot-the-red-death"},"startPicks":0},{"name":"AI","loot":8,"deck":["u62","u69","u49","u42","u51","u64","u56","u76","u52","u78","u59","u48","u79","u54","u41","u63","u75","u57"],"hand":["u67","u46","u45","u70","u60","u58","u61"],"stash":["u77","u50"],"exhausted":["u73","u72","u65","u44","u68","u66","u71","u43","u80","u74","u55"],"party":["u47"],"traps":[],"encDeck":["enc-bellowing-pit","enc-slave-pens","enc-ritual-chamber","enc-den-of-scattered-bones","enc-oozing-hallway","enc-madman-s-pathway","enc-watch-house-on-fire","enc-zayvrot-the-red-death"],"encounter":{"id":"enc-lillith-the-succubus","monsters":["u86"],"noFlee":false,"newPending":false},"ch1":"enc-fireforge-tavern","heroesReward":false,"deckList":{"start":["phoenix","bonnie-big-back","luva-lightfist","zed-the-ripper"],"main":["footmen","whip","rix-the-ready","fili-fireforge","fili-fireforge","battle-axe","battle-axe","ashe-nightshade","battle-axe","giant-spider","heal","berserker","stalker","hide-armor","iron-helmet","wooden-shield","hidden-spike","giant-spider","knife","phoenix","crossbow","lizardman","steel-shield","iron-helmet","hidden-spike","wooden-shield","ashe-nightshade","stalker","leather-armor","lizardman","knife","runecaster","zombie","knife","worm-the-avarice","werebat"],"ch1":"enc-fireforge-tavern","mids":["enc-oozing-hallway","enc-bellowing-pit","enc-lillith-the-succubus","enc-slave-pens","enc-watch-house-on-fire","enc-madman-s-pathway","enc-ritual-chamber","enc-den-of-scattered-bones"],"boss":"enc-zayvrot-the-red-death"},"startPicks":0}],"attacks":[],"counters":[],"flags":{"played":{},"attackedOpp":false,"trapsPlaced":0,"springs":0},"forced":[],"log":[],"setup":{"picks":true,"stacked":false,"flipped":true,"mull":[0,0],"kept":[true,true]},"first":0,"spellHits":[],"trapHits":[]} };
})(globalThis.Greed = globalThis.Greed || {});
