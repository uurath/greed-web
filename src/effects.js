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
      if (!a.canStash(s, u)) { a.log(s, `Floating Eye Reward: drew ${a.nameOf(s, u)} (a Hero, so it can't be stashed).`, k); return; }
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
    if (!a.heroRoom(s, p, id)) { // 2.3: a 5th Hero fizzles and stays Exhausted (2.7: so does a 2nd copy)
      a.log(s, `${a.nameOf(s, id)} can't come into play: ${a.heroRoomWhy(s, p, id)}. It stays Exhausted.`, p); return;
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
      const ex = s.players[q].exhausted.filter(u => a.canStash(s, u));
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
      a.ask(s, p, 'Backpack: stash a card from your hand.', cardOpts(s, a, s.players[p].hand.filter(u => a.canStash(s, u))).concat([{ id: 'skip', label: 'Nothing' }]), 'stashFromHand', { why: 'Backpack' });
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
    a.ask(s, p, 'Flint and Steel: stash 1 card from your hand.', cardOpts(s, a, s.players[p].hand.filter(u => a.canStash(s, u))), 'stashFromHand', { why: 'Flint and Steel' });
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
  // Fireball (from Mitch, Nov 30 2026): Main Action. "For every 5 more loot your opponent has over you,
  // deal 1 damage to all Heroes." All Heroes = both players' Heroes (doc: Targeting). Counted after you pay
  // for it. Spell damage is magic. Like any attack Spell, it lands with combat damage after Reactions.
  // Old placeholder (Nov 29 2026): Quick Action, deal 3 magic damage to a creature.
  G.fireballDamage = (s, a, p, payNow) => {
    const q = a.opp(p);
    const mine = s.players[p].loot - (payNow || 0);
    return Math.max(0, Math.floor((s.players[q].loot - mine) / 5));
  };
  H.cards['fireball'] = {
    onUse(s, a, p, uid, caster) {
      const d = a.db.cards['fireball'];
      const n = G.fireballDamage(s, a, p);
      if (!n) { a.log(s, `Fireball: ${a.pname(s, a.opp(p))} doesn't have 5 or more loot over you, so it deals no damage.`, p); return; }
      const phoenix = (d.tags || []).includes('Fire') && liveHeroes(s, a, p).some(u => a.def(s, u).id === 'phoenix');
      const dmg = n + (phoenix ? 1 : 0);
      const all = liveHeroes(s, a, p).concat(liveHeroes(s, a, a.opp(p)));
      if (!all.length) return;
      a.enterCombat(s);
      s.spellHits = (s.spellHits || []).concat(all.map(t => ({ target: t, dmg, side: p, name: 'Fireball', kind: 'magic', src: caster || null })));
      a.log(s, `Fireball: ${a.pname(s, a.opp(p))} has ${s.players[a.opp(p)].loot - s.players[p].loot} more loot, so every Hero takes ${dmg} magic damage${phoenix ? ' (+1 from Phoenix)' : ''} when combat damage lands.`, p);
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
      // Guard X on a creature (Ghost Boy: Guard 2, Lizardman Priest's Soldier: Guard 1): takes the hit, X less this turn
      const gx = d.id === 'ghost-boy' ? 2 : (d.guard || 0);
      if (gx && !untgt(r)) live.filter(x => x.target !== r).forEach(x => A.push({ type: 'cardReaction', mode: 'guard', uid: r, source: r, target: x.uid, id: r, n: gx,
        label: `Guard ${gx}: ${nm(r)} takes ${nm(x.uid)}'s hit on ${nm(x.target)} (${gx} less)` }));
      if (d.id === 'lizardman-priest') {
        [q, a.opp(q)].forEach(side => a.partyCreatures(s, side).filter(u => a.alive(s, u) && s.objs[u].damage > 0).forEach(t => A.push({ type: 'cardReaction', mode: 'lizardman-priest', uid: r, source: r, target: t, id: t,
          label: `Lizardman Priest: heal ${nm(t)} by 3` })));
      }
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
    if (act.mode === 'lizardman-priest') { a.heal(s, act.id, 3); return; }
    const x = act.mode === 'hide' ? s.attacks.find(y => y.uid === act.target && y.target === act.uid) : s.attacks.find(y => y.uid === act.target);
    if (!x) return;
    if (act.mode === 'hide') {
      x.reduce = (x.reduce || 0) + 2; x.hid = true;
      a.log(s, `${a.nameOf(s, act.uid)} uses Hide: ${a.nameOf(s, x.uid)}'s hit deals 2 less.`, q);
      return;
    }
    const was = x.target;
    x.target = act.id;
    const gn = act.mode === 'guard' ? (a.def(s, act.uid).id === 'ghost-boy' ? 2 : (a.def(s, act.uid).guard || 0)) : 0;
    const why = act.mode === 'gutsmack' ? 'Gutsmack' : act.mode === 'werebat' ? 'Werebat' : act.mode === 'guard' ? `Guard ${gn}` : `Guard, ${GUARD[act.mode]}`;
    a.log(s, `${why}: ${a.nameOf(s, x.uid)} now hits ${a.nameOf(s, act.id)} instead of ${a.nameOf(s, was)}.`, q);
    if (act.mode === 'tower-shield') {
      s.objs[act.uid].dmgPool = { turn: s.turn, n: 2, why: 'Tower Shield' };
    }
    if (act.mode === 'guard' && gn) s.objs[act.uid].dmgPool = { turn: s.turn, n: gn, why: `Guard ${gn}` };
  };

  // ---------- Hero abilities (Quick, Main and Free Actions on Hero cards) ----------
  // Each is a move on the move list: { type: 'ability', mode: card ID, uid, kind }. The engine
  // marks the action used (kind quick / main, or once = once a turn) and calls H.doAbility.
  const stashable = (s, a, p) => s.players[p].hand.filter(u => a.canStash(s, u));
  // Gear in your Stash that Equip (X) could put on this Hero (the Gear's class must match, as with Rix)
  function equipChoices(s, a, p, host, x) {
    const P = s.players[p], cls = a.heroClass(s, host);
    const sub = s.objs[host].subclass ? a.def(s, s.objs[host].subclass).id : null;
    return P.stash.filter(u => {
      const d = a.def(s, u);
      if (!d.isGear) return false;
      if (d.cls && d.cls !== 'Neutral' && d.cls !== cls && !(sub === 'runecaster' && d.cls === 'Wizard')) return false;
      return Math.max(0, a.cost(s, u, p) - x) <= P.loot;
    });
  }
  H.abilities = (s, a, p) => {
    const A = [];
    liveHeroes(s, a, p).forEach(u => {
      const id = a.def(s, u).id, o = s.objs[u], nm = a.nameOf(s, u);
      // Ashe Nightshade (from Mitch, Nov 30 2026: the Action is a Quick Action)
      if (id === 'ashe-nightshade' && a.canQuick(s, u) && stashable(s, a, p).length)
        A.push({ type: 'ability', mode: id, uid: u, source: u, kind: 'quick', label: `${nm}: stash a card from your hand, both players lose 2 loot (Quick Action)` });
      // Bonnie Big Back: Main Action, Equip (1) to this Hero
      if (id === 'bonnie-big-back' && a.canMain(s, u) && equipChoices(s, a, p, u, 1).length)
        A.push({ type: 'ability', mode: id, uid: u, source: u, kind: 'main', label: `${nm}: Equip (1) a Gear from your Stash to her (Main Action)` });
      // Thalwen Redwood (Neutral Cards, Nov 30 2026): Free Action, once per turn
      if (id === 'thalwen-redwood' && !o.used[id] && stashable(s, a, p).length)
        A.push({ type: 'ability', mode: id, uid: u, source: u, kind: 'once', label: `${nm}: add a card from your hand to your Stash (Free Action, once a turn)` });
    });
    return A;
  };
  H.doAbility = (s, a, act, p) => {
    const u = act.uid;
    if (act.mode === 'ashe-nightshade')
      a.ask(s, p, 'Ashe Nightshade: stash a card from your hand. Then both players lose 2 loot.', cardOpts(s, a, stashable(s, a, p)), 'asheStash', {});
    if (act.mode === 'bonnie-big-back')
      a.ask(s, p, 'Bonnie Big Back: Equip (1) a Gear from your Stash to her.', cardOpts(s, a, equipChoices(s, a, p, u, 1)), 'equipX', { host: u, x: 1 });
    if (act.mode === 'thalwen-redwood')
      a.ask(s, p, 'Thalwen Redwood: add a card from your hand to your Stash.', cardOpts(s, a, stashable(s, a, p)), 'stashFromHand', { why: 'Thalwen Redwood' });
  };
  H.choices.asheStash = (s, a, ctx, id, p) => {
    a.stashCard(s, id, 'Ashe Nightshade');
    a.loseLoot(s, p, 2, 'Ashe Nightshade');
    a.loseLoot(s, a.opp(p), 2, 'Ashe Nightshade');
  };

  // ---------- Neutral Heroes (Mitch's Neutral Cards doc, Nov 30 2026) ----------
  const NEUTRAL_HEROES = ['ghoul-knight', 'ghost-boy', 'ghost-girl', 'lizardman-priest', 'turtle-sage', 'krag-the-crabman',
    'thalwen-redwood', 'bombur-stoutaxe', 'pip-cogwhistle', 'bree-tealeaf', 'grace-bennett'];
  G.NEUTRAL_HEROES = NEUTRAL_HEROES;
  // A Companion comes into play from an effect (Rally). Pays its cost minus x.
  function putCompanion(s, a, p, uid, x, why) {
    const c = Math.max(0, a.cost(s, uid, p) - (x || 0));
    a.loseLoot(s, p, c, why);
    a.moveTo(s, uid, 'party'); s.objs[uid].entered = s.turn;
    a.log(s, `${a.pname(s, p)} plays ${a.nameOf(s, uid)} from Stash (${why}).`, p);
    if (H.companionPlayed) H.companionPlayed(s, a, p, uid);
    const h = H.cards[a.def(s, uid).id];
    if (h && h.onPlay) h.onPlay(s, a, p, uid);
  }
  const rallyChoices = (s, a, p, x) => s.players[p].stash.filter(u => { const d = a.def(s, u); return d.type === 'Companion' && d.playable && Math.max(0, a.cost(s, u, p) - x) <= s.players[p].loot; });
  function askRally(s, a, p, x, why) {
    const l = rallyChoices(s, a, p, x);
    if (!l.length) { a.log(s, `${why}: no Companion in your Stash you can pay for.`, p); return false; }
    const opts = l.map(u => ({ id: u, label: `${a.nameOf(s, u)} (${Math.max(0, a.cost(s, u, p) - x)} loot)` }));
    return a.ask(s, p, `${why}: Rally${x ? ' (' + x + ')' : ''} a Companion from your Stash?`, opts.concat([{ id: 'skip', label: 'No' }]), 'rallyX', { x, why, p });
  }
  H.choices.rallyX = (s, a, ctx, id) => { if (id !== 'skip') putCompanion(s, a, ctx.p, id, ctx.x, ctx.why); };
  // Ghoul Knight: On Play: Rally. On Death: Rally (2).
  H.cards['ghoul-knight'] = { onPlay(s, a, p) { askRally(s, a, p, 0, 'Ghoul Knight On Play'); } };
  // Ghost Girl: On Play: play Ghost Boy from your hand or deck if you have room.
  H.cards['ghost-girl'] = {
    onPlay(s, a, p) {
      const P = s.players[p];
      const fromHand = P.hand.find(u => a.def(s, u).id === 'ghost-boy'), fromDeck = P.deck.find(u => a.def(s, u).id === 'ghost-boy');
      const any = fromHand || fromDeck;
      if (!any) { a.log(s, 'Ghost Girl: no Ghost Boy in your hand or deck.', p); return; }
      if (!a.heroRoom(s, p, any)) { a.log(s, `Ghost Girl: no room for Ghost Boy (${a.heroRoomWhy(s, p, any)}).`, p); return; }
      const opts = [];
      if (fromDeck) opts.push({ id: fromDeck, label: 'Ghost Boy from your deck' });
      if (fromHand) opts.push({ id: fromHand, label: 'Ghost Boy from your hand' });
      a.ask(s, p, 'Ghost Girl: play Ghost Boy.', opts, 'ghostBoy', { p });
    },
  };
  H.choices.ghostBoy = (s, a, ctx, id) => {
    const p = ctx.p, fromDeck = s.players[p].deck.includes(id);
    a.moveTo(s, id, 'party'); s.objs[id].entered = s.turn;
    a.log(s, `${a.pname(s, p)} plays Ghost Boy from their ${fromDeck ? 'deck' : 'hand'} (Ghost Girl).`, p);
    if (fromDeck) a.shuffle(s, s.players[p].deck);
    a.draw(s, p, 1); // you draw a card when you play a Hero
  };
  // Lizardman Priest: On Play: gain a 4 Health 0/4 Soldier with Guard 1 and Beast.
  H.cards['lizardman-priest'] = {
    onPlay(s, a, p) {
      const u = a.newObj(s, { kind: 'token', owner: p, token: { id: 'token-lizard-soldier', name: 'Soldier', type: 'Companion',
        health: 4, attack: 0, armor: 4, effects: { Reaction: 'Guard 1.' }, tags: [], tribe: 'Beast', tribeBase: 'Beast', race: '', cls: '', guard: 1, playable: true } });
      a.creatureInit(s.objs[u]); s.objs[u].entered = s.turn;
      s.players[p].party.push(u);
      a.log(s, `${a.pname(s, p)} gains a Soldier (4 Health, Attack 0, Armor 4, Guard 1, Beast).`, p);
    },
  };
  // Bombur Stoutaxe: On Play: add a Gear card from your Exhausted pile to your Stash.
  H.cards['bombur-stoutaxe'] = {
    onPlay(s, a, p) {
      const l = s.players[p].exhausted.filter(u => (a.def(s, u) || {}).isGear);
      if (!a.ask(s, p, 'Bombur Stoutaxe: add a Gear card from your Exhausted pile to your Stash.', cardOpts(s, a, l), 'gearToStash', {}))
        a.log(s, 'Bombur Stoutaxe: no Gear in your Exhausted pile.', p);
    },
  };
  H.choices.gearToStash = (s, a, ctx, id) => a.stashCard(s, id, 'Bombur Stoutaxe');
  // Thalwen Redwood: When Attacking: play a non-attack Spell from your Stash for its cost.
  const attackSpell = d => /\bdeals?\b[^.]*\bdamage\b/i.test(Object.values(d.effects || {}).join(' ')); // deals damage = an attack Spell
  H.whenAttacking = (s, a, uid) => {
    const d = a.def(s, uid), p = s.objs[uid].owner;
    if (d.id !== 'thalwen-redwood') return;
    const P = s.players[p];
    const l = P.stash.filter(u => { const sd = a.def(s, u); return sd.type === 'Spell' && sd.playable && !attackSpell(sd) && a.canCast(s, uid, sd) && a.cost(s, u, p) <= P.loot; });
    if (!l.length) return;
    const opts = l.map(u => ({ id: u, label: `${a.nameOf(s, u)} (${a.cost(s, u, p)} loot)` }));
    a.ask(s, p, 'Thalwen Redwood is attacking: play a non-attack Spell from your Stash for its cost?', opts.concat([{ id: 'skip', label: 'No' }]), 'thalwenSpell', { caster: uid });
  };
  H.choices.thalwenSpell = (s, a, ctx, id) => { if (id !== 'skip') a.playCard(s, id, ctx.caster, false); };
  // On Death: queued so two On Death choices in one End Phase each get their own prompt
  H.onDeath = (s, a, uid) => {
    const o = s.objs[uid], d = a.def(s, uid), p = o.owner;
    const q = (s.deathQueue = s.deathQueue || []);
    if (d.id === 'ghoul-knight') q.push({ kind: 'rally', p, x: 2, why: 'Ghoul Knight On Death' });
    if (d.id === 'turtle-sage') q.push({ kind: 'turtle', p });
    // Bree Tealeaf: if she defeats an opponent's Hero, you may draw a card (drawn automatically)
    if (d.type === 'Hero' && o.lastHit && o.lastHit.turn === s.turn && o.killer === a.opp(p)) {
      const b = s.objs[o.lastHit.src];
      if (b && a.def(s, o.lastHit.src).id === 'bree-tealeaf' && b.owner === a.opp(p)) { a.log(s, 'Bree Tealeaf defeated a Hero: draw a card.', b.owner); a.draw(s, b.owner, 1); }
    }
  };
  H.deathJob = (s, a, job) => {
    if (job.kind === 'rally') return askRally(s, a, job.p, job.x, job.why);
    if (job.kind === 'turtle') {
      const hs = liveHeroes(s, a, job.p);
      if (!hs.length || s.players[job.p].loot < 1) { a.log(s, 'Turtle Sage On Death: no Hero to attach it to (or no loot), so it is gone.', job.p); return false; }
      const opts = hs.map(h => ({ id: h, label: `Attach to ${a.nameOf(s, h)} (1 loot)` })).concat([{ id: 'skip', label: 'No' }]);
      return a.ask(s, job.p, 'Turtle Sage On Death: it becomes an Armor Gear with +2 Armor. Attach it to a Hero for 1 loot?', opts, 'turtleShell', { p: job.p });
    }
    return false;
  };
  H.choices.turtleShell = (s, a, ctx, id) => {
    const p = ctx.p;
    if (id === 'skip') { a.log(s, 'Turtle Sage\'s Armor is not attached, so it is gone.', p); return; }
    a.loseLoot(s, p, 1, 'Turtle Sage Armor');
    const g = a.newObj(s, { kind: 'token', owner: p, token: { id: 'token-turtle-sage-armor', name: 'Turtle Sage (Armor)', type: 'Item', subtype: 'Gear', isGear: true,
      armor: 2, attack: null, health: null, tags: ['Armor'], effects: { Passive: '+2 Armor. Turtle Sage became this Gear when it died.' }, cls: 'Neutral', tribe: '', tribeBase: '', race: '', playable: false } });
    const h = s.objs[id];
    h.gear.filter(x => (a.def(s, x).tags || []).includes('Armor')).forEach(x => { h.gear = h.gear.filter(y => y !== x); a.stashCard(s, x, 'replaced'); });
    s.objs[g].attachedTo = id; h.gear.push(g);
    a.log(s, `Turtle Sage (Armor) is attached to ${a.nameOf(s, id)}: +2 Armor.`, p);
  };
  // Grace Bennett: your 1st Companion each turn gives you 1 loot and may attack the turn it is played.
  H.companionPlayed = (s, a, p, uid) => {
    if (!hasAlive(s, a, p, 'grace-bennett')) return;
    s.flags.grace = s.flags.grace || [false, false];
    if (s.flags.grace[p]) return;
    s.flags.grace[p] = true;
    a.gainLoot(s, p, 1, 'Grace Bennett');
    s.objs[uid].rushTurn = s.turn;
    a.log(s, `${a.nameOf(s, uid)} may attack this turn (Grace Bennett).`, p);
  };
  // Ghost Girl: you may play Wizard Spells. Turtle Sage: you may play Priest Spells.
  H.castUnlock = (s, a, p, need) => (need === 'Wizard' && hasAlive(s, a, p, 'ghost-girl')) || (need === 'Priest' && hasAlive(s, a, p, 'turtle-sage'));
  // Bombur Stoutaxe: a 2nd Gear from hand in your Pre-Combat Phase, for 2 extra loot.
  H.extraGearOk = (s, a, p) => hasAlive(s, a, p, 'bombur-stoutaxe');
  // Pip Cogwhistle: Items from your Stash during your Pre-Combat Phase.
  H.itemsFromStash = (s, a, p) => hasAlive(s, a, p, 'pip-cogwhistle');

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
    if (d.id === 'ghost-boy' && hasAlive(s, a, o.owner, 'ghost-girl')) { st.attack += 2; n('Ghost Girl in play (+2 Attack)', { attack: 2 }); } // While you control Ghost Girl
  };
  H.modifyCost = (s, a, uid, p, c) => {
    const d = a.def(s, uid);
    if (d.isGear && hasAlive(s, a, p, 'fili-fireforge')) c -= 1;
    // Bombur Stoutaxe: the 2nd Gear from your hand this Pre-Combat Phase costs 2 extra
    if (d.isGear && s.phase === 'precombat' && s.active === p && (s.flags.played.Item || 0) >= 1 && s.players[p].hand.includes(uid) && hasAlive(s, a, p, 'bombur-stoutaxe')) c += 2;
    return c;
  };
  H.noSlotLimit = (s, a, host, slot) => (slot === 'Weapon' && a.def(s, host).id === 'beastman') ||
    (slot && slot !== 'Weapon' && slot !== 'Armor' && a.def(s, host).id === 'pip-cogwhistle'); // Pip: any number of non-Weapon, non-Armor Items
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
    if (t.kind !== 'monster') t.lastHit = { src: h.src, turn: s.turn }; // Bree Tealeaf's draw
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
  // Bree Tealeaf: "When Attacking: cannot be targeted by Counterattacks."
  H.reactionBlocked = (s, a, attacker) => ['werebat', 'bree-tealeaf'].includes(a.def(s, attacker).id);
  H.onStash = (s, a, owner) => {
    if (s.active !== owner) return;
    a.partyCreatures(s, owner).filter(u => a.def(s, u).id === 'bonnie-big-back' && a.alive(s, u)).forEach(u => {
      s.objs[u].mods.push({ attack: 1, why: 'Bonnie Big Back Passive (stashed a card)', until: { at: 'end', turn: s.turn + 1 } });
      a.log(s, 'Bonnie Big Back gains 1 Attack until the end of the opponent\'s turn.', owner);
    });
  };
})(globalThis.Greed = globalThis.Greed || {});
