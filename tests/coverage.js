// Card coverage: the test bot (src/smartbot.js) uses every playable card, so the balance sims
// say something about every card. Run: node tests/coverage.js [maxGames]
// For each card, both players get 3 copies (1 for a Heroic Class or Hero) in a random test deck, plus
// Heroes of the card's class and a few helper cards it needs (Spells for Cloak of Sabotage to stop,
// Companions for Impale to hit...). The card passes once a bot plays it, equips it, casts it, springs
// it or uses its Reaction. Cards the engine can't run yet are listed in NOT_AUTOMATED with the reason.
// Then a fair-play check: the bot's Trap and Reaction picks don't change when hidden cards are reshuffled.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
['csv', 'data', 'config', 'keywords', 'engine', 'effects', 'bot', 'smartbot', 'ai'].forEach(f => require(path.join(root, 'src', f + '.js')));
const { usedCards } = require('./sims-cards.js');
const G = globalThis.Greed;
const rd = f => fs.readFileSync(path.join(root, 'data', f), 'utf8');
const db = G.loadData({ cards: rd('cards.csv'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });
const MAX = parseInt(process.argv[2] || '30', 10);
const engine = G.createEngine(db, {});

// Cards with no rules code yet: playing them does nothing, so the bot leaves them alone.
// Remove a line once the card is automated, and the test makes sure the bot learns it.
const NOT_AUTOMATED = {
  'defender': 'Subclass text not automated (Shield Reaction twice, loses Counterattack)',
  'cavalier': 'Subclass On Play (exhaust a Beast from Stash, gain its stats) not automated',
  'archer': 'Subclass text not automated (Bow and Crossbow discount and damage, no melee Items)',
  'stalker': 'Subclass Free Action (Equip a Weapon after Reactions and hit) not automated',
  'beast-master': 'Subclass When Attacking (play a Beast from Stash) not automated',
};
// Helper cards a card needs to have something to do (me = its owner, opp = the other player)
const comps = ['footmen', 'giant-spider', 'zombie'];
const HELP = {
  'cloak-of-sabotage': { me: ['gummy-grenade', 'hidden-spike', 'bear-trap'], opp: ['flame-blast', 'flame-blast', 'fireball'], oppCls: 'Wizard' },
  'chalice-of-the-gods': { opp: ['flame-blast', 'holy-nova', 'flame-blast'] },
  'lantern-shield': { opp: ['impale', 'impale', 'flame-blast'] },
  'impale': { opp: comps }, 'bear-trap': { opp: comps }, 'alchemical-ambush': { opp: comps },
  'mana-gem': { me: ['flame-blast', 'flame-blast', 'fireball'] }, 'staff-of-swiftness': { me: ['flame-blast', 'flame-blast', 'fireball'] },
  'runecaster': { me: ['flame-blast', 'mana-gem', 'deflecting-orb'] },
  'jack-of-all-bracelet': { me: ['holy-nova', 'chalice-of-the-gods', 'radiation-robes'] },
  'undead-hunter': { opp: ['zombie', 'zombie', 'zombie'] },
  'main-gauche': { opp: ['short-sword', 'battle-axe', 'knife'] },
};
const pool = Object.values(db.cards).filter(c => c.playable && !c.retired);
const heroesOf = cls => pool.filter(c => c.type === 'Hero' && (c.cls || 'Neutral') === cls).map(c => c.id);

function deckFor(base, card, extra, cls) {
  const d = JSON.parse(JSON.stringify(base));
  const n = card.type === 'Heroic Class' || card.type === 'Hero' ? 1 : 3;
  const add = Array(n).fill(card.id).concat(extra || []);
  cls = cls || (card.type !== 'Hero' && card.cls);
  if (cls && cls !== 'Neutral') {
    const hs = heroesOf(cls);
    // Heroes of the card's class are the ones the player can start with
    d.main = d.main.filter(id => db.cards[id].type !== 'Hero' || hs.includes(id));
    d.start = hs.slice(0, 4);
    while (d.main.length + d.start.length > 40) d.main.pop();
  }
  // swap out non-Hero cards to make room, keep the deck at 40
  d.main = d.main.filter(id => !add.includes(id));
  const keep = d.main.filter(id => db.cards[id].type === 'Hero'), rest = d.main.filter(id => db.cards[id].type !== 'Hero');
  d.main = keep.concat(add, rest).slice(0, 40 - d.start.length);
  if (card.type === 'Hero') d.start = d.start.filter(id => id !== card.id);
  return d;
}

function tryCard(card) {
  const help = HELP[card.id] || {};
  for (let g = 0; g < MAX; g++) {
    const seed = 70000 + g * 7 + card.id.length;
    const base = engine.newGame({ seed });
    const decks = [0, 1].map(p => base.players[p].deckList);
    let s = engine.newGame({ seed, decks: [deckFor(decks[0], card, help.me), deckFor(decks[1], card, help.opp, help.oppCls)] });
    const bots = [G.makeSmartBot(engine, {}), G.makeSmartBot(engine, {})];
    for (let k = 0; k < 4000 && !s.winner && s.turn < 120; k++) {
      // a starting Hero pick counts for Heroes
      const a = bots[engine.actor(s)](s);
      if (!a) break;
      if (s.pending && s.pending.handler === 'pickStarter' && engine.def(s, a.id) && engine.def(s, a.id).id === card.id) return g + 1;
      if (usedCards(engine, s, a).includes(card.id)) return g + 1;
      s = engine.apply(s, a);
    }
  }
  return 0;
}

let fails = 0;
const t0 = Date.now();
const slow = [];
pool.forEach(card => {
  if (NOT_AUTOMATED[card.id]) return;
  const g = tryCard(card);
  if (!g) { fails++; console.log(`FAIL ${card.id} (${card.type}): never used in ${MAX} games`); }
  else if (g > 5) slow.push(`${card.id} ${g}`);
});
const skipped = pool.filter(c => NOT_AUTOMATED[c.id]);
console.log(`Coverage: ${pool.length - skipped.length - fails} of ${pool.length - skipped.length} automated cards used by the bot (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
if (slow.length) console.log(`  needed more than 5 games: ${slow.join(', ')}`);
console.log(`  not automated, skipped (${skipped.length}): ${skipped.map(c => c.id).join(', ')}`);
// every NOT_AUTOMATED entry must still be a real card
Object.keys(NOT_AUTOMATED).forEach(id => { if (!db.cards[id] || db.cards[id].retired) { fails++; console.log(`FAIL NOT_AUTOMATED lists ${id}, which isn't a live card`); } });

// Fair play: the Reaction look-ahead scores only public cards, so reshuffling what the bot can't see
// (opponent's hand and deck, face-down Trap identities, deck orders) must not change its pick.
{
  const look = G.makeLookahead(engine, { seed: 3 });
  let checked = 0, same = 0;
  for (let g = 0; g < 60 && checked < 40; g++) {
    let s = engine.newGame({ seed: 81000 + g });
    const bots = [G.makeSmartBot(engine, {}), G.makeSmartBot(engine, {})];
    for (let k = 0; k < 4000 && !s.winner; k++) {
      const p = engine.actor(s);
      const a = bots[p](s);
      if (!a) break;
      if (s.phase === 'reaction' && !s.pending && (a.type === 'spring' || a.type === 'cardReaction')) {
        const alt = look.determinize(s, p);
        const b = G.makeSmartBot(engine, {})(alt);
        checked++; if (b && G.moveKey(b) === G.moveKey(a)) same++;
        else console.log(`  differs at seed ${81000 + g} turn ${s.turn}: ${a.label} vs ${b && b.label}`);
      }
      s = engine.apply(s, a);
    }
  }
  console.log(`Fair play: the bot made the same Trap or Reaction pick in ${same} of ${checked} positions with hidden cards reshuffled`);
  if (same < checked) fails++;
}
if (fails) { console.log(`${fails} problem(s)`); process.exit(1); }
console.log('All good');
