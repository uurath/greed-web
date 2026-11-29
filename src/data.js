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
    const eq = other.match(/Stash Action:\s*Equip\s*\((\d+)\)(.*)/i);
    const c = {
      id: r['ID'], name: r['Name'], cost: num(r['Cost']), type: r['Type'],
      subtype: r['Subtype'] || '', playAs: r['Play As'] || '', cls: r['Class'] || '',
      tribe, tribeBase: tribe.split(':')[0].trim(), race: (tribe.split(':')[1] || '').trim(),
      health: num(r['Health']), attack: num(r['Attack']), armor: num(r['Armor']),
      tags: (r['Tags'] || '').split(/[,;]/).map(s => s.trim()).filter(Boolean),
      effects: {}, status: r['Status'] || '', source: r['Source'] || '', notes: r['Notes'] || '',
      ranged: /\bRanged\b/.test(r['Passive'] || ''),
      stashEquip: eq ? { x: parseInt(eq[1], 10), quick: /Quick Action/i.test(eq[2]) } : null,
    };
    EFFECT_COLS.forEach(col => { if (r[col]) c.effects[col] = r[col]; });
    c.isGear = c.type === 'Item' && c.subtype === 'Gear';
    c.blank = c.status === 'Blank';
    c.playable = !c.blank && G.PLAYABLE_TYPES.includes(c.type) &&
      (c.type !== 'Companion' || c.health !== null); // Companions need stats to be playable
    c.allText = allText;
    return c;
  }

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
