// Checks the card collection's search, filters, counts, sorting and links (the pure part of
// src/collection.js). Run: node tests/collection.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
['csv', 'data', 'config', 'keywords', 'collection'].forEach(f => require(path.join(root, 'src', f + '.js')));
const G = globalThis.Greed, C = G.collection;
const rd = f => fs.readFileSync(path.join(root, 'data', f), 'utf8');
const db = G.loadData({ cards: rd('cards.csv'), encounters: rd('encounters.csv'), monsters: rd('monsters.csv') });
const items = C.items(db);
let fails = 0, passes = 0;
function check(name, ok, info) {
  if (ok) { passes++; console.log('ok  ', name); } else { fails++; console.log('FAIL', name, info === undefined ? '' : JSON.stringify(info)); }
}
const st = o => Object.assign(C.defaults(), o);
const all = Object.values(db.cards), nonBlank = all.filter(c => !c.blank && !c.retired), retired = all.filter(c => c.retired && !c.blank);
const ids = list => list.map(x => x.id);

// what each tab shows
check('every card is in the collection', items.cards.length === all.length, [items.cards.length, all.length]);
check('every Encounter is in the collection', items.encounters.length === Object.keys(db.encounters).length);
check('blank and retired cards are hidden by default', C.query(items, st()).length === nonBlank.length, C.query(items, st()).length);
check('"show blank cards" adds the blanks', C.query(items, st({ blank: true })).length === all.length - retired.length);
check(`"show retired cards" adds the ${retired.length} retired Items`, retired.length > 5 && C.query(items, st({ retired: true })).length === nonBlank.length + retired.length);
check('both boxes show every card', C.query(items, st({ blank: true, retired: true })).length === all.length);
check('retired=1 survives the address', C.fromHash(C.toHash(st({ retired: true }))).retired === true);

// filters: OR inside a group, AND across groups
const heroes = all.filter(c => c.type === 'Hero' && !c.blank).length;
check('Type: Hero shows only Heroes', C.query(items, st({ f: { type: ['Hero'] } })).every(c => c.type === 'Hero') && C.query(items, st({ f: { type: ['Hero'] } })).length === heroes);
const hs = C.query(items, st({ f: { type: ['Hero', 'Spell'] } }));
check('Type: Hero or Spell (OR inside a group)', hs.length === nonBlank.filter(c => c.type === 'Hero' || c.type === 'Spell').length && hs.every(c => ['Hero', 'Spell'].includes(c.type)));
const hw = C.query(items, st({ f: { type: ['Hero'], cls: ['Warrior'] } }));
check('Type Hero and Class Warrior (AND across groups)', hw.length > 0 && hw.every(c => c.type === 'Hero' && c.cls === 'Warrior'), ids(hw));
const c2 = C.query(items, st({ f: { cost: ['2'] } }));
check('Cost 2', c2.length > 0 && c2.every(c => c.cost === 2));
const reac = C.query(items, st({ f: { abil: ['Reaction'] } }));
check('Abilities: Reaction', reac.length > 0 && reac.every(c => c.effects.Reaction) && ids(reac).includes('gutsmack'));
const guild = C.query(items, st({ f: { tribe: ['Guild'] } }));
check('Tribe: Guild includes every Guild race', guild.length > 0 && guild.every(c => c.tribeBase === 'Guild') && guild.some(c => c.race === 'Dwarf'));
const kwRally = C.query(items, st({ f: { kw: ['Rally'] } }));
check('Keywords: Rally', kwRally.length > 0 && kwRally.every(c => /Rally/.test(c.allText)) && ids(kwRally).includes('gutsmack'));
const hp10 = C.query(items, st({ min: { hp: 10 } }));
check('Health at least 10 (no stats = left out)', hp10.length > 0 && hp10.every(c => c.health >= 10));
const atk3 = C.query(items, st({ min: { atk: 3 }, f: { type: ['Hero'] } }));
check('Attack at least 3 among Heroes', atk3.every(c => c.type === 'Hero' && c.attack >= 3));

// search: every word, anywhere in name, type line or text, any case
check('search finds a card by name', ids(C.query(items, st({ q: 'gutsmack' }))).join() === 'gutsmack');
const s2 = C.query(items, st({ q: 'stash undead' }));
check('search needs every word', s2.length > 0 && s2.every(c => /stash/i.test(c.hay) && /undead/i.test(c.hay)));
check('search reads card text', ids(C.query(items, st({ q: 'recover 3 health' }))).includes('gutsmack'));
check('search with no match is empty', C.query(items, st({ q: 'zzzqqq' })).length === 0);

