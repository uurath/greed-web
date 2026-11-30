// Move hints: the best move by the math, for the player whose turn it is.
// Uses the same look-ahead as the AI (src/ai.js): every legal move is played out a few
// times to the start of your next turn against a fair guess of what you can't see, and
// scored in loot (loot, plus what your board and hand are worth, minus the same for them).
// It never looks at hidden cards: the guess reshuffles the opponent's hand, deck and Traps.
(function (G) {
  const keyOf = a => G.moveKey(a); // engine.js

  // Returns { action, index, margin, alts, why } or null when there is nothing worth hinting.
  // margin = how much better (in loot) the hint scored than the next best move.
  // why = one plain sentence: what the hinted move does better than the next best one by the
  // start of your next turn (loot, their loot, Heroes, room), from the same look-ahead.
  G.makeHinter = function (engine, opts) {
    opts = Object.assign({ samples: 4, maxCands: 40, timeMs: 400 }, opts || {});
    return function hint(s) {
      if (!s || s.winner) return null;
      const acts = engine.legalActions(s);
      if (acts.length < 2) return null;
      // same state, same hint: seed the guesses from the state itself
      const seed = ((s.rng >>> 0) ^ Math.imul(s.turn + 1, 0x9e3779b1) ^ (s.log ? s.log.length : 0)) >>> 0;
      const look = G.makeLookahead(engine, { samples: opts.samples, maxCands: opts.maxCands, seed, timeMs: opts.timeMs, spread: true, explain: true });
      const best = look(s);
      if (!best) return null;
      const index = acts.findIndex(a => keyOf(a) === keyOf(best));
      if (index < 0) return null;
      const r = (look.last && look.last.ranked) || [];
      const mine = r.find(x => keyOf(x.a) === keyOf(best));
      const said = x => moveText(engine, s, x.a);
      // the runner-up: the best other move that reads differently (two copies of the same attack aren't a choice)
      const next = r.filter(x => keyOf(x.a) !== keyOf(best) && isFinite(x.v) && said(x) !== said(mine || { a: best }))[0];
      const margin = mine && next && isFinite(mine.v) ? mine.v - next.v : null;
      const me = engine.actor(s);
      const why = mine && next ? G.hintWhy(mine.parts, next.parts, said(next), s.players[1 - me].name, G.hintPlain(engine, s, best)) : '';
      return { action: acts[index], index, margin, alts: r.length, ms: look.last ? look.last.ms : 0, why, vs: next ? said(next) : '' };
    };
  };
  function moveText(engine, s, a) {
    const who = a.source && s.objs[a.source] ? engine.nameOf(s, a.source) + ': ' : '';
    return who + (a.label || a.type);
  }
  G.hintMoveText = moveText;

  // Plain words for "why this move": compares the average end of the look-ahead (start of your
  // next turn) after the hinted move (b) and after the runner-up (n). Parts come from src/ai.js.
  // What a kind of move is for, in a few words: said when the look-ahead finds it only a little better.
  G.hintPlain = function (engine, s, a) {
    const c = engine.cfg, t = a.target && a.target !== 'stash' ? s.objs[a.target] : null;
    switch (a.type) {
      case 'attack':
        if (a.target === 'stash') return `their Stash is open (no Heroes left), and each hit costs them ${c.stashHitLoss} loot`;
        if (t && t.kind === 'monster') return t.owner === s.active ? 'monsters in your room pay their Reward when they die, and a cleared room stops hurting you'
          : 'their monster pays you its Reward if it dies, but their room hits you in your End Phase';
        return engine.api.isHero(s, a.target) ? `hurting their Heroes sets up kills: +${c.heroKillGain} for you, -${c.heroDeathLoss} for them` : 'it thins out their attackers';
      case 'counter': return 'hitting back sets up a kill and makes attacking you cost them';
      case 'spring': return 'the Trap stops damage before it lands';
      case 'doneReacting': return 'saving your loot is worth more than any Reaction here';
      case 'draw': return a.mode === 'stash' ? 'a stashed card stays face up, ready for later' : a.mode === 'exhaust' ? 'it turns a card you won\'t use into loot' : 'every card in your hand is worth keeping';
      case 'dungeon': return a.mode === 'stay' ? 'your Heroes can earn this room\'s Rewards' : 'this room costs more than it pays';
      case 'play': case 'stashPlay': {
        const d = engine.def(s, a.uid) || {};
        if (d.type === 'Hero') return 'another Hero is another attack every turn';
        if (d.type === 'Companion') return 'a Companion adds an attacker for its cost';
        if (d.isGear) return 'Gear makes a Hero hit harder or last longer for the rest of the game';
        if (d.id === 'fireball') return 'they are far enough ahead on loot that Fireball hits every Hero';
        return 'its effect is worth its cost right now';
      }
      case 'ability': return a.mode === 'ashe-nightshade' ? 'both players lose 2 loot, and a stashed card stays ready for later'
        : a.mode === 'bonnie-big-back' ? 'Equip (1) puts Gear from your Stash on her for 1 less'
        : a.mode === 'thalwen-redwood' ? 'a stashed card stays face up, ready for later' : 'its effect is worth it right now';
      case 'endTurn': case 'doneAttacking': return 'no attack left is worth what it risks';
      case 'choose': return '';
      default: return '';
    }
  };

  G.hintWhy = function (b, n, vsText, them, plain) {
    if (!b || !n) return '';
    const d = k => (b[k] || 0) - (n[k] || 0);
    const num = x => { const v = Math.round(Math.abs(x)); return v < 1 ? 1 : v; };
    const good = [];
    if (b.win > 0.5 && d('win') > 0.3) good.push([100, 'you win the game']);
    else if (n.win < -0.3 && d('win') > 0.3) good.push([90, 'you are less likely to lose']);
    if (d('loot') >= 0.75) good.push([d('loot'), `you have about ${num(d('loot'))} more loot`]);
    if (-d('theirLoot') >= 0.75) good.push([-d('theirLoot'), `${them} has about ${num(d('theirLoot'))} less`]);
    if (d('heroes') >= 0.3) good.push([2 + d('heroes'), 'more of your Heroes are still alive']);
    if (-d('theirHeroes') >= 0.3) good.push([2 - d('theirHeroes'), `${them} has fewer Heroes`]);
    if (d('party') >= 1.5) good.push([d('party') / 2, 'your party is stronger']);
    if (-d('theirParty') >= 1.5) good.push([-d('theirParty') / 2, `${them}'s party is weaker`]);
    if (-d('room') >= 2) good.push([-d('room') / 4, 'your room is closer to cleared']);
    if (d('cards') >= 0.75) good.push([d('cards') / 2, 'you keep more cards to use']);
    good.sort((x, y) => y[0] - x[0]);
    const top = good.slice(0, 2).map(x => x[1]);
    if (!top.length) return plain ? `Why: ${plain}. A close call with ${vsText}.` : `Why: a close call with ${vsText}; this scores a little better over the next round.`;
    const cost = d('loot') <= -0.75 && !good.some(x => /more loot/.test(x[1])) ? `you have about ${num(d('loot'))} less loot, but ` : '';
    return `Why: compared with ${vsText}, by your next turn ${cost}${top.join(' and ')}.`;
  };
})(globalThis.Greed = globalThis.Greed || {});
