// Lesson 3, "Gear up" (DRAFT for Jacob's approval, Dec 6 2026): Gear after Mitch's big item patch (rules 2.8).
// A made-up turn 10 position (src/lesson-gear.js builds nothing at run time: the state below was laid out
// by a script from a stacked game). It teaches the 4 Gear slots (a new Weapon pushes the old one to your
// Stash), Morning Star's bonus against Armor, that Gear equipped from your Stash doesn't use up your
// 1 Item a turn, and Guard. One real choice: spend 3 loot on Steel Shield to protect Rix, or save it.
// It steers around the open rulings: no Fili (R23), Worm (R35), older Heroes' Actions (R11), Neutral
// Heroes (R37) or positive conditions (R07). tests/lessons.js plays both paths at every AI level.
(function (G) {
  const L = { id: 'gear', label: 'Lesson 3', title: 'Gear up (draft)', minutes: 4, AI_NAME: 'AI', VERSION: 1, draft: true,
    blurb: 'Weapons, Armor and Shields: the 4 Gear slots, equipping from your Stash, and Guard, in one fight for a Hero kill.',
    learn: ['Each Hero wears 1 Weapon, 1 Armor, 1 Shield and 1 Trinket.', 'Gear from your Stash doesn\'t use up your 1 Item a turn.', 'When Armor and Guard pay back: keeping a Hero alive.'] };
  L.startOpts = name => ({ scenario: 'gear', names: [name || 'You', L.AI_NAME], tutorial: 3 });
  L.rules = G.LESSON_RULES; // the live rules, like Lessons 1 and 2

  const BONNIE = 'u1', youAct = (e, s) => e.actor(s) === 0 && !s.winner;
  const loot = (s, p) => s.players[p].loot;
  const unit = (s, p, id) => s.players[p].party.find(u => s.objs[u] && s.objs[u].id === id);
  const hp = (e, s, p, id) => { const u = unit(s, p, id); return u ? e.health(s, u) : 0; };
  const arm = (e, s, p, id) => { const u = unit(s, p, id); return u ? e.armorNow(s, u) : 0; };
  const atk = (e, s, p, id) => { const u = unit(s, p, id); return u ? e.stats(s, u).attack : 0; };
  const has = (s, p, hero, gear) => { const u = unit(s, p, hero); return !!u && (s.objs[u].gear || []).some(g => s.objs[g] && s.objs[g].id === gear); };
  const cost = (e, s, id) => { const P = s.players[0], u = [...P.hand, ...P.stash].find(x => s.objs[x].id === id); return u ? e.listCost(s, u) : 0; };
  // what you picked, read back from the game
  const shield = s => has(s, 0, 'bonnie-big-back', 'steel-shield');
  const rixLived = s => !!unit(s, 0, 'rix-the-ready');

  // ---------- the AI: on turn 11 Beastman goes for your weak Rix, then the normal AI ----------
  L.aiMove = function (e, s) {
    if (s.winner || s.turn > 11) return null;
    const A = e.legalActions(s);
    const f = m => A.find(a => L.matches(m, a, s)) || null;
    if (s.pending) return null;
    if (s.phase === 'reaction') return f({ type: 'doneReacting' }); // the AI never reacts in the lesson
    if (s.turn === 11) {
      if (s.phase === 'draw') return f({ type: 'draw', mode: 'none' });
      if (s.phase === 'dungeon') return f({ type: 'dungeon', mode: 'stay' });
      if (s.phase === 'precombat' || s.phase === 'combat') return f({ type: 'attack', uid: 'beastman', target: 'rix-the-ready' }) || f({ type: 'doneAttacking' }) || f({ type: 'endTurn' });
    }
    return null;
  };

  L.steps = [
    { id: 'intro', kind: 'info', modal: true, title: 'Lesson 3: Gear up',
      text: (e, s) => `Turn 10. Gear is how Heroes grow: Weapons hit harder, Armor and Shields soak hits. You have ${loot(s, 0)} loot, the AI has ${loot(s, 1)}. This turn there's a Hero kill on offer.`,
      list: () => [
        'Slots: each Hero wears 1 Weapon, 1 Armor, 1 Shield and 1 Trinket. A new one in a full slot sends the old one to your Stash.',
        'From your hand: 1 Item a turn, using the action printed on it (Free, Quick or Main).',
        'From your Stash: Gear with a Stash Action can be equipped from there too, and that doesn\'t count toward your 1 Item.',
        'Gear stays on until its Hero dies. Then it\'s Exhausted with it.'] },
    { id: 'look', kind: 'info', point: '.half.top', title: 'The table',
      text: (e, s) => `The AI has Gutsmack (${hp(e, s, 1, 'gutsmack')} Health, ${arm(e, s, 1, 'gutsmack')} Armor) and Beastman (${atk(e, s, 1, 'beastman')} Attack with his Short Sword). Your Rix the Ready is down to ${hp(e, s, 0, 'rix-the-ready')} Health. Rix holds a Knife, Bonnie holds nothing.`,
      tip: 'A Hero kill is a 4 loot swing. Gear decides who gets it.' },
    { id: 'draw', kind: 'do', move: { type: 'draw', mode: 'stash', uid: 'iron-helmet' }, title: 'Draw Phase',
      text: 'Stash Iron Helmet before you draw. It waits in your Stash to equip later, and Bonnie gets +1 Attack (her Passive).' },
    { id: 'stay', kind: 'do', move: { type: 'dungeon', mode: 'stay' }, title: 'Dungeon Update',
      text: 'One Zombie is left in your room (5 Health). Stay: fleeing costs 3 loot, and your Heroes have a bigger target this turn.' },
    { id: 'weapon', kind: 'do', move: { type: 'play', uid: 'morning-star', target: 'rix-the-ready' }, title: 'Weapon slot',
      text: (e, s) => `Equip Morning Star on Rix (${cost(e, s, 'morning-star')} loot, a Free Action): +2 Attack, or +4 if his target has Armor when he attacks. Rix already holds a Knife, and a Hero has 1 Weapon slot.`,
      tip: 'Morning Star is made for hitting Heroes, whose Armor is back every turn.' },
    { id: 'swap', kind: 'info', point: '[data-plate="0"] [data-zone="stash"]', title: 'The old Weapon',
      text: (e, s) => `The Knife went back to your Stash, not to the Exhausted pile. That stash gave Bonnie +1 more: she hits for ${atk(e, s, 0, 'bonnie-big-back')} now. The Knife can go back on a Hero later, for 1 less (Equip (1)).` },
    { id: 'shield', kind: 'choice', title: 'Guard Rix?',
      text: (e, s) => `Rix has ${hp(e, s, 0, 'rix-the-ready')} Health and ${arm(e, s, 0, 'rix-the-ready')} Armor. Beastman hits for ${atk(e, s, 1, 'beastman')}. You've played your 1 Item from hand, but Steel Shield is in your Stash, and Stash plays don't count. You have ${loot(s, 0)} loot.`,
      options: [
        { label: 'Steel Shield (3 loot)', note: 'Bonnie gets +2 Armor and Guard 2: she can take a hit meant for Rix, 2 less.', move: { type: 'stashPlay', uid: 'steel-shield', target: 'bonnie-big-back' } },
        { label: 'Save the loot', note: 'Keep 3 loot toward the win. Rix will have to take Beastman\'s hit himself.', skip: true }],
      tip: 'Gear on defense pays back when it keeps a Hero alive: a death costs 2, gives them 2, and takes its Gear.' },
    { id: 'rix', kind: 'do', move: { type: 'attack', uid: 'rix-the-ready', target: 'gutsmack' }, point: '.half.top', title: 'Attack with Rix',
      text: (e, s) => `Gutsmack has ${arm(e, s, 1, 'gutsmack')} Armor, so Morning Star gives +4: Rix hits for ${atk(e, s, 0, 'rix-the-ready') + 2}. Tap Rix, then Gutsmack.` },
    { id: 'bonnie', kind: 'do', move: { type: 'attack', uid: BONNIE, target: 'gutsmack' }, point: '.half.top', title: 'Attack with Bonnie',
      text: (e, s) => `Bonnie adds ${atk(e, s, 0, 'bonnie-big-back')}: ${atk(e, s, 0, 'rix-the-ready') + 2 + atk(e, s, 0, 'bonnie-big-back')} in all, through Gutsmack's ${arm(e, s, 1, 'gutsmack')} Armor and ${hp(e, s, 1, 'gutsmack')} Health. With the Knife, Rix would hit for 4 and Gutsmack would live.`,
      tip: 'Count Armor plus Health before you commit. Damage lands all at once, after the Reaction Phase.' },
    { id: 'done1', kind: 'do', move: { type: 'doneAttacking' }, point: '.mid-pv', title: 'Combat',
      text: 'Tap Done attacking.' },
    { id: 'guard', kind: 'do', skip: (e, s) => !shield(s), when: (e, s) => youAct(e, s) && s.turn === 11 && s.phase === 'reaction',
      move: { type: 'cardReaction', mode: 'gearguard', uid: BONNIE }, title: 'Guard',
      text: (e, s) => `Gutsmack died on your turn: you +2, the AI -2. Now Beastman attacks Rix for ${atk(e, s, 1, 'beastman')}. Tap Guard 2 (Steel Shield): Bonnie takes ${atk(e, s, 1, 'beastman') - 2} instead, on her ${arm(e, s, 0, 'bonnie-big-back')} Armor and ${hp(e, s, 0, 'bonnie-big-back')} Health.`,
      tip: 'Your Zombie hit Bonnie\'s Armor in your End Phase, and it only comes back at your Armor Up. She can still take it. Rix can\'t.' },
    { id: 'noguard', kind: 'info', skip: (e, s) => shield(s), when: (e, s) => youAct(e, s) && s.turn === 11 && s.phase === 'reaction', title: 'Rix is open',
      text: (e, s) => `Gutsmack died on your turn: you +2, the AI -2. Now Beastman attacks Rix for ${atk(e, s, 1, 'beastman')}: ${arm(e, s, 0, 'rix-the-ready')} Armor and ${hp(e, s, 0, 'rix-the-ready')} Health. Nothing can take the hit for him.`,
      tip: 'A Counterattack would hit Beastman back, but it can\'t save Rix.' },
    { id: 'done2', kind: 'do', when: (e, s) => youAct(e, s) && s.turn === 11 && s.phase === 'reaction', move: { type: 'doneReacting' }, title: 'Damage lands',
      text: 'Tap Done reacting.' },
    { id: 'result', kind: 'info', when: (e, s) => (youAct(e, s) && s.turn >= 12) || !!s.winner, point: '.race', title: 'What your choice did',
      text: (e, s) => rixLived(s)
        ? `Bonnie's Guard took Beastman's hit, 2 less. Rix lived and keeps his Morning Star for next turn. You have ${loot(s, 0)}, the AI has ${loot(s, 1)}.`
        : `Rix died: you -2, the AI +2, and his Morning Star was Exhausted with him. Steel Shield would have cost 3 and saved all that. You have ${loot(s, 0)}, the AI has ${loot(s, 1)}.`,
      list: () => [
        'Weapons: more damage every turn. Morning Star loves Armor.',
        'Armor and Shields: they pay back when they keep a Hero, and its Gear, alive.',
        'Your Stash: a second hand for Gear that doesn\'t use up your 1 Item a turn.'] },
    { id: 'end', kind: 'end', when: (e, s) => (youAct(e, s) && s.turn >= 12) || !!s.winner, title: 'You can gear up',
      text: 'Finish this game against the AI, or replay any lesson from the menu. Hold or hover any card to read it. Hints star a good move and say why.' },
  ];
  G.makeLesson(L);
  G.lessons = G.lessons || {};
  G.lessons.gear = L;
  G.LESSONS = (G.LESSONS || ['basics']).concat(['gear']);

  // ---------- the position: a made-up turn 10 (Dec 6 2026, rules 2.9 cards) ----------
  G.scenarios = G.scenarios || {};
  G.scenarios.gear = { intro: 'Lesson 3 starts at turn 10 of a made-up game (rules 2.9 cards).', state:
{"v":1,"rulesVersion":"2.9","seed":303,"rng":1760048619,"turn":10,"active":0,"phase":"draw","step":0,"pending":null,"winner":null,"winReason":"","nextUid":89,"objs":{"u1":{"uid":"u1","kind":"card","id":"bonnie-big-back","owner":0,"damage":2,"armorDmg":0,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":1},"u2":{"uid":"u2","kind":"card","id":"rix-the-ready","owner":0,"damage":7,"armorDmg":0,"conds":[],"mods":[],"gear":["u3"],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":1},"u3":{"uid":"u3","kind":"card","id":"knife","owner":0,"attachedTo":"u2"},"u4":{"uid":"u4","kind":"card","id":"morning-star","owner":0},"u5":{"uid":"u5","kind":"card","id":"iron-helmet","owner":0},"u6":{"uid":"u6","kind":"card","id":"footmen","owner":0},"u7":{"uid":"u7","kind":"card","id":"short-sword","owner":0},"u8":{"uid":"u8","kind":"card","id":"ring-armor","owner":0},"u9":{"uid":"u9","kind":"card","id":"steel-shield","owner":0},"u10":{"uid":"u10","kind":"card","id":"leather-armor","owner":0},"u11":{"uid":"u11","kind":"card","id":"wooden-shield","owner":0},"u12":{"uid":"u12","kind":"card","id":"lynx-medic","owner":0},"u13":{"uid":"u13","kind":"card","id":"crossbow","owner":0},"u14":{"uid":"u14","kind":"card","id":"hide-armor","owner":0},"u15":{"uid":"u15","kind":"card","id":"giant-spider","owner":0},"u16":{"uid":"u16","kind":"card","id":"battle-axe","owner":0},"u17":{"uid":"u17","kind":"card","id":"buckler","owner":0},"u18":{"uid":"u18","kind":"card","id":"zombie","owner":0},"u19":{"uid":"u19","kind":"card","id":"full-plate","owner":0},"u20":{"uid":"u20","kind":"card","id":"knife","owner":0},"u21":{"uid":"u21","kind":"card","id":"footmen","owner":0},"u22":{"uid":"u22","kind":"card","id":"rondel","owner":0},"u23":{"uid":"u23","kind":"card","id":"lynx-medic","owner":0},"u24":{"uid":"u24","kind":"card","id":"short-sword","owner":0},"u25":{"uid":"u25","kind":"card","id":"whip","owner":0},"u26":{"uid":"u26","kind":"card","id":"tower-shield","owner":0},"u27":{"uid":"u27","kind":"card","id":"giant-spider","owner":0},"u28":{"uid":"u28","kind":"card","id":"iron-helmet","owner":0},"u29":{"uid":"u29","kind":"card","id":"leather-armor","owner":0},"u30":{"uid":"u30","kind":"card","id":"zombie","owner":0},"u31":{"uid":"u31","kind":"card","id":"bear-trap","owner":0},"u32":{"uid":"u32","kind":"card","id":"steel-breastplate","owner":0},"u33":{"uid":"u33","kind":"card","id":"berserker","owner":0},"u34":{"uid":"u34","kind":"card","id":"crossbow","owner":0},"u35":{"uid":"u35","kind":"card","id":"morning-star","owner":0},"u36":{"uid":"u36","kind":"card","id":"gutsmack","owner":0},"u37":{"uid":"u37","kind":"card","id":"beastman","owner":0},"u38":{"uid":"u38","kind":"card","id":"lynx-medic","owner":0},"u39":{"uid":"u39","kind":"card","id":"hidden-spike","owner":0},"u40":{"uid":"u40","kind":"card","id":"footmen","owner":0},"u41":{"uid":"u41","kind":"card","id":"gutsmack","owner":1,"damage":2,"armorDmg":0,"conds":[],"mods":[],"gear":[],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":1},"u42":{"uid":"u42","kind":"card","id":"beastman","owner":1,"damage":1,"armorDmg":0,"conds":[],"mods":[],"gear":["u43"],"bonded":[],"subclass":null,"heroic":null,"used":{"main":false,"quick":false,"reaction":false},"entered":1},"u43":{"uid":"u43","kind":"card","id":"short-sword","owner":1,"attachedTo":"u42"},"u44":{"uid":"u44","kind":"card","id":"zombie","owner":1},"u45":{"uid":"u45","kind":"card","id":"ring-armor","owner":1},"u46":{"uid":"u46","kind":"card","id":"giant-spider","owner":1},"u47":{"uid":"u47","kind":"card","id":"iron-helmet","owner":1},"u48":{"uid":"u48","kind":"card","id":"whip","owner":1},"u49":{"uid":"u49","kind":"card","id":"footmen","owner":1},"u50":{"uid":"u50","kind":"card","id":"knife","owner":1},"u51":{"uid":"u51","kind":"card","id":"lynx-medic","owner":1},"u52":{"uid":"u52","kind":"card","id":"leather-armor","owner":1},"u53":{"uid":"u53","kind":"card","id":"crossbow","owner":1},"u54":{"uid":"u54","kind":"card","id":"buckler","owner":1},"u55":{"uid":"u55","kind":"card","id":"hide-armor","owner":1},"u56":{"uid":"u56","kind":"card","id":"short-sword","owner":1},"u57":{"uid":"u57","kind":"card","id":"footmen","owner":1},"u58":{"uid":"u58","kind":"card","id":"zombie","owner":1},"u59":{"uid":"u59","kind":"card","id":"battle-axe","owner":1},"u60":{"uid":"u60","kind":"card","id":"tower-shield","owner":1},"u61":{"uid":"u61","kind":"card","id":"bear-trap","owner":1},"u62":{"uid":"u62","kind":"card","id":"full-plate","owner":1},"u63":{"uid":"u63","kind":"card","id":"morning-star","owner":1},"u64":{"uid":"u64","kind":"card","id":"giant-spider","owner":1},"u65":{"uid":"u65","kind":"card","id":"crossbow","owner":1},"u66":{"uid":"u66","kind":"card","id":"lynx-medic","owner":1},"u67":{"uid":"u67","kind":"card","id":"ring-armor","owner":1},"u68":{"uid":"u68","kind":"card","id":"knife","owner":1},"u69":{"uid":"u69","kind":"card","id":"wooden-shield","owner":1},"u70":{"uid":"u70","kind":"card","id":"footmen","owner":1},"u71":{"uid":"u71","kind":"card","id":"zombie","owner":1},"u72":{"uid":"u72","kind":"card","id":"whip","owner":1},"u73":{"uid":"u73","kind":"card","id":"hide-armor","owner":1},"u74":{"uid":"u74","kind":"card","id":"knife","owner":1},"u75":{"uid":"u75","kind":"card","id":"short-sword","owner":1},"u76":{"uid":"u76","kind":"card","id":"battle-axe","owner":1},"u77":{"uid":"u77","kind":"card","id":"tower-shield","owner":1},"u78":{"uid":"u78","kind":"card","id":"iron-helmet","owner":1},"u79":{"uid":"u79","kind":"card","id":"rix-the-ready","owner":1},"u80":{"uid":"u80","kind":"card","id":"bonnie-big-back","owner":1},"u83":{"uid":"u83","kind":"monster","owner":0,"enc":"enc-local-graveyard","name":"Zombie 1","base":"Zombie","maxHealth":5,"reward":2,"damage":0},"u84":{"uid":"u84","kind":"monster","owner":0,"enc":"enc-local-graveyard","name":"Zombie 2","base":"Zombie","maxHealth":5,"reward":2,"damage":5,"dead":true,"diedTurn":9,"killer":0,"rewardTo":0},"u85":{"uid":"u85","kind":"monster","owner":0,"enc":"enc-local-graveyard","name":"Zombie 3","base":"Zombie","maxHealth":5,"reward":2,"damage":5,"dead":true,"diedTurn":9,"killer":0,"rewardTo":0},"u86":{"uid":"u86","kind":"monster","owner":1,"enc":"enc-castle-courtyard","name":"Worg 1","base":"Worg","maxHealth":5,"reward":2,"damage":0},"u87":{"uid":"u87","kind":"monster","owner":1,"enc":"enc-castle-courtyard","name":"Worg 2","base":"Worg","maxHealth":5,"reward":2,"damage":5,"dead":true,"diedTurn":9,"killer":1,"rewardTo":1},"u88":{"uid":"u88","kind":"monster","owner":1,"enc":"enc-castle-courtyard","name":"Worg 3","base":"Worg","maxHealth":5,"reward":2,"damage":5,"dead":true,"diedTurn":9,"killer":1,"rewardTo":1}},"players":[{"name":"You","loot":22,"deck":["u15","u16","u17","u18","u19","u20","u21","u22","u23","u24","u25","u26","u27","u28","u29","u30","u31","u32","u33","u34","u35","u36","u37","u38","u39","u40"],"hand":["u4","u5","u6","u7","u8"],"stash":["u9","u10"],"exhausted":["u11","u12","u13","u14"],"party":["u1","u2"],"traps":[],"encDeck":["enc-the-dark-gates","enc-castle-courtyard","enc-watch-house-on-fire","enc-oozing-hallway","enc-den-of-scattered-bones","enc-zayvrot-the-red-death"],"encounter":{"id":"enc-local-graveyard","monsters":["u83","u84","u85"],"noFlee":false,"newPending":false},"ch1":"enc-lightfist-inn","heroesReward":false,"deckList":{"ch1":"enc-lightfist-inn","mids":["enc-ambush-at-the-inn","enc-madman-s-pathway","enc-local-graveyard","enc-the-dark-gates","enc-castle-courtyard","enc-watch-house-on-fire","enc-oozing-hallway","enc-den-of-scattered-bones"],"boss":"enc-zayvrot-the-red-death","start":["bonnie-big-back"],"main":["rix-the-ready","knife","morning-star","iron-helmet","footmen","short-sword","ring-armor","steel-shield","leather-armor","wooden-shield","lynx-medic","crossbow","hide-armor","giant-spider","battle-axe","buckler","zombie","full-plate","knife","footmen","rondel","lynx-medic","short-sword","whip","tower-shield","giant-spider","iron-helmet","leather-armor","zombie","bear-trap","steel-breastplate","berserker","crossbow","morning-star","gutsmack","beastman","lynx-medic","hidden-spike","footmen"]},"startPicks":0},{"name":"AI","loot":25,"deck":["u55","u56","u57","u58","u59","u60","u61","u62","u63","u64","u65","u66","u67","u68","u69","u70","u71","u72","u73","u74","u75","u76","u77","u78","u79","u80"],"hand":["u44","u45","u46","u47","u48"],"stash":["u49","u50"],"exhausted":["u51","u52","u53","u54"],"party":["u41","u42"],"traps":[],"encDeck":["enc-the-dark-gates","enc-local-graveyard","enc-madman-s-pathway","enc-ambush-at-the-inn","enc-zayvrot-the-red-death"],"encounter":{"id":"enc-castle-courtyard","monsters":["u86","u87","u88"],"noFlee":false,"newPending":false},"ch1":"enc-stockade","heroesReward":false,"deckList":{"ch1":"enc-stockade","mids":["enc-den-of-scattered-bones","enc-oozing-hallway","enc-watch-house-on-fire","enc-castle-courtyard","enc-the-dark-gates","enc-local-graveyard","enc-madman-s-pathway","enc-ambush-at-the-inn"],"boss":"enc-zayvrot-the-red-death","start":["gutsmack"],"main":["beastman","short-sword","zombie","ring-armor","giant-spider","iron-helmet","whip","footmen","knife","lynx-medic","leather-armor","crossbow","buckler","hide-armor","short-sword","footmen","zombie","battle-axe","tower-shield","bear-trap","full-plate","morning-star","giant-spider","crossbow","lynx-medic","ring-armor","knife","wooden-shield","footmen","zombie","whip","hide-armor","knife","short-sword","battle-axe","tower-shield","iron-helmet","rix-the-ready","bonnie-big-back"]},"startPicks":0}],"attacks":[],"counters":[],"flags":{"played":{},"attackedOpp":false,"trapsPlaced":0,"springs":0},"forced":[],"log":[],"setup":{"picks":true,"stacked":true,"flipped":true,"mull":[0,0],"kept":[true,true]},"spellHits":[],"trapHits":[],"first":1} };
})(globalThis.Greed = globalThis.Greed || {});
