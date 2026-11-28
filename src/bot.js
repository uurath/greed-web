// Random bot: picks a legal action at random, nudged to keep games moving.
// Used for smoke tests now; the real AI opponent comes in a later milestone.
(function (G) {
  G.randomBot = function (engine, state, rnd) {
    rnd = rnd || Math.random;
    const acts = engine.legalActions(state);
    if (!acts.length) return null;
    const w = acts.map(a => {
      if (a.type === 'attack') return 6;
      if (a.type === 'play' || a.type === 'stashPlay') return 4;
      if (a.type === 'counter') return 2;
      if (a.type === 'draw') return a.mode === 'none' ? 6 : 0.2;
      if (a.type === 'dungeon') return a.mode === 'stay' ? 4 : 1;
      if (['endTurn', 'doneAttacking', 'doneReacting'].includes(a.type)) return 3;
      return 1;
    });
    let r = rnd() * w.reduce((x, y) => x + y, 0);
    for (let i = 0; i < acts.length; i++) { r -= w[i]; if (r <= 0) return acts[i]; }
    return acts[acts.length - 1];
  };
})(globalThis.Greed = globalThis.Greed || {});