// facet counts: each chip counts with the other groups applied, and its own picks left out
const fs1 = C.facets(items, st({ f: { type: ['Hero'] } }));
const typeF = fs1.find(f => f.k === 'type'), clsF = fs1.find(f => f.k === 'cls');
check('Type counts ignore the Type pick (so you can add a second type)', typeF.values.find(v => v.v === 'Spell').n === nonBlank.filter(c => c.type === 'Spell').length);
check('Class counts follow the Type pick', clsF.values.find(v => v.v === 'Warrior').n === nonBlank.filter(c => c.type === 'Hero' && c.cls === 'Warrior').length);
check('a picked value shows as on', typeF.values.find(v => v.v === 'Hero').on === true);
check('Type values come in card-type order', typeF.values[0].v === 'Hero', typeF.values.map(v => v.v));
check('Cost values in order, None last', (() => { const v = fs1.find(f => f.k === 'cost').values.map(x => x.v); return v.indexOf('None') === v.length - 1 && v.indexOf('0') < v.indexOf('3'); })());
check('a filter with only one value is not offered', C.facets(items, st()).every(f => f.values.length > 1));
check('count of active filters', C.activeCount(st({ f: { type: ['Hero', 'Spell'], cls: ['Warrior'] }, min: { hp: 5 } })) === 4);

// sorting
const byCost = C.query(items, st({ sort: 'cost' })).map(c => c.cost);
const firstNull = byCost.indexOf(null);
check('sort by cost: low first, blanks last', byCost.slice(0, firstNull < 0 ? byCost.length : firstNull).every((v, i, a) => !i || a[i - 1] <= v) && (firstNull < 0 || byCost.slice(firstNull).every(v => v === null)));
const byHp = C.query(items, st({ sort: 'hp', dir: -1 })).map(c => c.health).filter(v => v !== null);
check('sort by Health, high first', byHp.every((v, i, a) => !i || a[i - 1] >= v));
const names = C.query(items, st()).map(c => c.name);
check('default sort is by name, A to Z', names.every((v, i, a) => !i || a[i - 1].localeCompare(v) <= 0));
const za = C.query(items, st({ dir: -1 })).map(c => c.name);
check('Z to A reverses it', za[0] === names[names.length - 1]);

// Encounters tab
const encs = C.query(items, st({ tab: 'encounters', sort: 'chapter' }));
check('Encounters sort by chapter', encs.every((e, i, a) => !i || a[i - 1].chapter <= e.chapter));
const boss = C.query(items, st({ tab: 'encounters', f: { slot: ['Boss'] } }));
check('Encounters: Slot Boss', boss.length >= 1 && boss.every(e => e.slot === 'Boss'));
const lf = items.encounters.find(e => e.id === 'enc-lightfist-inn');
check('Encounter totals from the Monsters tab', lf.totalHealth === 5 && lf.totalLoot === 2, [lf.totalHealth, lf.totalLoot]);
check('Encounter search reads monster names', ids(C.query(items, st({ tab: 'encounters', q: 'mattress goblin' }))).includes('enc-lightfist-inn'));

// links: the whole view survives a round trip through the address
const s0 = st({ q: 'fire bolt', f: { type: ['Hero', 'Heroic Class'], cls: ['Warrior'] }, min: { hp: 10 }, blank: true, sort: 'cost', dir: -1, card: 'gutsmack' });
const back = C.fromHash(C.toHash(s0));
check('link round trip', JSON.stringify(back) === JSON.stringify(s0), [C.toHash(s0), back]);
check('plain #collection opens the default view', JSON.stringify(C.fromHash('#collection')) === JSON.stringify(C.defaults()));
check('the default view has a short link', C.toHash(C.defaults()) === '#collection');
check('other hashes are not the collection', C.fromHash('#log') === null && C.fromHash('') === null);
const eh = C.fromHash(C.toHash(st({ tab: 'encounters', sort: 'chapter', f: { biome: ['Tavern'] } })));
check('Encounters link round trip', eh.tab === 'encounters' && eh.sort === 'chapter' && eh.f.biome[0] === 'Tavern');
check('unknown sort in a link falls back', C.fromHash('#collection?sort=nope').sort === 'name');
check('values with commas and spaces survive', C.fromHash(C.toHash(st({ f: { sub: ['Simple item'] } }))).f.sub[0] === 'Simple item');

console.log(`\n${passes} passed, ${fails} failed`);
process.exitCode = fails ? 1 : 0;
