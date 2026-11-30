// Sound effects. Drop files into sfx/ named by event (sfx/hit.mp3, .ogg or .wav) and run
// python3 build.py. Missing sounds are silent. The Sound button in the top bar mutes them.
(function (G) {
  G.SFX_EVENTS = {
    'tap': 'any move button',
    'card-play': 'a card is played from hand or Stash',
    'draw': 'you draw a card (it flies into your hand)',
    'attack': 'an attack is declared',
    'hit': 'a Hero, Companion or monster takes damage',
    'block': 'Armor soaks up a hit (no Health lost)',
    'heal': 'something heals',
    'death': 'a Hero or Companion dies',
    'monster-death': 'a monster dies',
    'coin': 'you gain loot',
    'loot-loss': 'you lose loot',
    'room-flip': 'an Encounter flips',
    'flee': 'a player Flees',
    'trap': 'a Trap springs',
    'shuffle': 'a mulligan shuffles a hand back',
    'save': 'a last Hero is saved',
    'turn': 'a new turn starts',
    'win': 'the game ends',
    'chat': 'a chat message arrives in an online room',
  };
  const sfx = { map: {}, cache: {}, on: true, count: 0, last: {} };
  sfx.load = async function () {
    let m = null;
    const el = document.getElementById('sfx-map');
    if (el) { try { m = JSON.parse(el.textContent); } catch (e) { m = null; } }
    if (!m && location.protocol !== 'file:') { // running from source: build.py writes sfx/index.json
      try { const r = await fetch('sfx/index.json'); if (r.ok) m = await r.json(); } catch (e) { /* no sounds */ }
    }
    sfx.map = m || {}; sfx.count = Object.keys(sfx.map).length;
  };
  sfx.play = function (name) {
    if (!sfx.on || !sfx.map[name]) return;
    const now = Date.now();
    if (sfx.last[name] && now - sfx.last[name] < 90) return; // no machine-gun repeats
    sfx.last[name] = now;
    try {
      const base = sfx.cache[name] || (sfx.cache[name] = new Audio(sfx.map[name]));
      const a = base.paused ? base : base.cloneNode();
      a.volume = 0.8; a.currentTime = 0;
      const p = a.play(); if (p && p.catch) p.catch(() => {});
    } catch (e) { /* audio blocked */ }
  };
  G.sfx = sfx;
})(globalThis.Greed = globalThis.Greed || {});
