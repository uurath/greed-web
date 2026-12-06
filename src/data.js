// Greed data layer: turns the workbook CSV exports into card and encounter
// definitions. Nothing about specific cards is hard-coded here; card text and
// stats come from the CSV. Only keyword patterns (Equip (X), Ranged) are read.
(function (G) {
  const num = v => {
    if (v === undefined || v === null || String(v).trim() === '') return null;
    const n = parseFloat(v);
    return isNaN(n) ? null : n;
  };
  const EFFECT_COLS = ['Passive', 'Free Action', 'Quick Action', 'Main Action', 'Reaction',
    'On Play', 'On Death', 'When Attacking', 'Other Effects'];

  // Types the engine knows how to put into play.
  G.PLAYABLE_TYPES = ['Hero', 'Heroic Class', 'Subclass', 'Companion', 'Spell', 'Item', 'Trap'];

  function normCard(r) {
    const tribe = r['Tribe'] || '';
    const allText = EFFECT_COLS.map(c => r[c] || '').join(' ');
    const other = r['Other Effects'] || '';
    // Stash Actions. "Equip (X)" or "Equip X" (Mitch's big item patch writes "Equip 1"), plain "Equip" (full cost),
    // "Play for X less" / "Play for cost" (Spells; on Gear it equips), "Cannot be played from Stash".
    const eq = other.match(/Stash Action:\s*Equip\b\s*\(?(\d*)\)?(.*)/i);
    const pl = other.match(/Stash Action:\s*Play for (?:(\d+) less|(?:its )?cost)/i);
    const isGearRow = r['Type'] === 'Item' && r['Subtype'] === 'Gear';
    const c = {
      id: r['ID'], name: r['Name'], cost: num(r['Cost']), type: r['Type'],
      subtype: r['Subtype'] || '', playAs: r['Play As'] || '', cls: r['Class'] || '',
      tribe, tribeBase: tribe.split(':')[0].trim(), race: (tribe.split(':')[1] || '').trim(),
      health: num(r['Health']), attack: num(r['Attack']), armor: num(r['Armor']),
      tags: (r['Tags'] || '').split(/[,;]/).map(s => s.trim()).filter(Boolean),
      effects: {}, status: r['Status'] || '', source: r['Source'] || '', notes: r['Notes'] || '',
      ranged: /\bRanged\b/.test(r['Passive'] || ''),
      stashEquip: eq ? { x: parseInt(eq[1] || '0', 10), quick: /Quick Action/i.test(eq[2]) } : (pl && isGearRow ? { x: parseInt(pl[1] || '0', 10), quick: false } : null),
      stashPlay: pl && !isGearRow ? { x: parseInt(pl[1] || '0', 10) } : null,
      noStashPlay: /Stash Action:\s*Cannot be played from Stash/i.test(other),
    };
    EFFECT_COLS.forEach(col => { if (r[col]) c.effects[col] = r[col]; });
    c.isGear = c.type === 'Item' && c.subtype === 'Gear';
    c.blank = c.status === 'Blank' || (c.status === 'Retired' && c.cost === null && !allText.trim()); // a retired name-only card stays blank
    // Retired (big item patch, Dec 2026): out of new decks and the collection, but still known to the
    // engine and playable when a deck lists it, so Lesson 1, Lesson 2 and old saves keep working.
    c.retired = c.status === 'Retired';
    c.playable = !c.blank && G.PLAYABLE_TYPES.includes(c.type) &&
      (c.type !== 'Companion' || c.health !== null); // Companions need stats to be playable
    c.allText = allText;
    return c;
  }

  // 2.7 End Phase text, shown when the encounterDamage30 switch is off (lessons, old saves). The CSV
  // holds the 2.8 numbers (from Mitch, Dec 1 2026).
  G.ENC_END_27 = {
    'enc-lightfist-inn': 'Deal 3 damage to your highest Health Hero.',
    'enc-fireforge-tavern': 'Deal 3 damage to your highest Health Hero.',
    'enc-stockade': 'Deal 3 damage to your highest Health Hero.',
    'enc-ambush-at-the-inn': "If the Orc Brute is alive, all your creatures take 2 damage. If it's dead, they take 1.",
    'enc-local-graveyard': 'Each Zombie deals 2 damage to your highest Health Hero.',
    'enc-watch-house-on-fire': 'Each Orc deals 3 damage to a random Hero of yours.',
    'enc-the-dark-gates': 'Deal 6 damage to your Hero with the highest current Armor. If all are at 0 Armor, hit the highest base Armor instead.',
    'enc-castle-courtyard': 'Each Worg deals 3 damage to your lowest Health Hero.',
    'enc-oozing-hallway': 'Your Hero with the 2nd lowest Health is Feared until the start of your next turn and takes 2 damage.',
  };
  G.encEndText = (d, cfg) => (cfg && !cfg.encounterDamage30 && G.ENC_END_27[d.id]) || d.endPhase;

  function normEncounter(r) {
    return {
      id: r['ID'], name: r['Name'], chapter: num(r['Chapter']), slot: r['Slot'],
      newEncounter: r['New Encounter'], monstersText: r['Monsters'], endPhase: r['End Phase'],
      reward: r['Reward'], status: r['Status'], notes: r['Notes'] || '', biome: (r['Biome'] || '').trim(), monsters: [],
    };
  }

  // texts: { cards, encounters, monsters } raw CSV strings
  G.loadData = function (texts) {
    const db = { cards: {}, encounters: {}, warnings: [] };
    G.parseCSV(texts.cards).forEach(r => {
      if (!r['ID']) { db.warnings.push('Card without ID skipped: ' + (r['Name'] || '?')); return; }
      if (db.cards[r['ID']]) db.warnings.push('Duplicate card ID: ' + r['ID']);
      db.cards[r['ID']] = normCard(r);
    });
    G.parseCSV(texts.encounters).forEach(r => {
      if (!r['ID']) return;
      db.encounters[r['ID']] = normEncounter(r);
    });
    G.parseCSV(texts.monsters).forEach(r => {
      const e = db.encounters[r['Encounter ID']];
      if (!e) { db.warnings.push('Monster row for unknown encounter: ' + r['Encounter ID']); return; }
      e.monsters.push({ name: r['Monster'], count: num(r['Count']) || 1,
        health: num(r['Health']) || 1, reward: num(r['Reward Loot']) || 0, notes: r['Notes'] || '' });
    });
    Object.values(db.encounters).forEach(e => {
      if (!e.monsters.length) db.warnings.push('Encounter has no monster rows: ' + e.id);
    });
    db.counts = {
      cards: Object.keys(db.cards).length,
      playable: Object.values(db.cards).filter(c => c.playable).length,
      encounters: Object.keys(db.encounters).length,
    };
    return db;
  };
})(globalThis.Greed = globalThis.Greed || {});
