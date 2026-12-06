// Rules checks for Mitch's big item patch (rules 2.8, from Mitch, Dec 2026): the new Gear, Traps
// and Spells, Raid, Piercing, Guard X, the Stash Actions, Beastman +1 and the class Hero stats.
// Each test builds a small board by hand. Run: node tests/items.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
['csv', 'data', 'config', 'engine', 'effects', 'bot', 'smartbot'].forEach(f => require(path.join(root, 'src', f + '.js')));
const G = globalThis.Greed;
const rd = f => fs.readFileSync(path.join(root, 'data', f), 'utf8');
const db = G.loadData({ cards: rd('cards.csv'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });
// startingHeroes 4 puts the listed starters straight into play; costPlus 0 so costs read as printed
const CFG = { startingHeroes: 4, costPlus: 0, skipEmptyReaction: false, lastHeroRevive: false, roomsBeforeDraw: false, roomNewAfterDraw: false };
const e = G.createEngine(db, CFG);
const e28 = G.createEngine(db, Object.assign({}, CFG, { pistolPlainAttack: false, wolfPeltChoose: false })); // the 2.8 build
const MIDS = ['enc-ambush-at-the-inn', 'enc-local-graveyard', 'enc-watch-house-on-fire', 'enc-the-dark-gates',
  'enc-castle-courtyard', 'enc-madman-s-pathway', 'enc-oozing-hallway', 'enc-slave-pens'];
const FILLER = Array(36).fill('iron-helmet');
let fails = 0, passes = 0;
function check(name, ok, info) {
  if (ok) { passes++; console.log('ok  ', name); } else { fails++; console.log('FAIL', name, info === undefined ? '' : JSON.stringify(info)); }
}
function game(start0, start1, extra0, extra1, en) {
  en = en || e;
  const deck = (start, extra) => ({ start, main: (extra || []).concat(FILLER).slice(0, 36), ch1: 'enc-stockade', mids: MIDS, boss: 'enc-zayvrot-the-red-death' });
  let s = en.newGame({ seed: 7, decks: [deck(start0, extra0), deck(start1, extra1)], first: 0 });
  let guard = 0;
  while (!(s.turn === 3 && s.phase === 'precombat' && s.active === 0 && !s.pending) && guard++ < 60) {
    const A = en.legalActions(s);
    s = en.apply(s, A.find(a => a.type === 'dungeon' && a.mode === 'stay') || A.find(a => a.type === 'draw' && a.mode === 'none') ||
      A.find(a => a.type === 'endTurn') || A.find(a => a.type === 'doneReacting') || A[0]);
  }
  Object.values(s.objs).forEach(o => { if (o.conds) { o.damage = 0; o.armorDmg = 0; o.conds = []; } });
  s.players.forEach(P => { P.loot = 30; });
  [0, 1].forEach(p => { const x = s.players[p].encounter; if (x) x.monsters.forEach(m => { s.objs[m].dead = true; }); }); // empty rooms
  return s;
}
const uidOf = (s, p, id, zone) => s.players[p][zone || 'party'].find(u => s.objs[u].id === id);
function grab(s, p, id) { const P = s.players[p]; const u = P.deck.concat(P.hand, P.stash).find(x => s.objs[x].id === id); ['deck', 'hand', 'stash'].forEach(z => { P[z] = P[z].filter(x => x !== u); }); return u; }
function toHand(s, p, id) { const u = grab(s, p, id); s.players[p].hand.push(u); return u; }
function toStash(s, p, id) { const u = grab(s, p, id); s.players[p].stash.push(u); return u; }
function equip(s, p, heroId, gearId) { const g = grab(s, p, gearId); const h = uidOf(s, p, heroId); s.objs[h].gear.push(g); s.objs[g].attachedTo = h; return g; }
const find = (s, pred, en) => (en || e).legalActions(s).find(pred);
const attack = (s, att, tgt, mode) => e.apply(s, find(s, a => a.type === 'attack' && a.uid === att && a.target === tgt && (a.mode || null) === (mode || null)));
const toReaction = s => e.apply(s, find(s, a => a.type === 'doneAttacking'));
const done = s => e.apply(s, find(s, a => a.type === 'doneReacting'));
const choose = (s, id) => { const a = find(s, x => x.type === 'choose' && x.id === id); return a ? e.apply(s, a) : s; };
const hp = (s, u) => e.health(s, u);
// loot moved by a reason, read from the log: [gained by player 0, gained by player 1, lost by 0, lost by 1]
function lootBy(s, re, n0) {
  const r = [0, 0, 0, 0];
  s.log.slice(n0 || 0).forEach(l => { const m = l.text.match(/^(.*?) (gains|loses) (\d+) loot \((.*?)\)/); if (!m || !re.test(m[4])) return;
    const p = s.players.findIndex(P => P.name === m[1]); if (p < 0) return; r[(m[2] === 'gains' ? 0 : 2) + p] += +m[3]; });
  return r;
}
const total = (s, u) => e.health(s, u) + e.armorNow(s, u);
// damage a creature took after log line n0 (Armor and Health both), read from the log, since the next
// Start Phase refreshes Armor before the test can look
function took(s, u, n0) {
  const n = e.nameOf(s, u);
  return s.log.slice(n0).filter(l => l.text.startsWith(n + ' takes ') && /damage|Health loss/.test(l.text)).reduce((x, l) => x + (+(l.text.match(/takes (\d+)/) || [0, 0])[1]), 0);
}

// ---- Hero stats (from Mitch, Dec 2026): every class Hero 10 Health, 3/3, except Werebat
{
  const cls = Object.values(db.cards).filter(c => c.type === 'Hero' && ['Warrior', 'Rogue', 'Priest', 'Wizard'].includes(c.cls));
  const off = cls.filter(c => c.id !== 'werebat' && !(c.health === 10 && c.attack === 3 && c.armor === 3)).map(c => c.name);
  check('Class Heroes are 10 Health, 3/3 (Werebat aside)', cls.length === 15 && off.length === 0, off);
  check('Werebat keeps 6 Health, 1/2', db.cards.werebat.health === 6 && db.cards.werebat.attack === 1 && db.cards.werebat.armor === 2);
}
// ---- Old Items are retired: out of random decks, still known to the engine
{
  const retired = Object.values(db.cards).filter(c => c.status === 'Retired').map(c => c.id);
  check('Old Items retired (Helmet, Javelin, Backpack, Rusty Bear Trap...)', ['helmet', 'javelin', 'backpack', 'rusty-bear-trap', 'sickle'].every(id => retired.includes(id)));
  const s = e.newGame({ seed: 3 });
  const ids = [0, 1].flatMap(p => s.players[p].deck.concat(s.players[p].hand).map(u => s.objs[u].id));
  check('Random decks never deal a retired card', !ids.some(id => db.cards[id].retired), ids.filter(id => db.cards[id].retired));
  check('45 new cards in the patch', Object.values(db.cards).filter(c => /Big item patch/.test(c.source)).length === 45);
}
// ---- Stash Actions parse: Equip, Equip (1), Play for 2 less, Play for cost / 1 less, Cannot
{
  const c = db.cards;
  check('Stash Action: Equip = Equip with no discount', c['iron-helmet'].stashEquip && c['iron-helmet'].stashEquip.x === 0);
  check('Stash Action: Equip 1 = Equip (1)', c['knife'].stashEquip && c['knife'].stashEquip.x === 1);
  check('Corrupted Egg: Play for 2 less from Stash = Equip (2)', c['corrupted-egg'].stashEquip && c['corrupted-egg'].stashEquip.x === 2);
  check('Flame Blast plays from Stash for cost, Holy Nova for 1 less', c['flame-blast'].stashPlay.x === 0 && c['holy-nova'].stashPlay.x === 1);
  check('War Standard and Impale cannot be played from Stash', c['war-standard'].noStashPlay && !c['war-standard'].stashEquip && c['impale'].noStashPlay && !c['impale'].stashPlay);
}
// ---- A stashed card keeps its own action (from Mitch, Dec 5 2026, R38): Equip from Stash uses the card's
// Play As, the Stash only lowers the cost, and Stash plays don't count toward the 1 Item a turn
{
  let s = game(['bonnie-big-back'], ['gutsmack'], ['leather-armor', 'ring-armor']);
  const bon = uidOf(s, 0, 'bonnie-big-back');
  toStash(s, 0, 'leather-armor'); const ra = toHand(s, 0, 'ring-armor');
  const st = find(s, a => a.type === 'stashPlay' && a.target === bon);
  s = e.apply(s, st);
  check('Equip from Stash: Leather Armor (Play As Quick Action) uses the Quick Action', s.objs[bon].used.quick && s.objs[bon].gear.length === 1);
  check('... and Ring Armor from hand is not offered with the Quick Action spent', !find(s, a => a.type === 'play' && a.uid === ra));
  let u = game(['bonnie-big-back'], ['gutsmack'], ['short-sword', 'knife']);
  const b3 = uidOf(u, 0, 'bonnie-big-back');
  const kn = toHand(u, 0, 'knife'); toStash(u, 0, 'short-sword');
  u = e.apply(u, find(u, a => a.type === 'play' && a.uid === kn));
  check('Knife from hand (Free Action): the 1 Item for the turn is used', (u.flags.played.Item || 0) === 1);
  const st2 = find(u, a => a.type === 'stashPlay' && a.target === b3);
  check('Short Sword can still Equip (1) from Stash: Stash plays don\'t count toward the limit', !!st2 && /\(1 loot\)|\(2 loot\)/.test(st2.label), st2 && st2.label);
  if (st2) { u = e.apply(u, st2); check('... Item count unchanged after the Stash Equip', (u.flags.played.Item || 0) === 1); }
  const e2 = G.createEngine(db, Object.assign({}, CFG, { stashEquipFree: true }));
  let t = game(['bonnie-big-back'], ['gutsmack'], ['leather-armor'], null, e2);
  toStash(t, 0, 'leather-armor');
  t = e2.apply(t, find(t, a => a.type === 'stashPlay', e2));
  check('stashEquipFree on (the Dec 5 test): Equip from Stash leaves the Quick Action open', !t.objs[uidOf(t, 0, 'bonnie-big-back')].used.quick);
}
{
  let s = game(['bonnie-big-back'], ['gutsmack'], ['javelin', 'leather-armor']);
  const bon = uidOf(s, 0, 'bonnie-big-back');
  const jv = toStash(s, 0, 'javelin'); toStash(s, 0, 'leather-armor');
  s.objs[bon].used.quick = true;
  check('Javelin (Play As Quick Action) can\'t Equip from Stash once the Quick Action is used', !find(s, a => a.type === 'stashPlay' && a.uid === jv && a.target === bon));
}
// ---- 1 Trinket per Hero (from Mitch, Dec 5 2026, R38)
{
  let s = game(['bonnie-big-back'], ['gutsmack'], ['ancient-doubloon', 'mother-s-amulet']);
  const bon = uidOf(s, 0, 'bonnie-big-back');
  equip(s, 0, 'bonnie-big-back', 'ancient-doubloon');
  const wd = toHand(s, 0, 'mother-s-amulet');
  const am = find(s, a => a.type === 'play' && a.uid === wd && a.target === bon);
  if (am) s = e.apply(s, am);
  const tr = s.objs[bon].gear.filter(g => (e.def(s, g).tags || []).includes('Trinket'));
  check('A second Trinket replaces the first (Doubloon goes to the Stash)', tr.length === 1 && e.def(s, tr[0]).id === 'mother-s-amulet' && s.players[0].stash.some(u => e.def(s, u).id === 'ancient-doubloon'), tr.map(g => e.def(s, g).id));
}
// ---- Piercing ignores Armor: Hidden Spike
{
  let s = game(['bonnie-big-back', 'rix-the-ready'], ['gutsmack'], [], ['hidden-spike']);
  const t = grab(s, 1, 'hidden-spike'); s.players[1].traps.push(t);
  const bon = uidOf(s, 0, 'bonnie-big-back');
  s = toReaction(attack(s, bon, uidOf(s, 1, 'gutsmack')));
  s = e.apply(s, find(s, a => a.type === 'spring' && a.uid === t));
  s = choose(s, bon);
  s = done(s);
  check('Hidden Spike: 3 Piercing goes straight to Health (Armor untouched)', hp(s, bon) === 7 && e.armorNow(s, bon) === 3, { hp: hp(s, bon), arm: e.armorNow(s, bon) });
}
// ---- Guard 2 (Steel Shield) and Guard (Buckler)
{
  let s = game(['gutsmack', 'rix-the-ready'], ['bonnie-big-back', 'fili-fireforge'], [], ['steel-shield', 'buckler']);
  equip(s, 1, 'fili-fireforge', 'steel-shield');
  const gut = uidOf(s, 0, 'gutsmack'), bon = uidOf(s, 1, 'bonnie-big-back'), fili = uidOf(s, 1, 'fili-fireforge');
  s = toReaction(attack(s, gut, bon));
  const g = find(s, a => a.type === 'cardReaction' && a.mode === 'gearguard' && a.uid === fili);
  check('Steel Shield: Guard 2 offered', !!g && g.n === 2, e.legalActions(s).map(a => a.label));
  const n0 = s.log.length;
  s = done(e.apply(s, g));
  check('Guard 2: Fili takes Gutsmack\'s 3 as 1, Bonnie takes none', took(s, fili, n0) === 1 && took(s, bon, n0) === 0, { took: took(s, fili, n0) });
}
// ---- Lantern Shield: Guard against a targeted Spell only (Impale on a Companion)
{
  let s = game(['bonnie-big-back'], ['fili-fireforge'], ['impale'], ['lantern-shield', 'zombie']);
  equip(s, 1, 'fili-fireforge', 'lantern-shield');
  const z = grab(s, 1, 'zombie'); s.players[1].party.push(z); e.api.creatureInit(s.objs[z]); s.objs[z].entered = 0;
  const imp = toHand(s, 0, 'impale');
  if (!find(s, a => a.type === 'play' && a.uid === imp)) console.log('DBG', s.phase, s.active, s.players[0].hand.map(u => s.objs[u].id), e.legalActions(s).map(a => a.label));
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === imp));
  s = choose(s, z);
  s = toReaction(s);
  const lg = find(s, a => a.type === 'cardReaction' && a.mode === 'spellguard');
  check('Lantern Shield offers to Guard Impale', !!lg);
  s = done(e.apply(s, lg));
  check('Guarded Impale fizzles on a Hero, the Zombie lives', e.alive(s, z) && s.log.some(l => /Impale fizzles/.test(l.text)));
  let t = game(['bonnie-big-back'], ['fili-fireforge'], ['impale'], ['zombie']);
  const z2 = grab(t, 1, 'zombie'); t.players[1].party.push(z2); e.api.creatureInit(t.objs[z2]); t.objs[z2].entered = 0;
  const imp2 = toHand(t, 0, 'impale');
  t = e.apply(t, find(t, a => a.type === 'play' && a.uid === imp2));
  t = choose(t, z2); t = done(toReaction(t));
  check('Impale defeats the Companion when combat damage lands', !e.alive(t, z2) || hp(t, z2) <= 0);
}
// ---- Weapons: Morning Star +4 into Armor, Whip on Counterattacks
{
  let s = game(['rix-the-ready'], ['gutsmack'], ['morning-star']);
  equip(s, 0, 'rix-the-ready', 'morning-star');
  const rix = uidOf(s, 0, 'rix-the-ready'), gut = uidOf(s, 1, 'gutsmack');
  const n0 = s.log.length;
  s = done(toReaction(attack(s, rix, gut)));
  check('Morning Star: 3 + 2 + 2 more into a Hero with Armor = 7', took(s, gut, n0) === 7, took(s, gut, n0));
}
// ---- Raid: Ancient Doubloon (1 per 5 damage) and Pocket Pistol (Raid 2; one attack takes the Main and Quick Action)
{
  let s = game(['bonnie-big-back'], ['gutsmack'], ['ancient-doubloon', 'battle-axe']);
  equip(s, 0, 'bonnie-big-back', 'ancient-doubloon'); equip(s, 0, 'bonnie-big-back', 'battle-axe');
  s = done(toReaction(attack(s, uidOf(s, 0, 'bonnie-big-back'), uidOf(s, 1, 'gutsmack'))));
  const r = lootBy(s, /Raid/);
  check('Ancient Doubloon: a 6 damage hit Raids 1', r[0] === 1 && r[3] === 1, r);
  // Rules 2.9 (from Mitch, Dec 5 2026): fire it with the Main and Quick Action (+2 Attack, Raid 2), or a plain
  // Melee with just the Main Action and no Pistol bonus. The Quick Action is free for anything else.
  let t = game(['zed-the-ripper'], ['gutsmack', 'bonnie-big-back'], ['pocket-pistol']);
  equip(t, 0, 'zed-the-ripper', 'pocket-pistol');
  const zed = uidOf(t, 0, 'zed-the-ripper'), gut = uidOf(t, 1, 'gutsmack');
  check('Pocket Pistol 2.9: both a plain Melee and Fire Pocket Pistol are offered', !!find(t, a => a.type === 'attack' && a.uid === zed && a.target === gut && !a.mode) && !!find(t, a => a.type === 'attack' && a.uid === zed && a.target === gut && a.mode === 'pistol'));
  check('Pocket Pistol 2.9: no Fire at the Stash (only a plain Melee could hit it)', !find(t, a => a.type === 'attack' && a.uid === zed && a.target === 'stash' && a.mode === 'pistol'));
  const n0 = t.log.length;
  let f = attack(t, zed, gut, 'pistol');
  check('Pocket Pistol: no second attack after firing', !find(f, a => a.type === 'attack' && a.uid === zed));
  check('Pocket Pistol: firing spends the Main and the Quick Action', f.objs[zed].used.main && f.objs[zed].used.quick, f.objs[zed].used);
  f = done(toReaction(f));
  const r2 = lootBy(f, /Raid/);
  check('Pocket Pistol: Raid 2 when fired', r2[0] === 2 && r2[3] === 2, r2);
  const fired = took(f, gut, n0);
  let m = attack(t, zed, gut);
  check('Pocket Pistol 2.9: a plain Melee spends only the Main Action', m.objs[zed].used.main && !m.objs[zed].used.quick, m.objs[zed].used);
  check('Pocket Pistol 2.9: the log says the Pistol was not fired', m.log.some(l => /not firing Pocket Pistol/.test(l.text)));
  m = done(toReaction(m));
  const r4 = lootBy(m, /Raid/), plain = took(m, gut, n0);
  check('Pocket Pistol 2.9: a plain Melee has no Raid', !r4[0] && !r4[3], r4);
  check('Pocket Pistol 2.9: a plain Melee deals 2 less (no Pistol Attack)', fired - plain === 2, [fired, plain]);
  // the Quick Action is free again: a Quick Action card can be used before or after a plain Melee
  let w = game(['zed-the-ripper'], ['gutsmack'], ['pocket-pistol']);
  equip(w, 0, 'zed-the-ripper', 'pocket-pistol');
  const z2 = uidOf(w, 0, 'zed-the-ripper');
  w.objs[z2].used.quick = true;
  check('Pocket Pistol 2.9: Quick Action spent, a plain Melee is still offered', !!find(w, a => a.type === 'attack' && a.uid === z2 && !a.mode));
  check('Pocket Pistol 2.9: Quick Action spent, it can\'t fire', !find(w, a => a.type === 'attack' && a.uid === z2 && a.mode === 'pistol'));
  check('Pocket Pistol 2.9: its Hero isn\'t locked out of Quick and Main Actions', !G.handlers.actionsLocked(w, e.api, z2));
  // Rules 2.8 (flags off): every attack fires it and takes both actions
  let o = game(['zed-the-ripper'], ['gutsmack'], ['pocket-pistol'], null, e28);
  equip(o, 0, 'zed-the-ripper', 'pocket-pistol');
  const z3 = uidOf(o, 0, 'zed-the-ripper');
  check('Pocket Pistol 2.8 (flag off): one attack, no Fire option', !find(o, a => a.type === 'attack' && a.mode === 'pistol', e28) && !!find(o, a => a.type === 'attack' && a.uid === z3, e28));
  o = e28.apply(o, find(o, a => a.type === 'attack' && a.uid === z3 && a.target === uidOf(o, 1, 'gutsmack'), e28));
  check('Pocket Pistol 2.8 (flag off): the attack spends the Main and the Quick Action', o.objs[z3].used.main && o.objs[z3].used.quick);
  o.objs[z3].used = {};
  o.objs[z3].used.quick = true;
  check('Pocket Pistol 2.8 (flag off): no attack once the Quick Action is spent', !find(o, a => a.type === 'attack' && a.uid === z3, e28));
  // Raid only works against Heroes (from Mitch, Dec 5 2026, R38): a hit on a Companion Raids nothing
  let v = game(['zed-the-ripper'], ['gutsmack'], ['pocket-pistol'], ['giant-spider']);
  equip(v, 0, 'zed-the-ripper', 'pocket-pistol');
  const sp = grab(v, 1, 'giant-spider'); v.players[1].party.push(sp); e.api.creatureInit(v.objs[sp]); v.objs[sp].entered = 0;
  v = done(toReaction(attack(v, uidOf(v, 0, 'zed-the-ripper'), sp, 'pistol')));
  const r3 = lootBy(v, /Raid/);
  check('Pocket Pistol: no Raid on a hit against a Companion (Heroes only)', !r3[0] && !r3[3], r3);
}
// ---- Flail of Light: you pick the creature it heals (from Mitch, Dec 5 2026, R38)
{
  let s = game(['old-tombtongue', 'lizardman'], ['gutsmack'], ['flail-of-light']);
  equip(s, 0, 'old-tombtongue', 'flail-of-light');
  const tt = uidOf(s, 0, 'old-tombtongue'), lz = uidOf(s, 0, 'lizardman');
  s.objs[tt].damage = 2; s.objs[lz].damage = 5;
  s = done(toReaction(attack(s, tt, uidOf(s, 1, 'gutsmack'))));
  const pend = s.pending && s.pending.handler === 'flailHeal';
  check('Flail of Light asks which creature to heal (2 damaged creatures)', pend, s.pending && s.pending.handler);
  if (pend) {
    const before = s.objs[tt].damage;
    s = choose(s, tt); // pick the less hurt one, so the old "most hurt" rule would have healed Lizardman
    check('... and heals the one you pick (Old Tombtongue), not the most hurt', s.objs[tt].damage < before && s.objs[lz].damage === 5, [s.objs[tt].damage, s.objs[lz].damage]);
  }
}
// ---- Encounter End Phase text follows the damage switch (2.8 numbers from Mitch, Dec 1 2026)
{
  const inn = db.encounters['enc-lightfist-inn'];
  check('Encounter text: 2.8 shows 5 damage, the 2.7 switch shows 3', /Deal 5 damage/.test(G.encEndText(inn, e.cfg)) && /Deal 3 damage/.test(G.encEndText(inn, Object.assign({}, e.cfg, { encounterDamage30: false }))),
    [G.encEndText(inn, e.cfg)]);
}
// ---- Main-Gauche: exhaust the target's Weapon instead of damage, then itself
{
  let s = game(['zed-the-ripper'], ['bonnie-big-back'], ['main-gauche'], ['short-sword']);
  const mg = equip(s, 0, 'zed-the-ripper', 'main-gauche'); const sw = equip(s, 1, 'bonnie-big-back', 'short-sword');
  const bon = uidOf(s, 1, 'bonnie-big-back');
  const n0 = s.log.length;
  s = done(toReaction(attack(s, uidOf(s, 0, 'zed-the-ripper'), bon, 'gauche')));
  check('Main-Gauche: Short Sword and Main-Gauche exhausted, no damage', s.players[1].exhausted.includes(sw) && s.players[0].exhausted.includes(mg) && took(s, bon, n0) === 0);
}
// ---- Steel Breastplate: -2 on targeted attacks; Chalice of the gods: no Spell damage
{
  let s = game(['bonnie-big-back'], ['gutsmack'], [], ['steel-breastplate']);
  equip(s, 1, 'gutsmack', 'steel-breastplate');
  const gut = uidOf(s, 1, 'gutsmack');
  const n0 = s.log.length;
  s = done(toReaction(attack(s, uidOf(s, 0, 'bonnie-big-back'), gut)));
  check('Steel Breastplate: Bonnie\'s 3 lands as 1', took(s, gut, n0) === 1, took(s, gut, n0));
}
// ---- Tower Shield: Ranged attacks can't target the Hero
{
  let s = game(['bonnie-big-back'], ['gutsmack', 'rix-the-ready'], ['crossbow'], ['tower-shield']);
  equip(s, 0, 'bonnie-big-back', 'crossbow'); equip(s, 1, 'gutsmack', 'tower-shield');
  const bon = uidOf(s, 0, 'bonnie-big-back');
  check('Tower Shield: a Ranged Hero can\'t target it', !find(s, a => a.type === 'attack' && a.uid === bon && a.target === uidOf(s, 1, 'gutsmack')) && !!find(s, a => a.type === 'attack' && a.uid === bon && a.target === uidOf(s, 1, 'rix-the-ready')));
}
// ---- Shadow Hide: no Counterattack on the Hero
{
  let s = game(['zed-the-ripper'], ['gutsmack'], ['shadow-hide']);
  equip(s, 0, 'zed-the-ripper', 'shadow-hide');
  const zed = uidOf(s, 0, 'zed-the-ripper');
  s = toReaction(attack(s, zed, uidOf(s, 1, 'gutsmack')));
  check('Shadow Hide: Reactions can\'t target it (no Counterattack)', !find(s, a => a.type === 'counter' && a.target === zed));
}
// ---- Cloak of Zero: no loot lost or gained when the Hero dies
{
  let s = game(['bonnie-big-back'], ['morwen'], [], ['cloak-of-zero']);
  equip(s, 1, 'morwen', 'cloak-of-zero');
  const mo = uidOf(s, 1, 'morwen'); s.objs[mo].damage = 9; s.objs[mo].armorDmg = 3;
  s = done(toReaction(attack(s, uidOf(s, 0, 'bonnie-big-back'), mo)));
  const r = lootBy(s, /Hero died|killed a Hero/);
  check('Cloak of Zero: Morwen dies, nobody\'s loot moves for it', s.players[1].exhausted.includes(mo) && r.every(x => x === 0) && s.log.some(l => /Cloak of Zero/.test(l.text)), r);
}
// ---- Mother's Amulet and Corrupted Egg on death
{
  let s = game(['bonnie-big-back'], ['old-tombtongue'], [], ['mother-s-amulet', 'corrupted-egg', 'radiation-robes']);
  equip(s, 1, 'old-tombtongue', 'mother-s-amulet'); equip(s, 1, 'old-tombtongue', 'corrupted-egg'); const rr = equip(s, 1, 'old-tombtongue', 'radiation-robes');
  const ot = uidOf(s, 1, 'old-tombtongue'); s.objs[ot].damage = 9; s.objs[ot].armorDmg = 5;
  const hand = s.players[1].hand.length;
  s = toReaction(attack(s, uidOf(s, 0, 'bonnie-big-back'), ot));
  s = done(s);
  check('Radiation Robes: the attacker takes 2 Piercing', hp(s, uidOf(s, 0, 'bonnie-big-back')) === 8);
  check('Corrupted Egg: a 5 Health, 2 Attack Zombie joins', s.players[1].party.some(u => /Zombie/.test(e.nameOf(s, u)) && e.stats(s, u).attack === 2 && hp(s, u) === 5));
  const pd = s.pending;
  check('Mother\'s Amulet: drew a card, then offers another Item back', s.players[1].hand.length === hand + 1 && pd && pd.handler === 'amuletReturn');
  if (pd) { s = choose(s, rr); check('Mother\'s Amulet: Radiation Robes back in hand', s.players[1].hand.includes(rr)); }
}
// ---- War Standard and Wolf Pelt Backpack and Beastman +1
{
  let s = game(['beastman', 'rix-the-ready'], ['gutsmack'], ['war-standard', 'wolf-pelt-backpack', 'knife', 'short-sword']);
  const bm = uidOf(s, 0, 'beastman'), rix = uidOf(s, 0, 'rix-the-ready');
  equip(s, 0, 'beastman', 'knife'); equip(s, 0, 'beastman', 'short-sword');
  check('Beastman: +1 Attack per Weapon (3 + 1 + 2 + 2 Weapons)', e.stats(s, bm).attack === 3 + 1 + 2 + 2, e.stats(s, bm).attack);
  equip(s, 0, 'rix-the-ready', 'war-standard');
  check('War Standard: +1 to every creature you control', e.stats(s, rix).attack === 4 && e.stats(s, bm).attack === 9);
  let t = game(['rix-the-ready'], ['gutsmack'], ['wolf-pelt-backpack', 'knife', 'short-sword', 'mother-s-amulet']);
  const r2 = uidOf(t, 0, 'rix-the-ready');
  equip(t, 0, 'rix-the-ready', 'wolf-pelt-backpack'); equip(t, 0, 'rix-the-ready', 'knife');
  { const hu = toHand(t, 0, 'short-sword'); t = e.apply(t, find(t, a => a.type === 'play' && a.uid === hu)); }
  check('Wolf Pelt Backpack: 2 Weapons at once', t.objs[r2].gear.length === 3 && e.stats(t, r2).attack === 6);
  // Fixed Dec 6 2026 (2.8 audit): swapping the Backpack for another Trinket used to leave 2 Weapons.
  // Rules 2.9 (from Mitch, Dec 5 2026): "choose one to add to stash", the owner picks which Weapon goes.
  const knife = t.objs[r2].gear.find(g => t.objs[g].id === 'knife'), sword = t.objs[r2].gear.find(g => t.objs[g].id === 'short-sword');
  t.flags.played = {};
  const t28 = JSON.parse(JSON.stringify(t));
  { const hu = toHand(t, 0, 'mother-s-amulet'); t = e.apply(t, find(t, a => a.type === 'play' && a.uid === hu)); }
  check('Wolf Pelt 2.9: swapped for a Trinket, its owner is asked which Weapon to Stash', t.pending && t.pending.handler === 'peltStash' && t.pending.options.length === 2, t.pending && t.pending.prompt);
  t = choose(t, knife);
  const ids = t.objs[r2].gear.map(g => t.objs[g].id).sort().join(',');
  check('Wolf Pelt 2.9: the picked Weapon (Knife) goes to the Stash, the Short Sword stays', ids === 'mother-s-amulet,short-sword' && t.players[0].stash.includes(knife) && !t.pending, ids);
  // Rules 2.8 build (flag off): the Weapon equipped last goes to the Stash, no question
  let u = t28;
  { const hu = toHand(u, 0, 'mother-s-amulet'); u = e28.apply(u, find(u, a => a.type === 'play' && a.uid === hu, e28)); }
  const ids8 = u.objs[r2].gear.map(g => u.objs[g].id).sort().join(',');
  check('Wolf Pelt 2.8 (flag off): Knife kept, Short Sword to the Stash', ids8 === 'knife,mother-s-amulet' && u.players[0].stash.includes(sword) && !u.pending, ids8);
  // Jack-of-all-Bracelet replacing the Backpack asks two questions: the Weapon first, then the class
  let b = game(['rix-the-ready'], ['gutsmack'], ['wolf-pelt-backpack', 'knife', 'short-sword', 'jack-of-all-bracelet']);
  equip(b, 0, 'rix-the-ready', 'wolf-pelt-backpack'); equip(b, 0, 'rix-the-ready', 'knife'); equip(b, 0, 'rix-the-ready', 'short-sword');
  { const hu = toHand(b, 0, 'jack-of-all-bracelet'); b = e.apply(b, find(b, a => a.type === 'play' && a.uid === hu)); }
  const rb = uidOf(b, 0, 'rix-the-ready'), bsword = b.objs[rb].gear.find(g => b.objs[g].id === 'short-sword');
  check('Wolf Pelt then Bracelet: the Weapon question comes first', b.pending && b.pending.handler === 'peltStash', b.pending && b.pending.handler);
  b = choose(b, bsword);
  check('Wolf Pelt then Bracelet: the class question waits its turn, then comes', b.pending && b.pending.handler === 'braceletClass' && b.players[0].stash.includes(bsword), b.pending && b.pending.handler);
  b = choose(b, 'Priest');
  check('Wolf Pelt then Bracelet: both answered, Rix is a Priest with 1 Weapon', !b.pending && e.api.hasClass(b, rb, 'Priest') && b.objs[rb].gear.filter(g => b.objs[g].id === 'knife').length === 1);
}
// ---- Jack-of-all-Bracelet: become another class too
{
  let s = game(['bonnie-big-back'], ['gutsmack'], ['jack-of-all-bracelet', 'holy-nova', 'mother-s-amulet']);
  const bon = uidOf(s, 0, 'bonnie-big-back');
  { const hu = toHand(s, 0, 'jack-of-all-bracelet'); s = e.apply(s, find(s, a => a.type === 'play' && a.uid === hu)); }
  s = choose(s, 'Priest'); toHand(s, 0, 'holy-nova');
  check('Bracelet: Bonnie is a Priest too and can cast Holy Nova', !!find(s, a => a.type === 'play' && e.def(s, a.uid).id === 'holy-nova' && a.target === bon));
  // Fixed Dec 6 2026 (2.8 audit): the class used to stay after the Bracelet left or the Hero died
  s.flags.played = {};
  { const hu = toHand(s, 0, 'mother-s-amulet'); s = e.apply(s, find(s, a => a.type === 'play' && a.uid === hu)); }
  check('Bracelet swapped for another Trinket: Bonnie is no longer a Priest', !e.api.hasClass(s, bon, 'Priest') && !find(s, a => a.type === 'play' && e.def(s, a.uid).id === 'holy-nova' && a.target === bon));
  let d = game(['bonnie-big-back'], ['gutsmack'], ['jack-of-all-bracelet']);
  const b2 = uidOf(d, 0, 'bonnie-big-back');
  { const hu = toHand(d, 0, 'jack-of-all-bracelet'); d = e.apply(d, find(d, a => a.type === 'play' && a.uid === hu)); }
  d = choose(d, 'Wizard');
  d.objs[b2].damage = 99; e.api.killCreature(d, b2);
  check('Bracelet: a Hero that died is not a Wizard any more (if it comes back)', !e.api.hasClass(d, b2, 'Wizard'));
}
// ---- Holy Nova and Flame Blast
{
  let s = game(['old-tombtongue', 'bonnie-big-back'], ['gutsmack', 'rix-the-ready'], ['holy-nova']);
  const bon = uidOf(s, 0, 'bonnie-big-back'); s.objs[bon].damage = 2; toHand(s, 0, 'holy-nova');
  s = e.apply(s, find(s, a => a.type === 'play' && e.def(s, a.uid).id === 'holy-nova' && a.target === uidOf(s, 0, 'old-tombtongue')));
  s = done(toReaction(s));
  check('Holy Nova: their Heroes take 1 magic (through Armor), yours heal 1', hp(s, uidOf(s, 1, 'gutsmack')) === 9 && hp(s, bon) === 9);
  let t = game(['morwen'], ['gutsmack', 'rix-the-ready'], ['flame-blast']); toHand(t, 0, 'flame-blast');
  t = e.apply(t, find(t, a => a.type === 'play' && e.def(t, a.uid).id === 'flame-blast'));
  t = choose(t, 'party1');
  t = done(toReaction(t));
  check('Flame Blast: both enemy Heroes take 2', hp(t, uidOf(t, 1, 'gutsmack')) === 8 && hp(t, uidOf(t, 1, 'rix-the-ready')) === 8);
  let u = game(['morwen'], ['gutsmack'], ['flame-blast']);
  const fb = toStash(u, 0, 'flame-blast');
  check('Flame Blast: castable from your Stash', !!find(u, a => a.type === 'stashPlay' && a.uid === fb));
}
// ---- Cloak of Sabotage: exhaust a face-down Trap to stop a Spell
{
  let s = game(['morwen'], ['zed-the-ripper'], ['flame-blast'], ['cloak-of-sabotage', 'bear-trap']);
  equip(s, 1, 'zed-the-ripper', 'cloak-of-sabotage'); toHand(s, 0, 'flame-blast');
  const tr = grab(s, 1, 'bear-trap'); s.players[1].traps.push(tr);
  s = e.apply(s, find(s, a => a.type === 'play' && e.def(s, a.uid).id === 'flame-blast'));
  s = choose(s, 'party1');
  s = toReaction(s);
  const sab = find(s, a => a.type === 'cardReaction' && a.mode === 'sabotage');
  check('Cloak of Sabotage offered against Flame Blast', !!sab);
  s = done(e.apply(s, sab));
  check('Sabotage: Bear Trap exhausted, Zed takes no damage', s.players[1].exhausted.includes(tr) && hp(s, uidOf(s, 1, 'zed-the-ripper')) === 10);
}
// ---- Traps: Bear Trap, Gummy Grenade, Alchemical Ambush, Decoy Dummy, Shadow Clone
{
  let s = game(['bonnie-big-back', 'rix-the-ready'], ['gutsmack'], ['zombie'], ['gummy-grenade']);
  const tr = grab(s, 1, 'gummy-grenade'); s.players[1].traps.push(tr);
  const gut = uidOf(s, 1, 'gutsmack');
  const n0 = s.log.length;
  s = toReaction(attack(s, uidOf(s, 0, 'bonnie-big-back'), gut));
  s = e.apply(s, find(s, a => a.type === 'spring' && a.uid === tr));
  s = done(choose(s, '0'));
  check('Gummy Grenade: the attack deals 0', took(s, gut, n0) === 0 && s.log.some(l => /Gummy Grenade stops/.test(l.text)));
  let t = game(['rix-the-ready'], ['zed-the-ripper'], ['zombie'], ['alchemical-ambush', 'decoy-dummy', 'shadow-clone']);
  const z = grab(t, 0, 'zombie'); t.players[0].party.push(z); e.api.creatureInit(t.objs[z]); t.objs[z].entered = 0;
  const am = grab(t, 1, 'alchemical-ambush'), dd = grab(t, 1, 'decoy-dummy'), sc = grab(t, 1, 'shadow-clone');
  t.players[1].traps.push(am, dd, sc);
  const zed = uidOf(t, 1, 'zed-the-ripper');
  t = attack(t, z, zed); t = toReaction(attack(t, uidOf(t, 0, 'rix-the-ready'), zed));
  t = e.apply(t, find(t, a => a.type === 'spring' && a.uid === am));
  check('Alchemical Ambush: the Zombie is a 1 Health Chicken', e.stats(t, z).maxHealth === 1 && e.stats(t, z).attack === 0);
  t = e.apply(t, find(t, a => a.type === 'spring' && a.uid === dd));
  const dummy = t.players[1].party.find(u => e.nameOf(t, u) === 'Target Dummy');
  check('Decoy Dummy: a Target Dummy that can Guard now', !!dummy && !!find(t, a => a.type === 'cardReaction' && a.mode === 'guard' && a.uid === dummy));
  t = e.apply(t, find(t, a => a.type === 'spring' && a.uid === sc));
  const L = t.players[1].loot;
  const c1 = find(t, a => a.type === 'counter' && a.uid === zed);
  check('Shadow Clone: Zed\'s Counterattacks are free', !!c1 && c1.free);
  t = e.apply(t, c1);
  check('Shadow Clone: a second Reaction for Zed, still free', t.players[1].loot === L && !!find(t, a => a.type === 'counter' && a.uid === zed));
  let b = game(['rix-the-ready'], ['gutsmack'], ['zombie'], ['bear-trap']);
  const z2 = grab(b, 0, 'zombie'); b.players[0].party.push(z2); e.api.creatureInit(b.objs[z2]); b.objs[z2].entered = 0;
  const bt = grab(b, 1, 'bear-trap'); b.players[1].traps.push(bt);
  const g2 = uidOf(b, 1, 'gutsmack');
  const m0 = b.log.length;
  b = toReaction(attack(b, z2, g2));
  b = e.apply(b, find(b, a => a.type === 'spring' && a.uid === bt));
  b = done(choose(b, z2));
  check('Bear Trap: the Zombie is defeated and its attack deals nothing', !b.players[0].party.includes(z2) && took(b, g2, m0) === 0);
}
// ---- Smithing Hammer: Armor back at the start of the opponent's turn too; Mana Gem draws
{
  let s = game(['bonnie-big-back'], ['gutsmack'], ['smithing-hammer']);
  equip(s, 0, 'bonnie-big-back', 'smithing-hammer');
  const bon = uidOf(s, 0, 'bonnie-big-back'); s.objs[bon].armorDmg = 3;
  s = e.apply(s, find(s, a => a.type === 'endTurn'));
  check('Smithing Hammer: Bonnie\'s Armor comes back at the start of the opponent\'s turn', s.active === 1 && e.armorNow(s, bon) === 3, { active: s.active, arm: e.armorNow(s, bon) });
  let t = game(['morwen'], ['gutsmack'], ['mana-gem', 'flame-blast']);
  equip(t, 0, 'morwen', 'mana-gem'); toHand(t, 0, 'flame-blast');
  const h = t.players[0].hand.length;
  t = e.apply(t, find(t, a => a.type === 'play' && e.def(t, a.uid).id === 'flame-blast'));
  check('Mana Gem: casting a Main Action Spell draws a card', t.players[0].hand.length === h); // -1 Flame Blast, +1 draw
}
// ---- Encounter damage and Armor (rules 2.8)
{
  const cfg = G.defaultConfig();
  check('2.8 defaults: Encounter damage hits Armor, Mitch\'s Dec 1 numbers', cfg.encounterIgnoresArmor === false && cfg.encounterDamage30 === true);
}
console.log(`\n${passes} passed, ${fails} failed.`);
process.exit(fails ? 1 : 0);
