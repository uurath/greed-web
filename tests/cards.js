// Rules checks for the placeholder cards, card Reactions (Guard, Hide, Gutsmack, Werebat),
// class Spells, Traps and the End Phase preview. Each test builds a small board by hand.
// Run: node tests/cards.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
['csv', 'data', 'config', 'engine', 'effects', 'bot', 'smartbot'].forEach(f => require(path.join(root, 'src', f + '.js')));
const G = globalThis.Greed;
const rd = f => fs.readFileSync(path.join(root, 'data', f), 'utf8');
// These checks are the 2.7 cards and rules (frozen copy in tests/fixtures/cards-2.7.csv), so they keep
// guarding the engine while the live cards change. The big item patch cards are in tests/items.js.
const db = G.loadData({ cards: fs.readFileSync(path.join(__dirname, 'fixtures', 'cards-2.7.csv'), 'utf8'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });
// startingHeroes 4 puts the listed starters straight into play, so each test controls the board.
// The Proposed 2.4 switches go back to the 2.3 rules here (these are card checks); they have their own checks below.
const OLD = { startingHeroes: 4, costPlus: 0, skipEmptyReaction: false, lastHeroRevive: false, roomsBeforeDraw: false, winLoot: 50, guildPerHeroes: 0, roomNewAfterDraw: false,
  encounterIgnoresArmor: true, encounterDamage30: false, stashEquipFree: false };
const e = G.createEngine(db, OLD);
const MIDS = ['enc-ambush-at-the-inn', 'enc-local-graveyard', 'enc-watch-house-on-fire', 'enc-the-dark-gates',
  'enc-castle-courtyard', 'enc-madman-s-pathway', 'enc-oozing-hallway', 'enc-slave-pens'];
const FILLER = Array(30).fill('helmet');

let fails = 0, passes = 0;
function check(name, ok, info) {
  if (ok) { passes++; console.log('ok  ', name); } else { fails++; console.log('FAIL', name, info === undefined ? '' : JSON.stringify(info)); }
}
function game(start0, start1, extra0, extra1) {
  const deck = (start, extra) => ({ start, main: (extra || []).concat(FILLER).slice(0, 36), ch1: 'enc-stockade', mids: MIDS, boss: 'enc-zayvrot-the-red-death' });
  let s = e.newGame({ seed: 7, decks: [deck(start0, extra0), deck(start1, extra1)], first: 0 });
  // to Player 1's second turn (turn 3), so attacks on Heroes are allowed, then wipe damage
  let guard = 0;
  while (!(s.turn === 3 && s.phase === 'precombat' && s.active === 0 && !s.pending) && guard++ < 60) {
    const A = e.legalActions(s);
    s = e.apply(s, A.find(a => a.type === 'dungeon' && a.mode === 'stay') || A.find(a => a.type === 'draw' && a.mode === 'none') ||
      A.find(a => a.type === 'endTurn') || A.find(a => a.type === 'doneReacting') || A[0]);
  }
  Object.values(s.objs).forEach(o => { if (o.conds) { o.damage = 0; o.armorDmg = 0; o.conds = []; } });
  s.players.forEach(P => { P.loot = 20; });
  return s;
}
const uidOf = (s, p, id, zone) => s.players[p][zone || 'party'].find(u => s.objs[u].id === id);
function toHand(s, p, id) { const P = s.players[p]; const u = P.hand.find(x => s.objs[x].id === id) || P.deck.find(x => s.objs[x].id === id); P.deck = P.deck.filter(x => x !== u); if (!P.hand.includes(u)) P.hand.push(u); return u; }
function fromAnywhere(s, p, id) { const P = s.players[p]; const u = P.deck.concat(P.hand).find(x => s.objs[x].id === id); P.deck = P.deck.filter(x => x !== u); P.hand = P.hand.filter(x => x !== u); return u; }
function equip(s, p, heroId, gearId) { const g = fromAnywhere(s, p, gearId); const h = uidOf(s, p, heroId); s.objs[h].gear.push(g); s.objs[g].attachedTo = h; return g; }
const find = (s, pred) => e.legalActions(s).find(pred);
const hp = (s, u) => e.health(s, u);
// combat damage a creature took in the last resolution, read from the log (Armor refreshes at the next Start Phase)
function tookCombat(s, u) { const n = e.nameOf(s, u); const l = [...s.log].reverse().find(x => x.text.startsWith(n + ' takes ') && x.text.includes('combat damage')); const m = l && l.text.match(/takes (\d+) combat/); return m ? +m[1] : 0; }
function attack(s, att, tgt) { return e.apply(s, find(s, a => a.type === 'attack' && a.uid === att && a.target === tgt)); }
function toReaction(s) { return e.apply(s, find(s, a => a.type === 'doneAttacking')); }
const done = s => e.apply(s, find(s, a => a.type === 'doneReacting'));
// Pick an option. A prompt with only one option is answered automatically, so then there is nothing to pick.
function choose(s, id) { const a = find(s, x => x.type === 'choose' && x.id === id); return a ? e.apply(s, a) : s; }
// No monsters in the way: clear both rooms so End Phase only does what the test sets up.
function clearRooms(s) { [0, 1].forEach(p => { const en = s.players[p].encounter; if (en) en.monsters.forEach(m => { s.objs[m].dead = true; }); }); return s; }

// ---- Guard (Buckler): a Hero takes the hit meant for another
{
  let s = game(['gutsmack', 'rix-the-ready'], ['bonnie-big-back', 'fili-fireforge'], [], ['buckler']);
  clearRooms(s);
  equip(s, 1, 'fili-fireforge', 'buckler');
  const gut = uidOf(s, 0, 'gutsmack'), bon = uidOf(s, 1, 'bonnie-big-back'), fili = uidOf(s, 1, 'fili-fireforge');
  s = toReaction(attack(s, gut, bon));
  const g = find(s, a => a.type === 'cardReaction' && a.mode === 'gearguard');
  check('Guard: Buckler offers to take the hit', !!g, e.legalActions(s).map(a => a.label));
  s = done(e.apply(s, g));
  check('Guard: the guarded Hero takes no damage', tookCombat(s, bon) === 0);
  check('Guard: the Guard Hero takes the 3 damage hit', tookCombat(s, fili) === 3, tookCombat(s, fili));
}
// ---- Guard is off while Disarmed
{
  let s = game(['gutsmack', 'rix-the-ready'], ['bonnie-big-back', 'fili-fireforge'], [], ['buckler']);
  clearRooms(s);
  equip(s, 1, 'fili-fireforge', 'buckler');
  s.objs[uidOf(s, 1, 'fili-fireforge')].conds.push({ name: 'Disarmed', until: null });
  s = toReaction(attack(s, uidOf(s, 0, 'gutsmack'), uidOf(s, 1, 'bonnie-big-back')));
  check('Guard: not offered while Disarmed', !find(s, a => a.type === 'cardReaction'));
}
// ---- Hide: 2 less from one attack
{
  let s = game(['bonnie-big-back', 'rix-the-ready'], ['gutsmack', 'fili-fireforge'], [], ['hide']);
  clearRooms(s);
  equip(s, 1, 'gutsmack', 'hide');
  const bon = uidOf(s, 0, 'bonnie-big-back'), gut = uidOf(s, 1, 'gutsmack');
  s = toReaction(attack(s, bon, gut));
  s = done(e.apply(s, find(s, a => a.type === 'cardReaction' && a.mode === 'hide')));
  const took = tookCombat(s, gut);
  check('Hide: 5 Attack hit deals 3', took === 3, { took });
}
// ---- Tower Shield: Guard, then 2 less total this turn
{
  let s = game(['bonnie-big-back', 'rix-the-ready'], ['gutsmack', 'fili-fireforge'], [], ['tower-shield']);
  clearRooms(s);
  equip(s, 1, 'gutsmack', 'tower-shield');
  const bon = uidOf(s, 0, 'bonnie-big-back'), gut = uidOf(s, 1, 'gutsmack'), fili = uidOf(s, 1, 'fili-fireforge');
  s = toReaction(attack(s, bon, fili));
  s = done(e.apply(s, find(s, a => a.type === 'cardReaction' && a.mode === 'gearguard')));
  const took = tookCombat(s, gut);
  check('Tower Shield: Gutsmack takes Bonnie\'s 5 as 3', took === 3, { took });
}
// ---- Gutsmack: send a hit to an undead creature
{
  let s = game(['bonnie-big-back', 'rix-the-ready'], ['gutsmack', 'fili-fireforge'], [], ['zombie']);
  clearRooms(s);
  const P = s.players[1]; const z = fromAnywhere(s, 1, 'zombie'); P.party.push(z);
  e.api.creatureInit(s.objs[z]); s.objs[z].entered = 0;
  const bon = uidOf(s, 0, 'bonnie-big-back'), fili = uidOf(s, 1, 'fili-fireforge');
  s = toReaction(attack(s, bon, fili));
  const r = find(s, a => a.type === 'cardReaction' && a.mode === 'gutsmack' && a.id === z);
  check('Gutsmack: can send the hit to the Zombie', !!r);
  const filiHp = hp(s, fili);
  s = done(e.apply(s, r));
  check('Gutsmack: Fili untouched, Zombie takes the hit', hp(s, fili) === filiHp && s.objs[z].damage > 0);
}
// ---- Werebat: Counterattacks can't target it (simplified text)
{
  let s = game(['werebat', 'rix-the-ready'], ['gutsmack', 'fili-fireforge']);
  clearRooms(s);
  const wb = uidOf(s, 0, 'werebat');
  s = toReaction(attack(s, wb, uidOf(s, 1, 'gutsmack')));
  check('Werebat: no Counterattack can target it', !find(s, a => a.type === 'counter' && a.target === wb));
}
// ---- Rusty Bear Trap: 3 damage to an attacker when damage lands
{
  let s = game(['bonnie-big-back', 'rix-the-ready'], ['gutsmack', 'fili-fireforge'], [], ['rusty-bear-trap']);
  clearRooms(s);
  const P = s.players[1]; const t = fromAnywhere(s, 1, 'rusty-bear-trap'); P.traps.push(t);
  const bon = uidOf(s, 0, 'bonnie-big-back');
  s = toReaction(attack(s, bon, uidOf(s, 1, 'gutsmack')));
  const loot = s.players[1].loot;
  s = e.apply(s, find(s, a => a.type === 'spring' && a.uid === t));
  check('Trap: springing costs 2 loot', s.players[1].loot === loot - 2);
  s = choose(s, bon);
  const before = e.armorNow(s, bon) + hp(s, bon);
  s = done(s);
  check('Trap: Bonnie takes 3', before - (e.armorNow(s, bon) + hp(s, bon)) === 3);
}
// ---- Spells: class Heroes only, Fireball through Armor, Phoenix +1
{
  let s = game(['gutsmack', 'rix-the-ready'], ['bonnie-big-back', 'fili-fireforge'], ['fireball']);
  toHand(s, 0, 'fireball');
  check('Fireball: Warriors can\'t cast it', !find(s, a => a.type === 'play' && e.def(s, a.uid).id === 'fireball'));
}
{ // Fireball (from Mitch, Nov 30 2026): Main Action, 1 damage to all Heroes per 5 loot the opponent is ahead
  let s = game(['phoenix', 'rix-the-ready'], ['bonnie-big-back', 'fili-fireforge'], ['fireball']);
  clearRooms(s);
  s.players[0].loot = 10; s.players[1].loot = 25;
  const fb = toHand(s, 0, 'fireball');
  const ph = uidOf(s, 0, 'phoenix'), rix = uidOf(s, 0, 'rix-the-ready'), fili = uidOf(s, 1, 'fili-fireforge'), bon = uidOf(s, 1, 'bonnie-big-back');
  const cast = find(s, a => a.type === 'play' && a.uid === fb && a.target === ph);
  check('Fireball: Phoenix can cast it', !!cast);
  s = e.apply(s, cast);
  check('Fireball: uses Phoenix\'s Main Action (so no Melee)', s.objs[ph].used.main === true && !find(s, a => a.type === 'attack' && a.uid === ph));
  const arm = e.armorNow(s, fili), h0 = [ph, rix, fili, bon].map(u => hp(s, u));
  check('Fireball: starts the Combat Phase, no damage yet', s.phase === 'combat' && hp(s, fili) === h0[2]);
  s = toReaction(s);
  check('Fireball: the defender gets a Reaction Phase', s.phase === 'reaction');
  s = done(s);
  // paid 3: 7 vs 25 = 18 ahead = 3 damage, +1 Phoenix = 4 to every Hero, through Armor
  const took = [ph, rix, fili, bon].map((u, i) => h0[i] - hp(s, u));
  check('Fireball: 18 loot behind = 3 damage +1 Phoenix to every Hero (both sides), through Armor', took.every(x => x === 4) && e.armorNow(s, fili) === arm, took);
}
{
  let s = game(['phoenix'], ['bonnie-big-back'], ['fireball']);
  clearRooms(s);
  s.players[0].loot = 20; s.players[1].loot = 26;
  const fb = toHand(s, 0, 'fireball'), ph = uidOf(s, 0, 'phoenix');
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === fb && a.target === ph));
  check('Fireball: less than 5 loot behind after paying (17 vs 26 is 9: 1 damage), still hits', (s.spellHits || []).length === 2 && s.spellHits.every(h => h.dmg === 2), s.spellHits);
  let t = game(['phoenix'], ['bonnie-big-back'], ['fireball']);
  t.players[0].loot = 20; t.players[1].loot = 20;
  const fb2 = toHand(t, 0, 'fireball');
  t = e.apply(t, find(t, a => a.type === 'play' && a.uid === fb2));
  check('Fireball: not behind = no damage, no combat', !(t.spellHits || []).length && t.phase === 'precombat' && t.log.some(l => /deals no damage/.test(l.text)));
}
{
  let s = game(['rix-the-ready', 'ghost-girl'], ['bonnie-big-back'], ['fireball']);
  const fb = toHand(s, 0, 'fireball');
  check('Ghost Girl: a Warrior may cast a Wizard Spell while she is in play', !!find(s, a => a.type === 'play' && a.uid === fb && a.target === uidOf(s, 0, 'rix-the-ready')));
}
{
  let s = game(['rix-the-ready', 'bonnie-big-back'], ['fili-fireforge', 'gutsmack'], ['heal']);
  s.players[0].party = s.players[0].party; // Warriors: no Priest
  const h = toHand(s, 0, 'heal');
  check('Heal: needs a Priest', !find(s, a => a.type === 'play' && a.uid === h));
}
{
  let s = game(['old-tombtongue', 'rix-the-ready'], ['bonnie-big-back', 'fili-fireforge'], ['heal']);
  const h = toHand(s, 0, 'heal'); const rix = uidOf(s, 0, 'rix-the-ready');
  s.objs[rix].damage = 6;
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === h));
  s = choose(s, rix);
  check('Heal: removes 4 damage', s.objs[rix].damage === 2);
}
{
  let s = game(['ashe-nightshade', 'rix-the-ready'], ['bonnie-big-back', 'fili-fireforge'], ['poison-strikes']);
  const ps = toHand(s, 0, 'poison-strikes'); const bon = uidOf(s, 1, 'bonnie-big-back');
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === ps));
  s = choose(s, bon);
  check('Poison Strikes: Bonnie is Poisoned', s.objs[bon].conds.some(c => c.name === 'Poisoned'));
}
// ---- Companions: Lynx Medic heals on play, Zombie plays from Stash with a Priest
{
  let s = game(['old-tombtongue', 'rix-the-ready'], ['bonnie-big-back', 'fili-fireforge'], ['lynx-medic', 'zombie']);
  const lynx = toHand(s, 0, 'lynx-medic'); const rix = uidOf(s, 0, 'rix-the-ready');
  s.objs[rix].damage = 5;
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === lynx));
  s = choose(s, rix);
  check('Lynx Medic: heals 3 on play', s.objs[rix].damage === 2);
  const P = s.players[0]; const z = fromAnywhere(s, 0, 'zombie'); P.stash.push(z);
  check('Zombie: playable from Stash with a Priest', !!find(s, a => a.type === 'stashPlay' && a.uid === z));
}
// ---- Playtest fixes (Nov 29 2026)
{ // Traps: setting one from hand is free, even with less loot than its cost. It's paid when sprung.
  let s = game(['bonnie-big-back', 'rix-the-ready'], ['gutsmack', 'fili-fireforge'], ['rusty-bear-trap']);
  const t = toHand(s, 0, 'rusty-bear-trap');
  s.players[0].loot = 1;
  const set = find(s, a => a.type === 'play' && a.uid === t);
  check('Trap: can be set with 1 loot', !!set);
  s = e.apply(s, set);
  check('Trap: setting it costs nothing', s.players[0].loot === 1 && s.players[0].traps.includes(t), s.players[0].loot);
}
{ // Same-name options get told apart (two copies of a Hero, with uniqueHeroes off)
  const e2 = G.createEngine(db, Object.assign({}, OLD, { uniqueHeroes: false }));
  const deck = (start, extra) => ({ start, main: (extra || []).concat(FILLER).slice(0, 36), ch1: 'enc-stockade', mids: MIDS, boss: 'enc-zayvrot-the-red-death' });
  let s = e2.newGame({ seed: 7, decks: [deck(['lizardman', 'lizardman']), deck(['bonnie-big-back'])], first: 0 });
  s.objs[s.players[0].party[1]].damage = 3;
  G.handlers.encounters['enc-ambush-at-the-inn'].onFlip(s, e2.api, 0);
  const opts = s.pending ? s.pending.options : [];
  check('Same-name targets have different labels', opts.length === 2 && new Set(opts.map(o => o.label)).size === 2, opts.map(o => o.label));
}
{ // A prompt with only a "No" button is answered for you (Rix the Ready with an empty Stash)
  let s = game(['bonnie-big-back'], ['gutsmack', 'fili-fireforge'], ['rix-the-ready']);
  s.players[0].stash = [];
  const r = toHand(s, 0, 'rix-the-ready');
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === r));
  check('One-option prompt: Rix with an empty Stash doesn\'t stop to ask', !s.pending && s.players[0].party.includes(r), s.pending && s.pending.prompt);
}
// ---- End Phase preview matches what really happens when nobody reacts
{
  let agree = 0, total = 0;
  const rnd = (() => { let r = 3; return () => { r = (r * 1103515245 + 12345) % 2147483648; return r / 2147483648; }; })();
  require(path.join(root, 'src', 'bot.js'));
  const e2 = G.createEngine(db, {});
  for (let g = 0; g < 40; g++) {
    let s = e2.newGame({ seed: 900 + g });
    let n = 0;
    while (!s.winner && n++ < 3000) {
      if (s.phase === 'precombat' && !s.pending && total < 400) {
        const pv = e2.previewEnd(s);
        const end = e2.legalActions(s).find(a => a.type === 'endTurn');
        let t = e2.apply(s, end);
        let guard = 0;
        while (t.phase === 'reaction' && guard++ < 5) t = e2.apply(t, e2.legalActions(t).find(a => a.type === 'doneReacting'));
        if (pv && !t.pending && !pv.stopped) {
          total++;
          // the next player's Start Phase also runs: +1 loot, plus Guild loot (Proposed 2.4, 1 per 2 Guild Heroes)
          const startGain = q => 1 + Math.floor(t.players[q].party.filter(u => { const d = e2.def(t, u); return d && d.type === 'Hero' && d.tribeBase === 'Guild'; }).length / 2);
          const lootSame = [0, 1].every(q => t.players[q].loot - s.players[q].loot === pv.loot[q] + (t.turn > s.turn && t.active === q && !t.winner ? startGain(q) : 0));
          if (lootSame) agree++; else if (process.env.DEBUG) console.log('mismatch', g, s.turn, pv.loot, [0,1].map(q => t.players[q].loot - s.players[q].loot), t.log.slice(-25).map(l => l.text));
        }
      }
      s = e2.apply(s, G.randomBot(e2, s, rnd));
    }
  }
  check(`End Phase preview: loot matches the real End Phase (${agree}/${total})`, total > 50 && agree === total, { agree, total });
}
// ---------- mulligan (Proposed 2.4, Pokemon style) ----------
{
  // 1 Hero to pick + 1 more Hero buried in 38 filler: most opening hands have no Hero
  const mk = (cfg) => G.createEngine(db, Object.assign({ startingHeroes: 1 }, cfg));
  const deck = () => ({ start: ['gutsmack', 'fili-fireforge', 'helmet', 'helmet'], main: Array(36).fill('helmet'), ch1: 'enc-stockade', mids: MIDS, boss: 'enc-zayvrot-the-red-death' });
  const isHero = (en, s, u) => en.def(s, u).type === 'Hero';
  const setup = (en, seed, pick) => { // each player picks Gutsmack, then answer mulligans with `pick`
    let s = en.newGame({ seed, decks: [deck(), deck()], first: 0 });
    let guard = 0;
    while (s.phase === 'setup' && guard++ < 200) {
      const A = en.legalActions(s);
      const a = s.pending.handler === 'pickStarter' ? A.find(x => en.def(s, x.id).id === 'gutsmack') : pick(A);
      s = en.apply(s, a);
    }
    return s;
  };
  const on = mk({}), off = mk({ mulligan: false });
  let forced = 0, games = 0, bonusOk = true, heroOk = true, logOk = true;
  for (let seed = 1; seed <= 40; seed++) {
    const s = setup(on, seed, A => A.find(a => a.id === 'mulligan') || A[0]);
    games++;
    const m = s.setup.mull;
    if (m[0] + m[1]) forced++;
    s.players.forEach((P, p) => { if (!P.hand.concat(P.deck).some(u => isHero(on, s, u))) return; if (!P.hand.some(u => isHero(on, s, u)) && P.deck.some(u => isHero(on, s, u))) heroOk = false; });
    // first player skips the turn-1 draw, so hand = 7 + extra for both at turn 1
    const extra = [m[1], m[0]]; // every mulligan gives the opponent 1 card (Jacob, Nov 29 2026)
    if (s.players.some((P, p) => P.hand.length !== 7 + extra[p])) bonusOk = false;
    if ((m[0] || m[1]) && !s.log.some(l => /mulligans and reveals/.test(l.text))) logOk = false;
  }
  check(`Mulligan: some opening hands mulligan (${forced} of ${games} games)`, forced > 5, forced);
  check('Mulligan: nobody starts turn 1 without a Hero in hand while their deck still has one', heroOk);
  check('Mulligan: the opponent starts with 1 extra card per mulligan taken', bonusOk);
  check('Mulligan: the log shows the revealed hand', logOk);
  // off = the old setup, card for card
  const a = setup(off, 5, A => A[0]), b = mk({ mulligan: false, mulliganByChoice: true });
  check('Mulligan off: no mulligan prompts and 7 cards each', a.players.every(P => P.hand.length === 7) && !a.log.some(l => /mulligan/i.test(l.text)));
  let sd = 1, noM = null;
  for (; sd <= 40; sd++) { noM = setup(on, sd, A => A[0]); if (!noM.setup.mull[0] && !noM.setup.mull[1]) break; }
  const same = setup(off, sd, A => A[0]);
  if (sd <= 40) check('Mulligan on, no mulligan needed: same game as with it off', JSON.stringify(noM.players.map(P => P.hand)) === JSON.stringify(same.players.map(P => P.hand)) && noM.rng === same.rng);
  // by choice: a hand with a Hero may still mulligan once
  const ch = mk({ mulliganByChoice: true });
  let s = ch.newGame({ seed: 11, decks: [deck(), deck()], first: 0 });
  let sawChoice = false, guard = 0;
  while (s.phase === 'setup' && guard++ < 200) {
    const A = ch.legalActions(s);
    if (s.pending.handler === 'mulligan' && !s.pending.ctx.forced) { sawChoice = true; check('Mulligan by choice: Keep and Mulligan offered', A.length === 2 && A[0].id === 'keep'); }
    s = ch.apply(s, s.pending.handler === 'pickStarter' ? A.find(x => ch.def(s, x.id).id === 'gutsmack') : (A.find(x => x.id === 'keep') || A[0]));
  }
  check('Mulligan by choice: offered when a hand has a Hero', sawChoice);
  // on by default (Jacob, Nov 29 2026): one by-choice mulligan, and the opponent still gets the extra card
  check('Mulligan by choice: on by default', on.cfg.mulliganByChoice === true);
  let okOnce = true, okExtra = true, took = 0;
  for (let seed = 1; seed <= 40; seed++) {
    let t = on.newGame({ seed, decks: [deck(), deck()], first: 0 }), offers = [0, 0], chose = [false, false], g = 0;
    while (t.phase === 'setup' && g++ < 200) {
      const A = on.legalActions(t), pd = t.pending;
      let a;
      if (pd.handler === 'pickStarter') a = A.find(x => on.def(t, x.id).id === 'gutsmack');
      else if (!pd.ctx.forced) { offers[pd.player]++; a = A.find(x => x.id === 'mulligan'); chose[pd.player] = true; }
      else a = A[0];
      t = on.apply(t, a);
    }
    if (offers.some(n => n > 1)) okOnce = false;
    if (chose[0] || chose[1]) took++;
    const m = t.setup.mull;
    if (t.players.some((P, p) => P.hand.length !== 7 + m[1 - p])) okExtra = false;
  }
  check(`Mulligan by choice: offered at most once per player (${took} of 40 games took one)`, okOnce && took > 5);
  check('Mulligan by choice: the opponent draws 1 extra card for it', okExtra);
}
// ---------- Proposed 2.4, round 2 (Jacob, Nov 29 2026) ----------
{
  const NEW = G.createEngine(db, { startingHeroes: 4 });
  const deck = () => ({ start: ['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'], main: FILLER.concat(['helmet', 'helmet', 'helmet', 'helmet', 'helmet', 'helmet']).slice(0, 36), ch1: 'enc-stockade', mids: MIDS, boss: 'enc-zayvrot-the-red-death' });
  let s = NEW.newGame({ seed: 3, decks: [deck(), deck()], first: 0 });
  const L = s.log.map(l => l.text);
  const flipAt = L.findIndex(x => / flips Stockade/.test(x)), drawAt = L.findIndex(x => /'s party:/.test(x));
  check('Rooms flip before the opening draw', flipAt >= 0 && drawAt > flipAt, { flipAt, drawAt });
  const OLDE = G.createEngine(db, OLD);
  const s2 = OLDE.newGame({ seed: 3, decks: [deck(), deck()], first: 0 });
  const L2 = s2.log.map(l => l.text);
  check('Rooms flip after the draw with the switch off (2.3)', L2.findIndex(x => / flips Stockade/.test(x)) > L2.findIndex(x => /'s party:/.test(x)));
  check('75 loot to win by default', NEW.cfg.winLoot === 75);
  // costs: +1 to play, Heroes unchanged, exhaust pays half the printed cost
  const P = s.players[0];
  const helm = P.hand.concat(P.deck).find(u => s.objs[u].id === 'helmet');
  check('Cards cost 1 more to play', NEW.api.cost(s, helm, 0) === OLDE.api.cost(s, helm, 0) + 1, [NEW.api.cost(s, helm, 0), OLDE.api.cost(s, helm, 0)]);
  check('Heroes cost the same', NEW.api.cost(s, P.party[0], 0) === OLDE.api.cost(s, P.party[0], 0));
  // revive: kill all of Player 1's Heroes in the End Phase and pay to keep one
  s = game(['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'], ['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back']);
  const RE = G.createEngine(db, Object.assign({}, OLD, { lastHeroRevive: true, reviveCost: 3 }));
  s.players[0].party.forEach(u => { s.objs[u].damage = 99; });
  s = RE.apply(s, RE.legalActions(s).find(a => a.type === 'endTurn'));
  const pr = s.pending;
  check('Last Hero: the owner is asked to pay to save one', pr && pr.handler === 'reviveHero' && pr.player === 0 && pr.options.length === 5, pr && pr.options.map(o => o.label));
  const before = s.players[0].loot, target = pr.options[1].id;
  s = RE.apply(s, { type: 'choose', id: target });
  const alive = s.players[0].party.filter(u => RE.alive(s, u));
  check('Last Hero: one Hero is saved at half Health, the rest die, 3 loot paid', alive.length === 1 && alive[0] === target && RE.health(s, target) === 5 && before - s.players[0].loot >= 3, { alive: alive.length, hp: RE.health(s, target), paid: before - s.players[0].loot });
  // not asked while another Hero survives
  s = game(['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'], ['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back']);
  s.objs[s.players[0].party[0]].damage = 99;
  s = RE.apply(s, RE.legalActions(s).find(a => a.type === 'endTurn'));
  check('Last Hero: no offer while another Hero lives', !s.pending || s.pending.handler !== 'reviveHero');
  // skip an empty Reaction Phase: defender broke with no Traps and no Reaction cards
  const SK = G.createEngine(db, Object.assign({}, OLD, { skipEmptyReaction: true }));
  s = game(['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'], ['rix-the-ready', 'bonnie-big-back', 'morwen', 'phoenix']);
  s.players[1].loot = 1; s.players[1].hand = []; s.players[1].traps = [];
  const atk = SK.legalActions(s).find(a => a.type === 'attack' && s.objs[a.target] && s.objs[a.target].owner === 1);
  s = SK.apply(s, atk); s = SK.apply(s, SK.legalActions(s).find(a => a.type === 'doneAttacking'));
  check('Reaction Phase is skipped when the defender has nothing to react with', s.phase !== 'reaction' && s.log.some(l => /has no Reactions, so it is skipped/.test(l.text)), s.phase);
  s = game(['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back'], ['gutsmack', 'fili-fireforge', 'rix-the-ready', 'bonnie-big-back']);
  s = SK.apply(s, SK.legalActions(s).find(a => a.type === 'attack' && s.objs[a.target] && s.objs[a.target].owner === 1));
  s = SK.apply(s, SK.legalActions(s).find(a => a.type === 'doneAttacking'));
  check('Reaction Phase still happens when the defender can Counterattack', s.phase === 'reaction');
}

// ---------- Proposed 2.4, from Mitch (Nov 29 2026): room timing and the Guild hotfix ----------
{
  // Step a game with a plain policy: stay in rooms, draw without stashing, end turns.
  const step = (en, s) => { const A = en.legalActions(s); return en.apply(s, A.find(a => a.type === 'dungeon' && a.mode === 'stay') || A.find(a => a.type === 'draw' && a.mode === 'none') || A.find(a => a.type === 'endTurn') || A.find(a => a.type === 'doneReacting') || A[0]); };
  const deck = (start, ch1, extra) => ({ start, main: (extra || []).concat(['footmen', 'footmen', 'footmen']).concat(FILLER).concat(Array(6).fill('helmet')).slice(0, 36), ch1, mids: MIDS, boss: 'enc-zayvrot-the-red-death' });
  const ROOM = G.createEngine(db, { startingHeroes: 4 });
  let s = ROOM.newGame({ seed: 5, decks: [deck(['gutsmack', 'rix-the-ready'], 'enc-stockade'), deck(['gutsmack', 'rix-the-ready'], 'enc-stockade')], first: 0 });
  let L = s.log.map(l => l.text);
  const party0 = L.findIndex(x => /'s party:/.test(x)), wait0 = L.findIndex(x => /New Encounter waits for Player 1's 1st turn/.test(x));
  check('Room timing: Stockade flips at setup, its New Encounter waits (nothing looked at before the opening hand)', wait0 >= 0 && wait0 < party0 && L.findIndex(x => /^Looks at/.test(x)) > L.indexOf('--- Turn 1: Player 1 ---'), L.slice(0, 12));
  while (!(s.turn === 2 && s.phase === 'precombat') && s.turn < 4) s = step(ROOM, s);
  L = s.log.map(l => l.text);
  const t1 = L.indexOf('--- Turn 1: Player 1 ---'), t2 = L.indexOf('--- Turn 2: Player 2 ---');
  const look1 = L.findIndex(x => /^Looks at/.test(x)), look2 = L.findIndex((x, i) => i > look1 && /^Looks at/.test(x));
  const draw2 = L.findIndex((x, i) => i > t2 && x === 'Player 2 draws 1 card.');
  check('Room timing: Player 1 looks at the top 3 on turn 1 (the first player has no Draw Phase)', t1 >= 0 && look1 > t1 && look1 < t2, { t1, look1, t2 });
  check('Room timing: Player 2 looks at the top 3 on turn 2, right after their Draw Phase', draw2 > t2 && look2 > draw2, { t2, draw2, look2 });
  check('Room timing: Stockade still works (Companions stashed)', s.players.every(P => P.stash.some(u => s.objs[u].id === 'footmen')) || L.some(x => /is stashed \(Companion\)/.test(x)));
  const ROOM0 = G.createEngine(db, { startingHeroes: 4, roomNewAfterDraw: false });
  const s0 = ROOM0.newGame({ seed: 5, decks: [deck(['gutsmack'], 'enc-stockade'), deck(['gutsmack'], 'enc-stockade')], first: 0 });
  const L0 = s0.log.map(l => l.text);
  check('Room timing off: the look happens at setup, before the opening hand', L0.findIndex(x => /^Looks at/.test(x)) >= 0 && L0.findIndex(x => /^Looks at/.test(x)) < L0.findIndex(x => /'s party:/.test(x)));

  // Guild: count the Start Phase loot on Player 1's 2nd turn (turn 3)
  const guildGain = (cfg, start, extra) => {
    const en = G.createEngine(db, Object.assign({ startingHeroes: 4, roomsBeforeDraw: false }, cfg));
    let t = en.newGame({ seed: 9, decks: [deck(start, 'enc-stockade', extra), deck(['gutsmack'], 'enc-stockade')], first: 0 });
    while (t.turn < 3 && !t.winner) t = step(en, t);
    while (!(t.turn === 3 && t.phase === 'precombat') && !t.winner) t = step(en, t);
    const lines = t.log.filter(l => /^Player 1 gains? \d+ loot \(Guild/.test(l.text) || /Guild/.test(l.text) && /gain/.test(l.text)).map(l => l.text);
    return lines;
  };
  const sum = lines => lines.reduce((n, x) => n + (+((x.match(/gains? (\d+)/) || [0, 0])[1])), 0);
  const g4 = guildGain({}, ['fili-fireforge', 'bonnie-big-back', 'zed-the-ripper', 'morwen']);
  const g3 = guildGain({}, ['fili-fireforge', 'bonnie-big-back', 'zed-the-ripper', 'gutsmack']);
  const g2same = guildGain({}, ['fili-fireforge', 'luva-lightfist', 'gutsmack']);
  const g1 = guildGain({}, ['fili-fireforge', 'gutsmack']);
  check('Guild: 4 Guild Heroes = +2 loot each Start Phase (turns 1 and 3)', sum(g4) === 4 && g4.every(x => /Guild: 4 Guild Heroes/.test(x)), g4);
  check('Guild: 3 Guild Heroes = +1 loot', sum(g3) === 2, g3);
  check('Guild: 2 Heroes of the same race (2 Dwarves) still count', sum(g2same) === 2, g2same);
  check('Guild: 1 Guild Hero = nothing', sum(g1) === 0, g1);
  // a Guild Companion (Footmen) doesn't count: give Player 1 a Footmen in play next to 1 Guild Hero
  {
    const en = G.createEngine(db, { startingHeroes: 4, roomsBeforeDraw: false });
    let t = en.newGame({ seed: 9, decks: [deck(['fili-fireforge', 'footmen'], 'enc-stockade'), deck(['gutsmack'], 'enc-stockade')], first: 0 });
    while (!(t.turn === 3 && t.phase === 'precombat') && !t.winner) t = step(en, t);
    const comp = t.players[0].party.some(u => t.objs[u].id === 'footmen');
    check('Guild: a Guild Companion does not count toward the 2', comp && !t.log.some(l => /Guild/.test(l.text) && /gain/.test(l.text)), t.log.filter(l => /Guild/.test(l.text)).map(l => l.text));
  }
  const gOld = guildGain({ guildPerHeroes: 0 }, ['fili-fireforge', 'bonnie-big-back', 'gutsmack']);
  check('Guild switch off (2.3): 1 loot per different race at the end of the turn', gOld.length >= 1 && gOld.every(x => /Guild: Dwarf, Halfling/.test(x)), gOld);
}
// Disarmed (doc: "attached Items have no effect. Disarmed does not affect Armor."): Gear Attack goes, Gear Armor stays
{
  const s0 = game(['gutsmack'], ['zed-the-ripper'], [], ['helmet', 'one-handed-sword']);
  const z = uidOf(s0, 1, 'zed-the-ripper');
  equip(s0, 1, 'zed-the-ripper', 'helmet'); equip(s0, 1, 'zed-the-ripper', 'one-handed-sword');
  const before = e.stats(s0, z);
  s0.objs[z].conds.push({ name: 'Disarmed', until: null });
  const after = e.stats(s0, z);
  check('Disarmed: Gear Attack is switched off', after.attack === before.attack - 2, { before, after });
  check('Disarmed: Gear Armor still counts', after.armorMax === before.armorMax, { before, after });
}
// Fili Fireforge (rules 2.6, Jacob Nov 30 2026): +1 damage per Gear, none while Disarmed
{
  const filiHit = disarm => {
    let s = game(['fili-fireforge', 'rix-the-ready'], ['gutsmack', 'bonnie-big-back'], ['helmet', 'helmet']);
    clearRooms(s);
    const f = uidOf(s, 0, 'fili-fireforge'), gut = uidOf(s, 1, 'gutsmack');
    equip(s, 0, 'fili-fireforge', 'helmet'); equip(s, 0, 'fili-fireforge', 'helmet');
    if (disarm) s.objs[f].conds.push({ name: 'Disarmed', until: null });
    s = toReaction(attack(s, f, gut));
    while (find(s, a => a.type === 'doneReacting')) s = done(s);
    return tookCombat(s, gut);
  };
  const normal = filiHit(false), dis = filiHit(true);
  check('Fili: +1 damage for each Gear (2 Gear = +2)', normal - dis === 2, { normal, dis });
  check('Fili: no Gear bonus while Disarmed', dis > 0 && dis === normal - 2, { normal, dis });
}
// Worm the Avarice (Nov 30 2026 fix): "Play Hero" and "Set face down as a Trap" are two different moves
{
  const s0 = game(['gutsmack'], ['zed-the-ripper'], ['worm-the-avarice']);
  const w = toHand(s0, 0, 'worm-the-avarice');
  const asHero = find(s0, a => a.type === 'play' && a.uid === w && !a.asTrap);
  const asTrap = find(s0, a => a.type === 'play' && a.uid === w && a.asTrap);
  check('Worm: both moves are offered', !!asHero && !!asTrap, e.legalActions(s0).filter(a => a.uid === w).map(a => a.label));
  if (asHero && asTrap) {
    const h = e.apply(s0, asHero), t = e.apply(s0, asTrap);
    check('Worm: Play Hero puts it in the Party Zone', e.zoneOf(h, w) === 'party', e.zoneOf(h, w));
    check('Worm: Set face down puts it in your Traps', e.zoneOf(t, w) === 'traps', e.zoneOf(t, w));
    check('Worm: the two moves have different keys', G.moveKey(asHero) !== G.moveKey(asTrap));
  }
}
// Room look-ups (Lightfist Inn, Fireforge Tavern, Stockade): only the owner reads which cards they looked at
{
  const en = G.createEngine(db, { startingHeroes: 4, roomsBeforeDraw: false });
  let t = en.newGame({ seed: 5, decks: [{ start: ['gutsmack'], main: FILLER.concat(Array(6).fill('helmet')), ch1: 'enc-lightfist-inn', mids: MIDS, boss: 'enc-zayvrot-the-red-death' },
    { start: ['zed-the-ripper'], main: FILLER.concat(Array(6).fill('helmet')), ch1: 'enc-stockade', mids: MIDS, boss: 'enc-zayvrot-the-red-death' }], first: 0 });
  const looks = t.log.filter(l => /^Looks at/.test(l.text));
  check('Room look-up: each look is logged as private to its owner', looks.length === 2 && looks.every(l => (l.only === 0 || l.only === 1) && l.only === l.p && /looks at the top 3 cards/.test(l.pub) && !/Helmet/.test(l.pub)), looks);
}
// ===== Mitch's reports and Proposed 2.7 (Nov 30 2026) =====
// End the turn with no attacks and run the End Phase up to the first prompt
const endTurn = s => e.apply(s, find(s, a => a.type === 'endTurn'));
function toStash(s, p, id) { const P = s.players[p]; const u = P.stash.find(x => s.objs[x].id === id) || fromAnywhere(s, p, id); if (!P.stash.includes(u)) P.stash.push(u); return u; }
// Ashe Nightshade: Quick Action (from Mitch, Nov 30 2026)
{
  let s = game(['ashe-nightshade'], ['bonnie-big-back'], ['sickle']);
  const ashe = uidOf(s, 0, 'ashe-nightshade'), sk = toHand(s, 0, 'sickle');
  const ab = find(s, a => a.type === 'ability' && a.mode === 'ashe-nightshade');
  check('Ashe: her Action shows up as a Quick Action move', !!ab, e.legalActions(s).filter(a => a.source === ashe).map(a => a.label));
  s = e.apply(s, ab);
  s = choose(s, sk);
  check('Ashe: the card is stashed and both players lose 2 loot', s.players[0].stash.includes(sk) && s.players[0].loot === 18 && s.players[1].loot === 18, s.players.map(P => P.loot));
  check('Ashe: it used her Quick Action, so not twice a turn', s.objs[ashe].used.quick && !find(s, a => a.type === 'ability' && a.mode === 'ashe-nightshade'));
  check('Ashe: she can still make her Main Action, Melee', !!find(s, a => a.type === 'attack' && a.uid === ashe));
}
// Bonnie Big Back: Main Action, Equip (1) to this Hero
{
  let s = game(['bonnie-big-back'], ['gutsmack'], ['one-handed-sword']);
  const bon = uidOf(s, 0, 'bonnie-big-back'), sw = fromAnywhere(s, 0, 'one-handed-sword');
  s.players[0].stash.push(sw);
  const ab = find(s, a => a.type === 'ability' && a.mode === 'bonnie-big-back');
  check('Bonnie: Main Action, Equip (1) shows up with Gear in the Stash', !!ab);
  s = e.apply(s, ab);
  check('Bonnie: sword equipped for 1 loot (2 - 1), Main Action used', s.objs[bon].gear.includes(sw) && s.players[0].loot === 19 && s.objs[bon].used.main && !find(s, a => a.type === 'attack' && a.uid === bon), s.players[0].loot);
}
// Proposed 2.7: only 1 copy of each Hero in your Party Zone
{
  const s = game(['gutsmack'], ['bonnie-big-back'], ['gutsmack']);
  const g2 = s.players[0].hand.concat(s.players[0].deck).find(u => s.objs[u].id === 'gutsmack' && !s.players[0].party.includes(u));
  toHand(s, 0, 'gutsmack');
  check('Unique Heroes: a 2nd Gutsmack can\'t be played', !find(s, a => a.type === 'play' && a.uid === g2));
  check('Unique Heroes: the card says why', /1 copy of each Hero/.test(e.whyNot(s, g2)), e.whyNot(s, g2));
  const e2 = G.createEngine(db, Object.assign({}, OLD, { uniqueHeroes: false }));
  check('Unique Heroes off: the 2nd copy can be played', !!e2.legalActions(s).find(a => a.type === 'play' && a.uid === g2));
}
// Proposed 2.7: Heroes can't be stashed
{
  let s = game(['gutsmack'], ['bonnie-big-back'], ['rix-the-ready', 'backpack']);
  const rix = toHand(s, 0, 'rix-the-ready'), bp = toHand(s, 0, 'backpack');
  s.phase = 'draw';
  const A = e.legalActions(s);
  check('No stash: the Draw Phase offers exhaust but not stash for a Hero', !A.some(a => a.mode === 'stash' && a.uid === rix) && A.some(a => a.mode === 'exhaust' && a.uid === rix));
  s.phase = 'precombat';
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === bp));
  check('No stash: Backpack doesn\'t offer the Hero', !s.pending || !s.pending.options.some(o => o.id === rix), s.pending && s.pending.options);
}
// Draw Phase exhaust: half the cost to play before discounts (Proposed 2.7), never lowered by Fili
{
  const eP = G.createEngine(db, Object.assign({}, OLD, { costPlus: 1, exhaustPlayCost: true }));
  const eD = G.createEngine(db, Object.assign({}, OLD, { costPlus: 1, exhaustPlayCost: false }));
  const s = game(['fili-fireforge'], ['bonnie-big-back'], ['full-plate', 'gladiator']);
  const fp = toHand(s, 0, 'full-plate'), gl = toHand(s, 0, 'gladiator');
  check('Exhaust: Full-plate (printed 3, shows 4) gives 2 with exhaustPlayCost', eP.api.exhaustValue(s, fp) === 2, eP.api.exhaustValue(s, fp));
  check('Exhaust: Gladiator (printed 4, shows 5) gives 2', eP.api.exhaustValue(s, gl) === 2);
  check('Exhaust: the 2.6 rule (half printed) gives 1 for Full-plate, even with Fili in play', eD.api.exhaustValue(s, fp) === 1);
  check('Fili: Gear costs 1 less to play (Full-plate 3 + 1 test - 1 = 3), and the coin compares to 4', eP.api.cost(s, fp, 0) === 3 && eP.listCost(s, fp) === 4);
  s.phase = 'draw';
  check('Exhaust: the move label says 2 loot', eP.legalActions(s).some(a => a.mode === 'exhaust' && a.uid === fp && /for 2 loot/.test(a.label)));
}
// "Can't play it now" reasons (Mitch: Full-plate and Stash Actions not working)
{
  let s = game(['zed-the-ripper'], ['bonnie-big-back'], ['full-plate', 'helmet']);
  const fp = toHand(s, 0, 'full-plate');
  check('Why not: Full-plate with no Warrior says Warrior only', /Warrior only/.test(e.whyNot(s, fp)), e.whyNot(s, fp));
  let t = game(['rix-the-ready'], ['bonnie-big-back'], ['full-plate', 'battle-axe']);
  const fp2 = toStash(t, 0, 'full-plate');
  check('Stash Action: Full-plate in the Stash can be equipped to a Warrior', !!find(t, a => a.type === 'stashPlay' && a.uid === fp2));
  const ax = toHand(t, 0, 'battle-axe');
  t = e.apply(t, find(t, a => a.type === 'play' && a.uid === ax)); // uses Rix's Quick Action
  check('Why not: after the Quick Action is used, the Stash card says so', !find(t, a => a.uid === fp2) && /Quick Action/.test(e.whyNot(t, fp2)), e.whyNot(t, fp2));
  const sk = toStash(t, 0, 'helmet');
  check('Why not: a Stash card with no Stash Action says which cards can be played from the Stash', /Only some cards/.test(e.whyNot(t, sk)), e.whyNot(t, sk));
}
// ---- Mitch's Neutral Heroes (Neutral Cards doc, Nov 30 2026)
{
  const s = game(['ghost-boy', 'ghost-girl'], ['bonnie-big-back']);
  check('Ghost Boy: +2 Attack while you control Ghost Girl (2 + 2)', e.stats(s, uidOf(s, 0, 'ghost-boy')).attack === 4);
  const t = game(['ghost-boy'], ['bonnie-big-back']);
  check('Ghost Boy: 2 Attack alone', e.stats(t, uidOf(t, 0, 'ghost-boy')).attack === 2);
}
{
  let s = game(['krag-the-crabman'], ['bonnie-big-back'], ['ghost-girl', 'ghost-boy']);
  const gg = toHand(s, 0, 'ghost-girl');
  const P0 = s.players[0], gb = P0.hand.concat(P0.deck).find(u => s.objs[u].id === 'ghost-boy');
  P0.hand = P0.hand.filter(u => u !== gb); P0.deck = P0.deck.filter(u => u !== gb); P0.deck.push(gb); // Ghost Boy waits in the deck
  const h0 = s.players[0].hand.length;
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === gg));
  if (s.pending && s.pending.handler === 'ghostBoy') s = e.apply(s, find(s, a => a.type === 'choose'));
  check('Ghost Girl On Play: Ghost Boy comes into play from the deck', s.players[0].party.some(u => s.objs[u].id === 'ghost-boy'));
  check('Ghost Girl On Play: you draw for each Hero (hand -1 +1 +1)', s.players[0].hand.length === h0 + 1, s.players[0].hand.length - h0);
}
{
  let s = game(['gutsmack'], ['lizardman-priest'], []);
  clearRooms(s);
  G.handlers.cards['lizardman-priest'].onPlay(s, e.api, 1);
  const sol = s.players[1].party.find(u => s.objs[u].kind === 'token');
  const st = sol && e.stats(s, sol);
  check('Lizardman Priest On Play: a 4 Health, 0 Attack, 4 Armor Beast Soldier', !!sol && st.maxHealth === 4 && st.attack === 0 && st.armorMax === 4 && e.def(s, sol).tribeBase === 'Beast');
  const lp = uidOf(s, 1, 'lizardman-priest'), gut = uidOf(s, 0, 'gutsmack');
  s.objs[lp].damage = 5;
  s = toReaction(attack(s, gut, lp));
  const g = find(s, a => a.type === 'cardReaction' && a.mode === 'guard' && a.uid === sol);
  check('Soldier: Guard 1 offers to take the hit on the Lizardman Priest', !!g, e.legalActions(s).map(a => a.label));
  const heal = find(s, a => a.type === 'cardReaction' && a.mode === 'lizardman-priest' && a.id === lp);
  check('Lizardman Priest: Reaction, heal a creature by 3', !!heal);
  s = e.apply(s, heal);
  check('Lizardman Priest: healed 3 (5 damage to 2)', s.objs[lp].damage === 2, s.objs[lp].damage);
  s = done(e.apply(s, g));
  check('Soldier: Guard 1 takes the 3 damage hit, 1 less (2 to its Armor)', tookCombat(s, sol) === 2 && tookCombat(s, lp) === 0, { sol: tookCombat(s, sol) });
}
{
  let s = game(['turtle-sage', 'krag-the-crabman'], ['bonnie-big-back'], []);
  clearRooms(s);
  const ts = uidOf(s, 0, 'turtle-sage'), krag = uidOf(s, 0, 'krag-the-crabman');
  s.objs[ts].damage = 10;
  s = endTurn(s);
  check('Turtle Sage On Death: asks to attach its Armor for 1 loot', s.pending && s.pending.handler === 'turtleShell' && s.pending.player === 0, s.pending && s.pending.prompt);
  const before = s.players[0].loot, arm0 = e.stats(s, krag).armorMax;
  s = choose(s, krag);
  check('Turtle Sage On Death: +2 Armor on Krag for 1 loot', e.stats(s, krag).armorMax === arm0 + 2 && s.players[0].loot === before - 1, { arm: e.stats(s, krag).armorMax, loot: s.players[0].loot - before });
}
{
  let s = game(['ghoul-knight'], ['bonnie-big-back'], ['zombie', 'zombie']);
  clearRooms(s);
  const z = toStash(s, 0, 'zombie');
  const z2 = toStash(s, 0, 'zombie');
  const gk = uidOf(s, 0, 'ghoul-knight');
  s.objs[gk].damage = 10;
  s = endTurn(s);
  check('Ghoul Knight On Death: Rally (2) a Companion from the Stash', s.pending && s.pending.handler === 'rallyX', s.pending && s.pending.prompt);
  const l0 = s.players[0].loot;
  s = choose(s, z);
  check('Ghoul Knight On Death: Zombie comes in for 0 loot (1 - 2)', s.players[0].party.includes(z) && s.players[0].loot === l0, s.players[0].loot - l0);
}
{
  let s = game(['krag-the-crabman'], ['bonnie-big-back'], ['ghoul-knight', 'zombie']);
  const z = toStash(s, 0, 'zombie');
  const gk = toHand(s, 0, 'ghoul-knight');
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === gk));
  check('Ghoul Knight On Play: Rally prompt', s.pending && s.pending.handler === 'rallyX');
  s = choose(s, z);
  check('Ghoul Knight On Play: Rally pays full cost (1)', s.players[0].party.includes(z) && s.players[0].loot === 19, s.players[0].loot);
}
{
  let s = game(['thalwen-redwood', 'turtle-sage'], ['bonnie-big-back'], ['heal', 'sickle']);
  clearRooms(s);
  const th = uidOf(s, 0, 'thalwen-redwood'), bon = uidOf(s, 1, 'bonnie-big-back');
  const sk = toHand(s, 0, 'sickle');
  const ab = find(s, a => a.type === 'ability' && a.mode === 'thalwen-redwood');
  check('Thalwen: Free Action, add a card from your hand to your Stash', !!ab);
  s = choose(e.apply(s, ab), sk);
  check('Thalwen: stashed, and only once a turn', s.players[0].stash.includes(sk) && !find(s, a => a.type === 'ability' && a.mode === 'thalwen-redwood'));
  const hl = toStash(s, 0, 'heal');
  s.objs[uidOf(s, 0, 'turtle-sage')].damage = 5;
  s = attack(s, th, bon);
  check('Thalwen When Attacking: offers Heal from the Stash (Turtle Sage lets you play Priest Spells)', s.pending && s.pending.handler === 'thalwenSpell' && s.pending.options.some(o => o.id === hl), s.pending && s.pending.prompt);
}
{
  let s = game(['rix-the-ready', 'krag-the-crabman'], ['bonnie-big-back'], ['bombur-stoutaxe', 'ring-armor', 'helmet', 'sickle']);
  const ra = fromAnywhere(s, 0, 'ring-armor'); s.players[0].exhausted.push(ra);
  const bb = toHand(s, 0, 'bombur-stoutaxe');
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === bb));
  check('Bombur On Play: a Gear goes from Exhausted to Stash', s.players[0].stash.includes(ra), s.players[0].stash.map(u => s.objs[u].id));
  const hm = toHand(s, 0, 'helmet'), sk = toHand(s, 0, 'sickle');
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === hm && a.target === uidOf(s, 0, 'rix-the-ready')));
  const second = find(s, a => a.type === 'play' && a.uid === sk);
  check('Bombur: a 2nd Gear from hand, for 2 extra (Sickle 1 + 2 = 3)', !!second && /\(3 loot\)/.test(second.label), second && second.label);
  const t = game(['rix-the-ready', 'krag-the-crabman'], ['bonnie-big-back'], ['helmet', 'sickle']);
  let t2 = e.apply(t, find(t, a => a.type === 'play' && a.uid === toHand(t, 0, 'helmet')));
  const sk2 = toHand(t2, 0, 'sickle');
  check('Without Bombur: no 2nd Gear', !find(t2, a => a.type === 'play' && a.uid === sk2));
}
{
  let s = game(['pip-cogwhistle'], ['bonnie-big-back'], ['backpack', 'helmet']);
  const bp = toStash(s, 0, 'backpack');
  const hm = toStash(s, 0, 'helmet');
  check('Pip: Items from the Stash (Backpack)', !!find(s, a => a.type === 'stashPlay' && a.mode === 'pip' && a.uid === bp));
  check('Pip: Gear from the Stash at full cost (Helmet)', !!find(s, a => a.type === 'stashPlay' && a.mode === 'pip' && a.uid === hm));
}
{
  let s = game(['bree-tealeaf'], ['bonnie-big-back', 'gutsmack']);
  clearRooms(s);
  const br = uidOf(s, 0, 'bree-tealeaf'), bon = uidOf(s, 1, 'bonnie-big-back');
  s.objs[bon].damage = 8; s.objs[bon].armorDmg = 3; // 2 Health, no Armor left
  s = toReaction(attack(s, br, bon));
  check('Bree: Counterattacks can\'t target her', !find(s, a => a.type === 'counter' && a.target === br));
  const h0 = s.players[0].hand.length;
  s = done(s);
  check('Bree: defeats a Hero, so you draw a card', s.log.some(l => /Bree Tealeaf defeated a Hero/.test(l.text)) && s.players[0].hand.length >= h0 + 1);
}
{
  let s = game(['grace-bennett'], ['bonnie-big-back'], ['zombie', 'zombie']);
  clearRooms(s);
  const z = toHand(s, 0, 'zombie');
  s = e.apply(s, find(s, a => a.type === 'play' && a.uid === z));
  check('Grace: 1st Companion each turn gives 1 loot (pay 1, get 1)', s.players[0].loot === 20, s.players[0].loot);
  check('Grace: that Companion may attack the turn it is played', !!find(s, a => a.type === 'attack' && a.uid === z));
}
{
  // Found in the Nov 30 2026 playtest sims (seeds 61187, 61339): a Charmed Hero wearing Turtle Sage's shell
  // was Exhausted by the Ritual Chamber; the shell token was deleted but stayed on the Hero, and the forced
  // attack then read it and crashed. Token Gear now comes off its Hero, and forced attacks need a creature in play.
  for (const [seed, cfg] of [[61187, {}], [61339, { costPlus: 0 }]]) {
    const eng = G.createEngine(db, cfg);
    let st = eng.newGame({ seed });
    const bots = [G.makeSmartBot(eng, {}), G.makeSmartBot(eng, {})];
    let err = null, n = 0;
    try { while (!st.winner && n++ < 6000 && st.turn < 200) st = eng.apply(st, bots[eng.actor(st)](st)); } catch (x) { err = x.message; }
    const dangling = Object.values(st.objs).some(o => (o.gear || []).some(g => !st.objs[g]));
    check(`Turtle Sage shell + Ritual Chamber + Charm: seed ${seed} plays to the end`, !err && st.winner && !dangling, err);
  }
}
console.log(`\n${passes} passed, ${fails} failed.`);
process.exit(fails ? 1 : 0);
