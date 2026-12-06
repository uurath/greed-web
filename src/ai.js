// AI opponent for "Play vs AI". Every level is driven by the same engine and rules flags
// as a human player: every move is one of engine.legalActions(state).
// The game offers one level for now, 'default' (between Normal and Hard). The other levels
// stay here for sims and tests, and for when the card pool is big enough to tune them.
//   default: hard with 2 look-ahead samples, and 65% of the time it just plays the test
//            bot's pick. Wins about 79% vs Normal and 18% vs Hard.
//   easy   : the test bot playing a cautious dungeon game, with some loose moves
//   normal : the test bot (src/smartbot.js) as is
//   hard   : looks ahead. For each legal move it plays the rest of the round out a few
//            times with the test bot on both sides and keeps the move that ends best.
// Fair play: before each look-ahead the hard AI reshuffles what it can't see (your hand,
// your deck, your face-down Traps, both decks' order, both Encounter decks' order and
// the dice), so it never peeks at hidden cards or future rolls.
(function (G) {
  G.AI_DEFAULT = 'default';
  G.AI_LEVELS = [
    { id: 'default', name: 'AI', note: 'Between Normal and Hard: thinks ahead on some moves.' },
    { id: 'easy', name: 'Easy', note: 'Plays its own dungeon, rarely hunts your Heroes, makes loose moves.' },
    { id: 'normal', name: 'Normal', note: 'The test bot: plays to win with simple rules of thumb.' },
    { id: 'hard', name: 'Hard', note: 'Thinks ahead: tries each move a few times against a fair guess of your hand.' },
  ];

  function seeded(seed) { // mulberry32, own stream so the AI never touches the game's dice
    let r = seed >>> 0;
    return function () {
      r = (r + 0x6D2B79F5) >>> 0;
      let t = r;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffleIn(rnd, a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // ---------- easy ----------
  function makeEasy(engine, opts) {
    const base = G.makeSmartBot(engine, { style: 'pve', reserve: 6, exhaustDead: false });
    const rnd = seeded(opts.seed || 7);
    const slip = opts.slip === undefined ? 0.25 : opts.slip;
    return function (s) {
      const acts = engine.legalActions(s);
      if (!acts.length) return null;
      // a loose move now and then, but never one that throws the game away on the spot
      if (acts.length > 1 && !s.pending && s.phase !== 'setup' && rnd() < slip) {
        const ok = acts.filter(a => !(a.type === 'draw' && a.mode === 'exhaust') && !(a.type === 'dungeon' && a.mode === 'flip'));
        if (ok.length) return pickLoose(ok, rnd);
      }
      return base(s);
    };
  }
  function pickLoose(acts, rnd) {
    const w = acts.map(a => a.type === 'attack' ? 4 : a.type === 'play' || a.type === 'stashPlay' ? 3 : a.type === 'counter' ? 0.5 : 2);
    let r = rnd() * w.reduce((x, y) => x + y, 0);
    for (let i = 0; i < acts.length; i++) { r -= w[i]; if (r <= 0) return acts[i]; }
    return acts[acts.length - 1];
  }

  // ---------- hard ----------
  function makeHard(engine, opts) {
    // trust: chance to play the test bot's pick without looking ahead (0 = always look ahead)
    opts = Object.assign({ samples: 4, maxCands: 14, seed: 11, timeMs: 0, trust: 0 }, opts || {});
    const A = engine.api, cfg = engine.cfg;
    // rollouts use the test bot's plain rules (no Reaction look-ahead inside a look-ahead, too slow);
    // the move it would pick on its own (the "guess") uses the full test bot
    const policy = [G.makeSmartBot(engine, { lookReact: false }), G.makeSmartBot(engine, { lookReact: false })];
    const full = [G.makeSmartBot(engine, {}), G.makeSmartBot(engine, {})];
    const rnd = seeded(opts.seed);
    const trapLike = d => d && (d.type === 'Trap' || /play this card like it.s a Trap/i.test((d.effects && d.effects.Passive) || ''));

    // Reshuffle everything player `me` can't see. Card ids move between hidden slots;
    // the objects (uids) stay put, so every legal move for `me` stays legal.
    const byUid = (a, b) => +a.slice(1) - +b.slice(1);
    function determinize(state, me) {
      const s = JSON.parse(JSON.stringify(state));
      s.log = [];
      s.rng = Math.floor(rnd() * 4294967296) >>> 0;
      const q = 1 - me, Q = s.players[q];
      const hidden = Q.hand.concat(Q.deck);
      // sorted first, so the guess comes out the same whatever the real hidden cards are
      const pool = hidden.concat(Q.traps).map(u => s.objs[u].id).sort();
      shuffleIn(rnd, pool);
      // face-down Traps get trap-able cards from the pool, the rest fill hand and deck
      Q.traps.forEach(u => {
        const i = pool.findIndex(id => trapLike(engine.db.cards[id]));
        if (i >= 0) s.objs[u].id = pool.splice(i, 1)[0]; // always found: the real Trap is in the pool
      });
      hidden.forEach((u, i) => { s.objs[u].id = pool[i]; });
      shuffleIn(rnd, s.players[me].deck.sort(byUid));
      s.players.forEach(P => { // next Encounters: order unknown, the Boss stays last
        if (P.encDeck.length > 2) {
          const last = P.encDeck.pop();
          shuffleIn(rnd, P.encDeck.sort()); P.encDeck.push(last);
        }
      });
      return s;
    }

    // ---------- position value for player p, in loot ----------
    function creatureValue(s, u) {
      const st = A.stats(s, u), hp = A.health(s, u);
      if (hp <= 0) return 0;
      const hero = A.isHero(s, u);
      const swing = hero ? cfg.heroDeathLoss + cfg.heroKillGain : cfg.companionDeathLoss;
      const gear = (s.objs[u].gear || []).length;
      return swing + 1 + hp * 0.35 + st.attack * 0.9 + A.armorNow(s, u) * 0.3 + gear * 0.4;
    }
    function side(s, p) {
      const P = s.players[p];
      let v = P.loot;
      A.partyCreatures(s, p).forEach(u => { if (A.alive(s, u)) v += creatureValue(s, u); });
      v += P.hand.length * 0.7 + P.traps.length * 0.8 + P.stash.length * 0.3;
      // monsters in your own room: their Rewards are loot you can still take, their Health is work
      const mons = A.aliveMonsters(s, p);
      mons.forEach(m => { v += (s.objs[m].reward || 0) * 0.35 - A.health(s, m) * 0.15; });
      if (P.heroesReward) v += 3;
      // closing in on the win is worth more than the raw loot
      v += Math.max(0, P.loot - cfg.winLoot * 0.7) * 0.5;
      return v;
    }
    // The same position, split into the parts a person can read (used by move hints to say why).
    // Not used to pick moves, so the AI plays exactly as before.
    function parts(s, p) {
      const q = 1 - p, party = x => A.partyCreatures(s, x).filter(u => A.alive(s, u));
      const heroesOf = x => party(x).filter(u => A.isHero(s, u)).length;
      const room = A.aliveMonsters(s, p);
      return {
        win: s.winner ? (s.winner.player === p ? 1 : -1) : 0,
        loot: s.players[p].loot, theirLoot: s.players[q].loot,
        party: party(p).reduce((v, u) => v + creatureValue(s, u), 0), theirParty: party(q).reduce((v, u) => v + creatureValue(s, u), 0),
        heroes: heroesOf(p), theirHeroes: heroesOf(q),
        room: room.reduce((v, m) => v + A.health(s, m), 0), cards: s.players[p].hand.length + s.players[p].stash.length,
      };
    }
    function value(s, p) {
      if (s.winner) return s.winner.player === p ? 1000 - s.turn : -1000 + s.turn;
      return side(s, p) - side(s, 1 - p);
    }

    // play on with the test bot until `p` is about to start its next turn (or the game ends)
    function rollout(s, p) {
      const startTurn = s.turn;
      let n = 0;
      while (!s.winner && n++ < 400) {
        if (s.active === p && s.turn > startTurn && !s.pending && ['draw', 'dungeon', 'precombat'].includes(s.phase)) break;
        if (s.turn > startTurn + 2) break;
        const a = policy[engine.actor(s)](s);
        if (!a) break;
        s = engine.apply(s, a);
      }
      return s;
    }

    function candidates(s) {
      const acts = engine.legalActions(s);
      // the order of attacks doesn't matter and the same attack shows up once per target,
      // so cap the list. The test bot's pick is always kept.
      if (acts.length <= opts.maxCands) return acts;
      if (!opts.spread) return acts.slice(0, opts.maxCands);
      // spread: take moves of every kind in turn (plays, attacks, end turn...), so a long list of
      // plays can't push every attack off the end. Move hints use this.
      const groups = {};
      acts.forEach(a => { const k = a.type + (a.mode || ''); (groups[k] = groups[k] || []).push(a); });
      const lists = Object.values(groups), out = [];
      for (let r = 0; out.length < opts.maxCands; r++) {
        let any = false;
        lists.forEach(l => { if (r < l.length && out.length < opts.maxCands) { out.push(l[r]); any = true; } });
        if (!any) break;
      }
      return out;
    }

    const keyOf = G.moveKey; // engine.js

    const bot = function (s) {
      const acts = engine.legalActions(s);
      if (!acts.length) return null;
      const me = engine.actor(s);
      const guess = full[me](s);
      if (acts.length === 1 || s.phase === 'setup' || (guess && guess.urgent)) return guess; // urgent: e.g. Flee a room that would kill the last Hero
      if (opts.trust && rnd() < opts.trust) return guess;
      let cands = candidates(s);
      if (guess && !cands.some(a => keyOf(a) === keyOf(guess))) cands = cands.concat([guess]);
      const totals = cands.map(() => 0), counts = cands.map(() => 0), sums = cands.map(() => null);
      const t0 = Date.now();
      for (let k = 0; k < opts.samples; k++) {
        const base = determinize(s, me);
        cands.forEach((a, i) => {
          let v, end;
          try { end = rollout(engine.apply(base, a), me); v = value(end, me); } catch (e) { return; }
          totals[i] += v; counts[i]++;
          if (opts.explain) { const pt = parts(end, me); sums[i] = sums[i] || {}; Object.keys(pt).forEach(k => { sums[i][k] = (sums[i][k] || 0) + pt[k]; }); }
        });
        if (opts.timeMs && Date.now() - t0 > opts.timeMs && k >= 1) break;
      }
      let best = guess, bv = -Infinity;
      cands.forEach((a, i) => {
        if (!counts[i]) return;
        // small nudge toward the test bot's pick so near-ties don't flip around
        const v = totals[i] / counts[i] + (guess && keyOf(a) === keyOf(guess) ? 0.3 : 0);
        if (v > bv) { bv = v; best = a; }
      });
      const avg = i => { if (!sums[i] || !counts[i]) return null; const o = {}; Object.keys(sums[i]).forEach(k => { o[k] = sums[i][k] / counts[i]; }); return o; };
      const ranked = cands.map((a, i) => ({ a, v: counts[i] ? totals[i] / counts[i] : -Infinity, parts: avg(i) })).sort((x, y) => y.v - x.v);
      bot.last = { ms: Date.now() - t0, cands: cands.length, value: bv, ranked, guess };
      return best;
    };
    bot.determinize = determinize; // for tests
    return bot;
  }

  // The look-ahead on its own, so move hints (src/hints.js) score moves the same way the AI does,
  // whatever the difficulty menu offers.
  G.makeLookahead = makeHard;

  // level: 'default' | 'easy' | 'normal' | 'hard' | 'random' (random = the old click-anything bot)
  G.makeAI = function (engine, level, opts) {
    opts = opts || {};
    if (level === 'random') { const rnd = seeded(opts.seed || 3); return s => G.randomBot(engine, s, rnd); }
    if (level === 'easy') return makeEasy(engine, opts);
    if (level === 'hard') return makeHard(engine, opts);
    if (level === 'default') return makeHard(engine, Object.assign({ samples: 2, trust: 0.65 }, opts));
    return G.makeSmartBot(engine, opts);
  };
})(globalThis.Greed = globalThis.Greed || {});
