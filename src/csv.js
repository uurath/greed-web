// Greed: tiny CSV parser (RFC 4180: quotes, escaped quotes, newlines in cells).
// Returns an array of row objects keyed by the header row.
(function (G) {
  G.parseCSV = function (text) {
    text = String(text || '').replace(/^﻿/, '');
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; } else q = false;
        } else cell += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    const nonEmpty = rows.filter(r => r.some(x => x.trim() !== ''));
    if (!nonEmpty.length) return [];
    const hdr = nonEmpty[0].map(h => h.trim());
    return nonEmpty.slice(1).map(r => {
      const o = {};
      hdr.forEach((h, i) => { if (h) o[h] = (r[i] || '').trim(); });
      return o;
    });
  };
})(globalThis.Greed = globalThis.Greed || {});
