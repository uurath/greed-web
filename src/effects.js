// Greed effects: named handlers keyed by card or encounter ID.
// Anything not listed here is shown as text and resolved by hand
// (the Manual tools in the UI), so missing automation never blocks a playtest.
(function (G) {
  const H = G.handlers = { encounters: {}, cards: {}, choices: {} };

  // ---------- helpers ----------
  function liveHeroes(s, a, p) { return a.heroes(s, p).filter(u => a.alive(s, u)); }
  function sortedBy(s, a, list, key, desc) {
    // random tiebreak so "highest Health Hero" ties don't always pick the same card
    const tagged = list.map(u => ({ u, k: key(u), r: a.rand(s) }));
    tagged.sort((x, y) => (desc ? y.k - x.k : x.k - y.k) || x.r - y.r);
    return tagged.map(t => t.u);
  }
  const highestHealth = (s, a, p) => sortedBy(s, a, liveHeroes(s, a, p), u => a.health(s, u), true)[0];
  const lowestHealth = (s, a, p) => sortedBy(s, a, liveHeroes(s, a, p), u => a.health(s, u), false)[0];
  const randomHero = (s, a, p) => { const l = liveHeroes(s, a, p); return l.length ? a.pick(s, l) : null; };
  function encDmg(s, a, uid, n, why) { if (uid) a.damage(s, uid, n, 'encounter', null, why); }
  function allDiedThisTurn(s, a, owner) {
    const e = s.players[owner].encounter;
    return e && e.monsters.every(m => s.objs[m] && s.objs[m].dead && s.objs[m].diedTurn === s.turn);
  }
  function killerOf(s, dead) { return s.objs[dead[dead.length - 1]].rewardTo; }
  // Option buttons. Same-name options (your Mattress Goblin and theirs, two Lizardmen) get the
  // owner and Health added so the buttons can be told apart.
  function cardOpts(s, a, uids) {
    const names = uids.map(u => a.nameOf(s, u));
    return uids.map((u, i) => {
      let label = names[i];
      const same = uids.filter((x, j) => names[j] === label);
      if (same.length > 1) {
        const o = s.objs[u], bits = [];
        if (new Set(same.map(x => s.objs[x].owner)).size > 1 && (o.owner === 0 || o.owner === 1)) bits.push(a.pname(s, o.owner) + "'s");
        if (o.kind === 'monster' || a.zoneOf(s, u) === 'party') bits.push(Math.max(0, a.health(s, u)) + ' Health');
        if (bits.length) label += ' (' + bits.join(', ') + ')';
      }
      return { id: u, label };
    });
  }
  function isUndead(s, a, uid) {
    const o = s.objs[uid], d = a.def(s, uid);
    if (!o || o.kind === 'monster') return /Zombie|Skeleton/.test(o ? o.name : '');
    return (d && d.tribeBase === 'Undead') || (o.subclass && a.def(s, o.subclass).id === 'blackguard');
  }
  function attachedGear(s, a, p) {
    const out = [];
    a.heroes(s, p).forEach(h => (s.objs[h].gear || []).forEach(g => out.push(g)));
    return out;
  }
  function detachGear(s, g) { Object.values(s.objs).forEach(h => { if (h.gear) h.gear = h.gear.filter(x => x !== g); }); }

  // ---------- generic choice handlers ----------
  H.choices.stashFromHand = (s, a, ctx, id) => { if (id !== 'skip') a.stashCard(s, id, ctx.why); };
  H.choices.condOnHero = (s, a, ctx, id) => { a.addCond(s, id, ctx.cond, ctx.until); };
  H.choices.addToHand = (s, a, ctx, id) => {
    if (id === 'skip') return;
    const o = s.objs[id];
    a.moveTo(s, id, 'hand');
    a.log(s, `${a.nameOf(s, id)} goes to ${a.pname(s, o.owner)}'s hand.`, o.owner);
    if (ctx.next) H.choices[ctx.next.handler](s, a, ctx.next.ctx, null, o.owner);
  };
  H.choices.healFull = (s, a, ctx, id) => a.heal(s, id, Infinity);

  // ---------- Encounters (The Dragon's Lair) ----------
  function lookTop3Stash(type, label) {
    return {
      onFlip(s, a, p) {
        const P = s.players[p];
        const top = P.deck.splice(0, 3);
        const keep = [], bottom = [];
        top.forEach(u => (a.def(s, u).type === type ? keep : bottom).push(u));
        // private: the cards that go back to the bottom stay secret from the other player
        a.logPrivate(s, `Looks at ${top.map(u => a.nameOf(s, u)).join(', ') || 'nothing'}.`, `${a.pname(s, p)} looks at the top ${top.length} cards of their Main deck.`, p);
        keep.forEach(u => { P.stash.push(u); a.log(s, `${a.nameOf(s, u)} is stashed (${label}).`, p); if (H.onStash) H.onStash(s, a, p, u); }); // a stash on your turn counts (Bonnie)
        bottom.forEach(u => P.deck.push(u));
      },
      endPhase(s, a, owner, v) { encDmg(s, a, highestHealth(s, a, v), 3, 'End Phase'); },
    };
  }
  H.encounters['enc-lightfist-inn'] = lookTop3Stash('Item', 'Item');
  H.encounters['enc-fireforge-tavern'] = lookTop3Stash('Spell', 'Spell');
  H.encounters['enc-stockade'] = lookTop3Stash('Companion', 'Companion');

  H.encounters['enc-ambush-at-the-inn'] = {
    onFlip(s, a, p) {
      const l = liveHeroes(s, a, p);
      a.ask(s, p, 'Ambush at the Inn: pick one of your Heroes to be Slowed this turn.', cardOpts(s, a, l), 'condOnHero',
        { cond: 'Slowed', until: a.untilEndOfThisTurn(s) });
    },
    endPhase(s, a, owner, v) {
      const brute = a.aliveMonsters(s, owner).some(m => s.objs[m].base === 'Orc Brute');
      a.partyCreatures(s, v).filter(u => a.alive(s, u)).forEach(u => encDmg(s, a, u, brute ? 2 : 1, 'Ambush at the Inn'));
    },
  };
  H.encounters['enc-local-graveyard'] = {
    onFlip(s, a, p) { const h = randomHero(s, a, p); if (h) a.addCond(s, h, 'Disarmed', a.untilEndOfThisTurn(s)); },
    endPhase(s, a, owner, v) { a.aliveMonsters(s, owner).forEach(m => encDmg(s, a, highestHealth(s, a, v), 2, s.objs[m].name)); },
    onRewards(s, a, owner, dead) { if (allDiedThisTurn(s, a, owner)) a.gainLoot(s, killerOf(s, dead), 1, 'all Zombies in one turn'); },
  };
  H.encounters['enc-watch-house-on-fire'] = {
    onFlip(s, a, p) {
      const P = s.players[p];
      const top = P.deck.splice(0, 3);
      top.forEach(u => { P.exhausted.push(u); });
      a.log(s, `Exhausts ${top.map(u => a.nameOf(s, u)).join(', ') || 'nothing'}.`, p);
      const ok = top.filter(u => ['Hero', 'Heroic Class', 'Subclass'].includes(a.def(s, u).type));
      a.ask(s, p, 'Watch House on Fire: add 1 of these to your hand.', cardOpts(s, a, ok), 'addToHand', {});
    },
    endPhase(s, a, owner, v) { a.aliveMonsters(s, owner).forEach(m => encDmg(s, a, randomHero(s, a, v), 3, s.objs[m].name)); },
    onRewards(s, a, owner, dead) { if (allDiedThisTurn(s, a, owner)) a.gainLoot(s, killerOf(s, dead), 2, 'both Orcs in one turn'); },
  };
  H.encounters['enc-the-dark-gates'] = {
    endPhase(s, a, owner, v) {
      const l = liveHeroes(s, a, v);
      if (!l.length) return;
      let t = sortedBy(s, a, l, u => a.armorNow(s, u), true)[0];
      if (a.armorNow(s, t) === 0) t = sortedBy(s, a, l, u => a.def(s, u).armor || 0, true)[0];
      encDmg(s, a, t, 6, 'Ogre');
    },
  };
  H.encounters['enc-castle-courtyard'] = {
    onFlip(s, a, p) { encDmg(s, a, lowestHealth(s, a, p), 3, 'Castle Courtyard'); },
    endPhase(s, a, owner, v) { a.aliveMonsters(s, owner).forEach(m => encDmg(s, a, lowestHealth(s, a, v), 3, s.objs[m].name)); },
    onRewards(s, a, owner, dead) { if (allDiedThisTurn(s, a, owner)) a.gainLoot(s, killerOf(s, dead), 1, 'all Worgs in one turn'); },
  };
  function charmAndForce(s, a, p, until) {
    const l = liveHeroes(s, a, p);
    if (!l.length) return;
    const h = a.pick(s, l);
    a.addCond(s, h, 'Charmed', until);
    const others = l.filter(u => u !== h);
    if (others.length) {
      const t = a.pick(s, others);
      s.forced.push({ player: p, uid: h, target: t });
      a.log(s, `${a.nameOf(s, h)} must attack ${a.nameOf(s, t)} in ${a.pname(s, p)}'s next combat.`, p);
    }
  }
  H.encounters['enc-lillith-the-succubus'] = {
    onFlip(s, a, p) { charmAndForce(s, a, p, a.untilStartOfNext(s, p)); },
    endPhase(s, a, owner, v) { charmAndForce(s, a, v, a.untilEndOfNext(s, v)); },
    onRewards(s, a, owner, dead) {
      const k = killerOf(s, dead);
      const l = liveHeroes(s, a, k).filter(u => s.objs[u].damage > 0);
      a.ask(s, k, 'Lillith Reward: remove all damage from one of your Heroes.', cardOpts(s, a, l), 'healFull', {});
    },
  };
  H.encounters['enc-madman-s-pathway'] = {
    onFlip(s, a, p) {
      const next = s.players[p].encDeck[0];
      s.players[p].encounter.revealed = next || null;
      if (next) a.log(s, `Revealed next Encounter: ${a.db.encounters[next].name}.`, p);
    },
    endPhase(s, a, owner, v) {
      const top = s.players[v].deck[0];
      if (!top) return;
      const c = a.def(s, top).cost || 0;
      a.log(s, `Reveals ${a.nameOf(s, top)} (cost ${c}).`, v);
      const cr = a.partyCreatures(s, v).filter(u => a.alive(s, u));
      if (cr.length && c) encDmg(s, a, a.pick(s, cr), c, 'Floating Eye');
    },
    onRewards(s, a, owner, dead) {
      const k = killerOf(s, dead), P = s.players[k];
      if (!P.deck.length) return;
      const u = P.deck[0];
      a.draw(s, k, 1);
      a.ask(s, k, `Floating Eye Reward: you drew ${a.nameOf(s, u)}. Stash it?`, [{ id: u, label: 'Stash it' }, { id: 'skip', label: 'Keep in hand' }], 'stashFromHand', { why: 'Floating Eye' });
    },
  };
  H.encounters['enc-den-of-scattered-bones'] = {
    endPhase(s, a, owner, v) { a.aliveMonsters(s, owner).forEach(m => encDmg(s, a, highestHealth(s, a, v), 1, s.objs[m].name)); },
    onRewards(s, a, owner, dead) { if (!a.monstersOf(s, owner).length) a.gainLoot(s, killerOf(s, dead), 2, 'slew the last Skeleton'); },
  };
  H.encounters['enc-oozing-hallway'] = {
    onFlip(s, a, p) {
      const h = highestHealth(s, a, p);
      if (h) { a.addCond(s, h, 'Feared', a.untilStartOfNext(s, p)); encDmg(s, a, h, 2, 'Oozing Hallway'); }
    },
    endPhase(s, a, owner, v) {
      const l = sortedBy(s, a, liveHeroes(s, a, v), u => a.health(s, u), false);
      const h = l[1] || l[0];
      if (h) { a.addCond(s, h, 'Feared', a.untilStartOfNext(s, v)); encDmg(s, a, h, 2, 'Gelatinous Cube'); }
    },
    onRewards(s, a, owner, dead) {
      const k = killerOf(s, dead), P = s.players[k];
      const items = P.exhausted.filter(u => a.def(s, u).type === 'Item');
      const hs = P.exhausted.filter(u => a.def(s, u).type === 'Hero');
      const itemStep = { handler: 'oozeItem', ctx: { items } };
      if (!a.ask(s, k, 'Gelatinous Cube Reward: take 1 Hero from your Exhausted pile.', cardOpts(s, a, hs), 'addToHand', { next: itemStep }))
        H.choices.oozeItem(s, a, { items }, null, k);
    },
  };
  H.choices.oozeItem = (s, a, ctx, _id, p) => {
    const items = s.players[p].exhausted.filter(u => a.def(s, u).type === 'Item');
    a.ask(s, p, 'Gelatinous Cube Reward: take 1 Item from your Exhausted pile.', cardOpts(s, a, items), 'addToHand', {});
  };
  H.encounters['enc-ritual-chamber'] = {
    onFlip(s, a, p) {
      a.ask(s, p, 'Ritual Chamber: Exhaust a Hero in your Party Zone (and everything on it).', cardOpts(s, a, a.heroes(s, p)), 'ritualExhaust', {});
    },
    endPhase(s, a, owner, v) {
      const alive = a.aliveMonsters(s, owner).map(m => s.objs[m].base);
      if (alive.includes('Ritual Chalice')) [0, 1].forEach(q => liveHeroes(s, a, q).forEach(u => a.damage(s, u, 2, 'lose', null, 'Ritual Chalice')));
      if (alive.includes('Ritual Knife')) knifeNext(s, a, { order: [s.active, a.opp(s.active)], i: 0, n: 0 });
    },
    onRewards(s, a, owner, dead) {
      dead.forEach(m => {
        if (s.objs[m].base === 'Ritual Chalice') { a.log(s, 'Chalice defeated: all Heroes heal to full.'); [0, 1].forEach(q => a.heroes(s, q).forEach(u => a.heal(s, u, Infinity))); }
        if (s.objs[m].base === 'Ritual Knife') a.log(s, 'Knife defeated: both players may play a Hero card from any zone. (Resolve by hand with Manual > Move to party.)');
      });
    },
  };
  // Ritual Knife End Phase: each player in turn (active player first) may exhaust up to 2
  // Companions, one at a time. For each Companion they keep, the other player gains 2 loot.
  const KNIFE_MAX = 2, KNIFE_LOOT = 2;
  function knifeComps(s, a, q) { return a.partyCreatures(s, q).filter(u => !a.isHero(s, u) && a.alive(s, u)); }
  function knifeNext(s, a, ctx) {
    while (ctx.i < ctx.order.length) {
      const q = ctx.order[ctx.i], comps = knifeComps(s, a, q);
      if (comps.length && ctx.n < KNIFE_MAX) {
        const k = comps.length, left = KNIFE_MAX - ctx.n;
        const opts = cardOpts(s, a, comps).map(o => ({ id: o.id, label: `Exhaust ${o.label}` }))
          .concat([{ id: 'keep', label: `Keep ${k === 1 ? 'it' : 'all ' + k} (${a.pname(s, a.opp(q))} gains ${k * KNIFE_LOOT} loot)` }]);
        a.ask(s, q, `Ritual Knife: ${a.pname(s, q)}, exhaust up to ${left}${ctx.n ? ' more' : ''} Companion${left > 1 ? 's' : ''}? For each Companion you keep, ${a.pname(s, a.opp(q))} gains ${KNIFE_LOOT} loot.`, opts, 'knifeExhaust', ctx);
        return;
      }
      knifeSettle(s, a, q, comps.length);
      ctx.i++; ctx.n = 0;
    }
  }
  function knifeSettle(s, a, q, kept) {
    if (kept) a.gainLoot(s, a.opp(q), kept * KNIFE_LOOT, `Ritual Knife: ${a.pname(s, q)} kept ${kept} Companion${kept > 1 ? 's' : ''}`);
    else a.log(s, `Ritual Knife: ${a.pname(s, q)} has no Companions in play.`, q);
  }
  H.choices.knifeExhaust = (s, a, ctx, id, p) => {
    ctx = { order: ctx.order, i: ctx.i, n: ctx.n };
    if (id === 'keep') { knifeSettle(s, a, p, knifeComps(s, a, p).length); ctx.i++; ctx.n = 0; }
    else {
      const o = s.objs[id];
      (o.gear || []).forEach(g => a.exhaustCard(s, g, 'Ritual Knife'));
      a.exhaustCard(s, id, 'Ritual Knife');
      ctx.n++;
    }
    knifeNext(s, a, ctx);
  };
  H.choices.ritualExhaust = (s, a, ctx, id, p) => {
    const o = s.objs[id];
    (o.gear || []).forEach(g => a.exhaustCard(s, g, 'Ritual Chamber'));
    if (o.subclass) a.exhaustCard(s, o.subclass, 'Ritual Chamber');
    if (o.heroic) a.exhaustCard(s, o.heroic, 'Ritual Chamber');
    a.exhaustCard(s, id, 'Ritual Chamber');
    const back = s.players[p].exhausted.filter(u => u !== id && a.def(s, u).type === 'Hero');
    if (!back.length) { a.log(s, 'No other Hero in the Exhausted pile, nothing comes back.', p); return; }
    a.ask(s, p, 'Ritual Chamber: choose a Hero from your Exhausted pile to return to your Party Zone.', cardOpts(s, a, back), 'ritualReturn', {});
  };
  H.choices.ritualReturn = (s, a, ctx, id, p) => {
    if (a.heroes(s, p).length >= a.cfg.maxHeroes) { // 2.3: a 5th Hero fizzles and stays Exhausted
      a.log(s, `${a.nameOf(s, id)} can't come into play with 4 Heroes out. It stays Exhausted.`, p); return;
    }
    a.moveTo(s, id, 'party');
    s.objs[id].entered = s.turn; // cannot act until your next turn
    a.log(s, `${a.nameOf(s, id)} returns to the Party Zone. It cannot act until next turn.`, p);
  };
  H.encounters['enc-slave-pens'] = {
    onFlip(s, a, p) { s.players[p].encounter.noFlee = true; },
    endPhase(s, a, owner, v) {
      const l = liveHeroes(s, a, v).filter(u => a.heroClass(s, u) !== 'Rogue');
      if (!l.length) return;
      const h = a.pick(s, l);
      a.addCond(s, h, 'Disarmed', a.untilStartOfNext(s, v));
      a.addCond(s, h, 'Feared', a.untilStartOfNext(s, v));
    },
    onRewards(s, a, owner, dead) {
      if (a.monstersOf(s, owner).length) return;
      const k = killerOf(s, dead);
      for (let i = 0; i < 2; i++) {
        const u = a.newObj(s, { kind: 'token', owner: k, token: { id: 'token-human-soldier', name: 'Human Soldier', type: 'Companion',
          health: a.cfg.R28_soldierHealth, attack: 1, armor: 1, effects: {}, tags: [], tribeBase: '', race: '', cls: '' } });
        a.creatureInit(s.objs[u]); s.objs[u].entered = s.turn;
        s.players[k].party.push(u);
      }
      a.log(s, `Final blow: 2 Human Soldiers join ${a.pname(s, k)}'s Party Zone (Health ${a.cfg.R28_soldierHealth}, Attack 1, Armor 1).`, k);
    },
  };
  H.encounters['enc-the-loot-goblin'] = {
    skipBaseReward: true,
    onFlip(s, a, p) {
      const g = a.aliveMonsters(s, p)[0];
      a.log(s, 'Loot Goblin: every Hero on both sides attacks it once (auto, since each hit pays 1 loot).', p);
      [p, a.opp(p)].forEach(q => liveHeroes(s, a, q).forEach(h => {
        if (!a.alive(s, g)) return;
        a.gainLoot(s, q, 1, 'hit the Loot Goblin');
        a.damage(s, g, a.stats(s, h).attack, 'combat', q, a.nameOf(s, h));
      }));
    },
    endPhase(s, a, owner) {
      a.aliveMonsters(s, owner).forEach(m => { s.objs[m].dead = true; });
      a.log(s, 'The Loot Goblin removes itself from the game. No Rewards.', owner);
    },
    onRewards(s, a, owner, dead) {
      const k = killerOf(s, dead);
      H.choices.goblinStash(s, a, { order: [k, a.opp(k)] }, null);
    },
  };
  H.choices.goblinStash = (s, a, ctx, id, who) => {
    if (id && id !== 'skip') { a.moveTo(s, id, 'stash'); a.log(s, `${a.nameOf(s, id)} goes from Exhausted to Stash.`, who); }
    const order = ctx.order.slice();
    while (order.length) {
      const q = order.shift();
      const ex = s.players[q].exhausted;
      if (a.ask(s, q, 'Loot Goblin Reward: add 1 Exhausted card to your Stash.', cardOpts(s, a, ex), 'goblinStash', { order })) return;
    }
  };
  H.encounters['enc-bellowing-pit'] = {
    onFlip(s, a, p) { a.loseLoot(s, p, 3, 'Bellowing Pit'); a.loseLoot(s, a.opp(p), 3, 'Bellowing Pit'); },
    endPhase(s, a, owner, v) {
      const trolls = a.aliveMonsters(s, owner).length;
      H.choices.trollPick(s, a, { v, left: trolls * 2, picked: [] }, null);
    },
  };
  H.choices.trollPick = (s, a, ctx, id) => {
    if (id) { a.damage(s, id, 2, 'encounter', null, 'Cave Troll'); ctx.picked.push(id); ctx.left--; }
    if (ctx.left <= 0) return;
    if (ctx.picked.length % 2 === 0) ctx.picked = []; // each Troll hits 2 different creatures
    const l = a.partyCreatures(s, ctx.v).filter(u => a.alive(s, u) && !ctx.picked.includes(u));
    const chooser = a.opp(ctx.v);
    if (!a.ask(s, chooser, `Cave Troll: pick a creature of ${a.pname(s, ctx.v)}'s to take 2 damage (${ctx.left} hits left).`, cardOpts(s, a, l), 'trollPick', ctx)) return;
  };
  H.encounters['enc-zayvrot-the-red-death'] = {
    skipBaseReward: true,
    onFlip(s, a, p) {
      liveHeroes(s, a, p).forEach(h => { encDmg(s, a, h, 3, 'Zayvrot'); a.addCond(s, h, 'Feared', a.untilStartOfNext(s, p)); });
    },
    endPhase(s, a, owner) {
      const all = liveHeroes(s, a, 0).concat(liveHeroes(s, a, 1));
      if (!all.length) return;
      const top = sortedBy(s, a, all, u => a.health(s, u), true)[0];
      all.forEach(u => encDmg(s, a, u, u === top ? 4 : 1, 'Huge Red Dragon'));
    },
    onRewards(s, a, owner) { a.gainLoot(s, owner, 10, 'Zayvrot defeated'); a.draw(s, owner, 3); },
  };

  // ---------- Cards ----------
  H.cards['backpack'] = {
    onUse(s, a, p) {
      a.ask(s, p, 'Backpack: stash a card from your hand.', cardOpts(s, a, s.players[p].hand).concat([{ id: 'skip', label: 'Nothing' }]), 'stashFromHand', { why: 'Backpack' });
    },
  };
  H.cards['belt-pouch'] = {
    onUse(s, a, p) {
      a.ask(s, p, 'Belt Pouch: stash an Item from your Party Zone.', cardOpts(s, a, attachedGear(s, a, p)), 'beltPouch', {});
    },
  };
  H.choices.beltPouch = (s, a, ctx, id) => { detachGear(s, id); a.stashCard(s, id, 'Belt Pouch'); };
  H.cards['flint-and-steel'] = {
    onUse(s, a, p) {
      const items = s.players[p].stash.filter(u => a.def(s, u).type === 'Item');
      if (!a.ask(s, p, 'Flint and Steel: exhaust an Item from your Stash.', cardOpts(s, a, items), 'flint', {}))
        a.log(s, 'No Item in Stash to exhaust.', p);
    },
  };
  H.choices.flint = (s, a, ctx, id, p) => {
    a.exhaustCard(s, id, 'Flint and Steel');
    a.draw(s, p, 1);
    a.ask(s, p, 'Flint and Steel: stash 1 card from your hand.', cardOpts(s, a, s.players[p].hand), 'stashFromHand', { why: 'Flint and Steel' });
  };
  H.cards['rix-the-ready'] = {
    onPlay(s, a, p, uid) {
      const P = s.players[p];
      // Equip (2) still follows the Gear's class (a Wizard-only Gear can't go on Rix, a Warrior)
      const cls = a.heroClass(s, uid);
      const gear = P.stash.filter(u => { const d = a.def(s, u); return d.isGear && (!d.cls || d.cls === 'Neutral' || d.cls === cls) && Math.max(0, a.cost(s, u, p) - 2) <= P.loot; });
      a.ask(s, p, 'Rix the Ready On Play: Equip (2) a Gear from your Stash to Rix?', cardOpts(s, a, gear).concat([{ id: 'skip', label: 'No' }]), 'equipX', { host: uid, x: 2 });
    },
  };
  H.choices.equipX = (s, a, ctx, id, p) => {
    if (id === 'skip') return;
    const c = Math.max(0, a.cost(s, id, p) - ctx.x);
    a.loseLoot(s, p, c, a.nameOf(s, id));
    const h = s.objs[ctx.host], d = a.def(s, id);
    const slot = d.tags.find(t => ['Weapon', 'Armor', 'Shield'].includes(t));
    if (slot) h.gear.filter(g => a.def(s, g).tags.includes(slot)).forEach(g => { h.gear = h.gear.filter(x => x !== g); a.stashCard(s, g, 'replaced'); });
    a.removeFromZones(s, id); s.objs[id].attachedTo = ctx.host; h.gear.push(id);
    a.log(s, `${d.name} is equipped to ${a.nameOf(s, ctx.host)}.`, p);
  };

  // ---------- Placeholder cards (Nov 29 2026, for Mitch to rewrite) ----------
  // Simple on purpose so they can be automated. Each one turns on Hero lines that
  // had nothing to work with (Companions, Spells and Traps).
  H.choices.healN = (s, a, ctx, id) => { if (id !== 'skip') a.heal(s, id, ctx.n); };
  const hurtHeroes = (s, a, p) => liveHeroes(s, a, p).filter(u => s.objs[u].damage > 0);
  H.cards['lynx-medic'] = {
    onPlay(s, a, p) {
      const l = hurtHeroes(s, a, p);
      if (!a.ask(s, p, 'Lynx Medic: heal 3 damage from one of your Heroes.', cardOpts(s, a, l), 'healN', { n: 3 }))
        a.log(s, 'Lynx Medic: none of your Heroes are hurt.', p);
    },
  };
  H.cards['heal'] = {
    onUse(s, a, p) {
      const l = hurtHeroes(s, a, p);
      if (!a.ask(s, p, 'Heal: remove 4 damage from one of your Heroes.', cardOpts(s, a, l), 'healN', { n: 4 }))
        a.log(s, 'Heal: none of your Heroes are hurt.', p);
    },
  };
  // monstersOnly: the first player's first turn, when attacks can only target monsters.
  function spellTargets(s, a, sides, monstersOnly) {
    const out = [];
    sides.forEach(q => {
      if (!monstersOnly) a.partyCreatures(s, q).filter(u => a.alive(s, u) && !(H.untargetable && H.untargetable(s, a, u))).forEach(u => out.push(u));
      a.aliveMonsters(s, q).forEach(m => out.push(m));
    });
    return out;
  }
  // An attack Spell starts the Combat Phase. Its damage waits for the Reaction Phase and lands
  // with all other combat damage (doc: Combat order), so the defender can react to it.
  H.choices.spellDamage = (s, a, ctx, id, p) => {
    const t = s.objs[id];
    if (t.kind === 'monster' && t.owner !== p) s.flags.attackedOpp = true; // counts as attacking their monsters
    a.enterCombat(s);
    s.spellHits = (s.spellHits || []).concat([{ target: id, dmg: ctx.n, side: p, name: ctx.why, kind: 'magic', src: ctx.caster || null }]);
    a.log(s, `${ctx.why} targets ${a.nameOf(s, id)}: ${ctx.n} magic damage when combat damage lands.`, p);
  };
  H.cards['fireball'] = {
    onUse(s, a, p, uid, caster) {
      const d = a.db.cards['fireball'];
      const phoenix = (d.tags || []).includes('Fire') && liveHeroes(s, a, p).some(u => a.def(s, u).id === 'phoenix');
      const n = 3 + (phoenix ? 1 : 0);
      a.ask(s, p, `Fireball: deal ${n} magic damage to a creature${phoenix ? ' (+1 from Phoenix)' : ''}.`,
        cardOpts(s, a, spellTargets(s, a, [a.opp(p), p], s.turn === 1)), 'spellDamage', { n, why: 'Fireball', caster });
    },
  };
  H.choices.poisonIt = (s, a, ctx, id) => a.addCond(s, id, 'Poisoned', ctx.until);
  H.cards['poison-strikes'] = {
    onUse(s, a, p) {
      const q = a.opp(p);
      const l = a.partyCreatures(s, q).filter(u => a.alive(s, u) && !(H.untargetable && H.untargetable(s, a, u)));
      if (!a.ask(s, p, 'Poison Strikes: Poison an enemy Hero or Companion until the end of their next turn.', cardOpts(s, a, l), 'poisonIt', { until: a.untilEndOfNext(s, q) }))
        a.log(s, 'Poison Strikes: no enemy to Poison.', p);
    },
  };
  H.choices.trapHit = (s, a, ctx, id) => {
    s.trapHits = (s.trapHits || []).concat([{ target: id, dmg: ctx.n, side: ctx.side, name: ctx.name, src: null }]);
    a.log(s, `${ctx.name} catches ${a.nameOf(s, id)}: ${ctx.n} damage when combat damage lands.`, ctx.side);
  };
  H.cards['rusty-bear-trap'] = {
    onSpring(s, a, q) {
      const l = [...new Set(s.attacks.map(x => x.uid))].filter(u => s.objs[u] && a.alive(s, u));
      if (!a.ask(s, q, 'Rusty Bear Trap: pick an attacking creature to take 3 damage.', cardOpts(s, a, l), 'trapHit', { n: 3, side: q, name: 'Rusty Bear Trap' }))
        a.log(s, 'Rusty Bear Trap snaps shut on nothing.', q);
    },
  };

  // ---------- Reactions on cards: Guard, Hide, Gutsmack, Werebat ----------
  // Guard (Buckler, Tower Shield): "When one of your creatures is targeted by a non-spell attack,
  // change the target to this Hero." Melee attacks are the only non-spell attacks so far.
  const GUARD = { 'buckler': 'Buckler', 'tower-shield': 'Tower Shield' };
  H.reactionActions = (s, a, q) => {
    const A = [];
    const nm = u => a.nameOf(s, u);
    const untgt = u => !!(H.untargetable && H.untargetable(s, a, u));
    const live = s.attacks.filter(x => x.target !== 'stash' && s.objs[x.target] && s.objs[x.uid] && s.objs[x.target].owner === q);
    const mine = a.partyCreatures(s, q).filter(u => a.alive(s, u));
    mine.filter(r => !s.objs[r].used.reaction && !a.hasCond(s.objs[r], 'Feared')).forEach(r => {
      const d = a.def(s, r);
      const gids = a.hasCond(s.objs[r], 'Disarmed') ? [] : (s.objs[r].gear || []).map(g => a.def(s, g).id);
      Object.keys(GUARD).filter(g => gids.includes(g)).forEach(g => {
        if (untgt(r)) return;
        live.filter(x => x.target !== r).forEach(x => A.push({ type: 'cardReaction', mode: g, uid: r, source: r, target: x.uid, id: r,
          label: `Guard (${GUARD[g]}): ${nm(r)} takes ${nm(x.uid)}'s hit on ${nm(x.target)}` }));
      });
      if (gids.includes('hide')) live.filter(x => x.target === r && !x.hid).forEach(x => A.push({ type: 'cardReaction', mode: 'hide', uid: r, source: r, target: x.uid, id: r,
        label: `Hide: ${nm(x.uid)}'s hit on ${nm(r)} deals 2 less` }));
      if (d.id === 'gutsmack') {
        const undead = mine.filter(u => isUndead(s, a, u) && !untgt(u));
        live.forEach(x => undead.filter(u => u !== x.target).forEach(u => A.push({ type: 'cardReaction', mode: 'gutsmack', uid: r, source: r, target: x.uid, id: u,
          label: `Gutsmack: ${nm(x.uid)} hits ${nm(u)} instead of ${nm(x.target)}` })));
      }
      if (d.id === 'werebat') {
        const comps = mine.filter(u => a.def(s, u).type === 'Companion');
        live.filter(x => x.target === r).forEach(x => comps.forEach(c => A.push({ type: 'cardReaction', mode: 'werebat', uid: r, source: r, target: x.uid, id: c,
          label: `Werebat: send ${nm(x.uid)}'s hit to ${nm(c)}` })));
      }
    });
    return A;
  };
  H.doReaction = (s, a, act, q) => {
    const x = act.mode === 'hide' ? s.attacks.find(y => y.uid === act.target && y.target === act.uid) : s.attacks.find(y => y.uid === act.target);
    if (!x) return;
    if (act.mode === 'hide') {
      x.reduce = (x.reduce || 0) + 2; x.hid = true;
      a.log(s, `${a.nameOf(s, act.uid)} uses Hide: ${a.nameOf(s, x.uid)}'s hit deals 2 less.`, q);
      return;
    }
    const was = x.target;
    x.target = act.id;
    const why = act.mode === 'gutsmack' ? 'Gutsmack' : act.mode === 'werebat' ? 'Werebat' : `Guard, ${GUARD[act.mode]}`;
    a.log(s, `${why}: ${a.nameOf(s, x.uid)} now hits ${a.nameOf(s, act.id)} instead of ${a.nameOf(s, was)}.`, q);
    if (act.mode === 'tower-shield') {
      s.objs[act.uid].dmgPool = { turn: s.turn, n: 2, why: 'Tower Shield' };
    }
  };

  // ---------- passives and hooks ----------
  const hasAlive = (s, a, p, id) => a.partyCreatures(s, p).some(u => a.def(s, u).id === id && a.alive(s, u));
  // note(label, change) is optional: the board's stat breakdown uses it to name each change.
  H.modifyStats = (s, a, uid, st, base, note) => {
    const o = s.objs[uid], d = a.def(s, uid), n = note || (() => {});
    const gear = (o.gear || []).map(g => a.def(s, g));
    const weapons = gear.filter(g => g.tags.includes('Weapon')).length;
    if (d.id === 'beastman' && weapons) { st.attack += 2 * weapons; n('Beastman Passive (+2 per Weapon)', { attack: 2 * weapons }); }
    if (o.subclass && a.def(s, o.subclass).id === 'berserker') { st.attack += base.armor || 0; st.armorMax -= base.armor || 0; if (base.armor) n('Berserker (Armor becomes Attack)', { attack: base.armor, armor: -base.armor }); }
    if (d.race === 'Dwarf' && d.id !== 'luva-lightfist' && hasAlive(s, a, o.owner, 'luva-lightfist')) { st.attack += 1; st.armorMax += 1; n('Luva Lightfist (Dwarves +1/+1)', { attack: 1, armor: 1 }); }
  };
  H.modifyCost = (s, a, uid, p, c) => {
    const d = a.def(s, uid);
    if (d.isGear && hasAlive(s, a, p, 'fili-fireforge')) c -= 1;
    return c;
  };
  H.noSlotLimit = (s, a, host, slot) => slot === 'Weapon' && a.def(s, host).id === 'beastman';
  H.attackBonus = (s, a, uid, target, isReaction) => {
    const o = s.objs[uid], d = a.def(s, uid);
    let b = 0;
    const disarmed = a.hasCond(o, 'Disarmed');
    const gear = disarmed ? [] : (o.gear || []).map(g => a.def(s, g).id);
    if (!isReaction && d.id === 'fili-fireforge' && !disarmed) b += (o.gear || []).length; // 2.6: no bonus while Disarmed
    if (isReaction && gear.includes('whip')) b += 1;
    if (isReaction && gear.includes('spear')) b += 2;
    const sub = o.subclass ? a.def(s, o.subclass).id : null;
    if (sub === 'undead-hunter' && target !== 'stash' && isUndead(s, a, target)) b += 2;
    if (isUndead(s, a, uid) && a.heroes(s, o.owner).some(h => s.objs[h].subclass && a.def(s, s.objs[h].subclass).id === 'undead-hunter')) b -= 2;
    return b;
  };
  H.beforeHit = (s, a, h) => {
    const src = a.def(s, h.src), t = s.objs[h.target];
    if (src && src.id === 'werebat' && t.kind !== 'monster' && a.isHero(s, h.target)) {
      a.stealLoot(s, t.owner, h.side, h.dmg, 'Werebat');
      return true;
    }
    if (t.kind === 'monster' && t.base === 'The Loot Goblin' && a.isHero(s, h.src)) a.gainLoot(s, h.side, 1, 'hit the Loot Goblin');
    return false;
  };
  H.untargetable = (s, a, u) => a.def(s, u).id === 'banshee-of-lady-rose';
  H.armorStopsMagic = (s, a, u) => { const d = a.def(s, u); return d && d.id === 'banshee-of-lady-rose'; };
  // Werebat (simplified draft, Nov 29 2026): "Counterattacks can't target this Hero."
  // Old text: Reactions cannot target this Hero when it attacks a Hero with 1 or fewer Items equipped.
  H.reactionBlocked = (s, a, attacker) => a.def(s, attacker).id === 'werebat';
  H.onStash = (s, a, owner) => {
    if (s.active !== owner) return;
    a.partyCreatures(s, owner).filter(u => a.def(s, u).id === 'bonnie-big-back' && a.alive(s, u)).forEach(u => {
      s.objs[u].mods.push({ attack: 1, why: 'Bonnie Big Back Passive (stashed a card)', until: { at: 'end', turn: s.turn + 1 } });
      a.log(s, 'Bonnie Big Back gains 1 Attack until the end of the opponent\'s turn.', owner);
    });
  };
})(globalThis.Greed = globalThis.Greed || {});
