// Move hints: the best move by the math, for the player whose turn it is.
// Uses the same look-ahead as the AI (src/ai.js): every legal move is played out a few
// times to the start of your next turn against a fair guess of what you can't see, and
// scored in loot (loot, plus what your board and hand are worth, minus the same for them).
// It never looks at hidden cards: the guess reshuffles the opponent's hand, deck and Traps.
(function (G) {
  const keyOf = a => JSON.stringify([a.type, a.mode || null, a.uid || null, a.target || null, a.id === undefined ? null : a.id]);
  G.moveKey = keyOf;

  // Returns { action, index, margin, alts } or null when there is nothing worth hinting.
  // margin = how much better (in loot) the hint scored than the next best move.
  G.makeHinter = function (engine, opts) {
    opts = Object.assign({ samples: 4, maxCands: 40, timeMs: 400 }, opts || {});
    return function hint(s) {
      if (!s || s.winner) return null;
      const acts = engine.legalActions(s);
      if (acts.length < 2) return null;
      // same state, same hint: seed the guesses from the state itself
      const seed = ((s.rng >>> 0) ^ Math.imul(s.turn + 1, 0x9e3779b1) ^ (s.log ? s.log.length : 0)) >>> 0;
      const look = G.makeLookahead(engine, { samples: opts.samples, maxCands: opts.maxCands, seed, timeMs: opts.timeMs });
      const best = look(s);
      if (!best) return null;
      const index = acts.findIndex(a => keyOf(a) === keyOf(best));
      if (index < 0) return null;
      const r = (look.last && look.last.ranked) || [];
      const mine = r.find(x => keyOf(x.a) === keyOf(best));
      const next = r.filter(x => keyOf(x.a) !== keyOf(best) && isFinite(x.v))[0];
      const margin = mine && next && isFinite(mine.v) ? mine.v - next.v : null;
      return { action: acts[index], index, margin, alts: r.length, ms: look.last ? look.last.ms : 0 };
    };
  };
})(globalThis.Greed = globalThis.Greed || {});
