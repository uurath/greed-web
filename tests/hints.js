// Hint checks (keep hints current with the cards). Run: node tests/hints.js
// 1. Every live Trap, Spell and Gear with a rules line has a plain reason in G.HINT_CARD (src/hints.js),
//    and every card Reaction mode the engine offers has words.
// 2. Hints run on real games with the new cards and always give a legal move and a "Why" sentence.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
['csv', 'data', 'config', 'engine', 'effects', 'bot', 'smartbot', 'ai', 'hints'].forEach(f => require(path.join(root, 'src', f + '.js')));
const G = globalThis.Greed;
const rd = f => fs.readFileSync(path.join(root, 'data', f), 'utf8');
const db = G.loadData({ cards: rd('cards.csv'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });
let fails = 0, passes = 0;
const check = (name, ok, info) => { if (ok) passes++; else { fails++; console.log('FAIL', name, info === undefined ? '' : JSON.stringify(info)); } };

// 1. coverage
const live = Object.values(db.cards).filter(c => !c.retired && !c.blank);
const needs = live.filter(c => c.type === 'Trap' || c.type === 'Spell' || (c.isGear && /Big item patch/.test(c.source || '') && Object.keys(c.effects).some(k => k !== 'Other Effects' && k !== 'Reaction')));
// Guard-only Gear (Buckler, the Shields) is explained by its Reaction words below
const missing = needs.filter(c => !G.HINT_CARD[c.id]).map(c => c.id);
check(`every live Trap, Spell and new Gear with an effect has a hint reason (${needs.length} cards)`, !missing.length, missing);
const stale = Object.keys(G.HINT_CARD).filter(id => !db.cards[id] || db.cards[id].retired);
check('no hint reason left for a retired or unknown card', !stale.length, stale);
const effSrc = fs.readFileSync(path.join(root, 'src', 'effects.js'), 'utf8');
const modes = [...effSrc.matchAll(/type: 'cardReaction', mode: '([a-z-]+)'/g)].map(m => m[1]);
const e0 = G.createEngine(db, {});
const fake = { gear: 'x', n: 2 };
const noWords = [...new Set(modes)].filter(m => !G.hintPlain(e0, { objs: {}, players: [{}, {}] }, Object.assign({ type: 'cardReaction', mode: m }, fake)).length);
check('every card Reaction mode has words', !noWords.length, noWords);

// 2. hints in play: random 3.0 games, hint every 7th decision, plus every Trap / Reaction / Spell / Equip decision
const engine = G.createEngine(db, {});
const hint = G.makeHinter(engine, { samples: 2, maxCands: 12, timeMs: 150 });
const N = +(process.argv[2] || 6);
const seen = {}; let hinted = 0, empty = 0;
for (let g = 0; g < N; g++) {
  const bots = [G.makeSmartBot(engine, { seed: 900 + g }), G.makeSmartBot(engine, { seed: 1900 + g })];
  let s = engine.newGame({ seed: 7700 + g }), n = 0;
  while (!s.winner && n++ < 2500) {
    const A = engine.legalActions(s);
    const special = A.some(a => a.type === 'spring' || a.type === 'cardReaction' || (a.type === 'play' || a.type === 'stashPlay') && /Trap|Spell/.test((engine.def(s, a.uid) || {}).type || ''));
    if (A.length > 1 && (special || n % 7 === 0)) {
      const h = hint(s);
      if (h) {
        hinted++;
        const ok = A.some(a => G.moveKey(a) === G.moveKey(h.action));
        if (!ok) check('hint is a legal move', false, h.action);
        if (h.why === '' && h.alts > 1) empty++;
        const t = h.action.type + (h.action.mode ? ':' + h.action.mode : '');
        if (/spring|cardReaction|play|stashPlay|attack/.test(h.action.type)) { const id = (engine.def(s, h.action.uid || h.action.source) || {}).id; seen[t + ' ' + id] = h.why; }
      }
    }
    s = engine.apply(s, bots[engine.actor(s)](s));
  }
}
check(`hints gave a Why on every hinted move (${hinted} hints, ${empty} empty)`, empty === 0);
const newOnes = Object.keys(seen).filter(k => /spring|cardReaction|impale|flame-blast|holy-nova|bear-trap|hidden-spike|gummy|alchemical|decoy|shadow-clone|war-standard|pocket-pistol/.test(k));
console.log('Sample hints on new cards:');
newOnes.slice(0, 12).forEach(k => console.log('  ' + k + ' -> ' + seen[k]));
console.log(`${passes} passed, ${fails} failed.`);
process.exit(fails ? 1 : 0);
