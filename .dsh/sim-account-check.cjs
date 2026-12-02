// Sim account check — js/sim-account.mjs, the Battle Simulator's "Use my heroes and stats".
// Pins what each fight counts from the save, the march it builds and the lineup it picks.
const assert = require('node:assert/strict');
const A = require('../js/sim-account.mjs');
const L = require('../js/lead-engine.mjs');
const E = require('../js/battle-engine.mjs');
const catalogue = require('../_data/heroes.json'), combat = require('../_data/combat.json'), megafauna = require('../_data/megafauna.json'), petData = require('../_data/pets.json');
const data = {
  curve: catalogue.curve,
  heroes: Object.fromEntries(catalogue.heroes.map(h => [h.key, { name: h.name, type: h.type, generation: h.generation, ceiling: h.ceiling }])),
  heroSkills: combat.heroSkills, widgets: combat.widgets, widgetSkill: combat.widgetSkill, megafauna,
  pets: combat.layers.pet.map(layer => { const pet = petData.pets.find(p => p.id === layer.pet); return { id: layer.pet, name: pet.name, stat: layer.stat, side: layer.side, generation: pet.generation, maxLevel: pet.maxLevel, values: pet.skill.ladder.at(-1).values.map(parseFloat) }; })
};
const row = pct => ({ attack: pct, lethality: pct, defense: pct, health: pct });
const store = (roster, extra = {}) => ({
  heroes: () => ({ roster }),
  combat: () => ({ overview: extra.overview || { inf: row(300), cav: row(300), arc: row(300) }, troops: extra.troops || [] }),
  snapshot: () => ({ heroGear: { pieces: {} } }),
  buildings: () => ({ levels: { 'town-center': extra.town || 'TG 4' } }),
  pets: () => ({ roster: {} })
});
const roster = { amadeus: { stars: 18, widget: 6 }, petra: { stars: 18, widget: 8 }, marlin: { stars: 24, widget: 10 }, jabel: { stars: 12 } };
const troops = [
  { type: 'inf', tier: 10, tg: 4, amount: 40000 }, { type: 'inf', tier: 9, tg: 0, amount: 500000 },
  { type: 'cav', tier: 10, tg: 4, amount: 300000 }, { type: 'arc', tier: 10, tg: 5, amount: 300000 }
];
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.06, `${what}: ${a} vs ${b}`);

// The Coliseum counts heroes, hero gear and widgets only, plus the Town Centre's Truegold row
// (TG4: +4 attack and defence, +9 lethality and health), and fights with the trial's T10 troops.
{
  const acc = A.account(store(roster), data, 'coliseum');
  const lineup = [L.copyOf('amadeus', roster.amadeus, data), L.copyOf('petra', roster.petra, data), L.copyOf('marlin', roster.marlin, data)];
  const s = A.stats(acc, lineup, data);
  near(s.atk[0], 4 + L.statLine(lineup[0], data), 'Coliseum infantry attack: no overview');
  near(s.let[2], 9 + L.widgetStat(lineup[2], data), 'Coliseum archer lethality: widget + Truegold row');
  const m = A.march(acc.ctx, troops, [100, 10, 90]);
  assert.deepEqual(m.inf, [{ n: 100, tier: 10, tg: 0 }], 'Coliseum troops are the trial\'s Level 10');
}
// The Radiant Spire adds the overview and fields your own troops, best tier first, over up to three rows.
{
  const acc = A.account(store(roster, { troops }), data, 'spire');
  const s = A.stats(acc, [L.copyOf('amadeus', roster.amadeus, data), null, null], data);
  near(s.atk[1], 300 + 4, 'Spire cavalry attack with no cavalry hero: overview + Truegold row');
  const m = A.march(acc.ctx, troops, [60000, 1000, 1000]);
  assert.deepEqual(m.inf, [{ n: 40000, tier: 10, tg: 4 }, { n: 20000, tier: 9, tg: 0 }], 'best tier first, then the next');
  assert.equal(acc.joiners.length, 0, 'no joiners in a trial');
}
// splitTotal keeps the total exact.
assert.deepEqual(A.splitTotal(150000, [50, 15, 35]), [75000, 22500, 52500]);
assert.equal(A.splitTotal(100001, [1, 1, 1]).reduce((a, b) => a + b), 100001);

// With an opponent, every lineup is fought and the best one is seated; Jabel (2★) never beats
// Marlin (4★, widget 10) in the archer seat.
{
  const foe = { n: [60000, 45000, 45000], tier: [10, 10, 10], tg: [0, 0, 0], atk: [234, 234, 234], let: [119, 119, 119], def: [234, 234, 234], hea: [119, 119, 119], skills: [] };
  const r = A.pick(store(roster), data, { kind: 'coliseum', role: 'solo', total: 150000, shares: [50, 10, 40], foe });
  assert.ok(r.byFight && r.tried > 1, 'lineups fought');
  assert.equal(r.lineup[2].key, 'marlin', 'Marlin leads the archers');
  assert.ok(r.win >= 0 && r.win <= 1);
  const again = A.pick(store(roster), data, { kind: 'coliseum', role: 'solo', total: 150000, shares: [50, 10, 40], foe });
  assert.deepEqual(again.lineup.map(c => c && c.key), r.lineup.map(c => c && c.key), 'the same sheet picks the same lineup');
  // The seated side is what the engine fights.
  const side = A.engineSide(r.rows, r.stats, []);
  assert.equal(side.n[0] + side.n[1] + side.n[2], 150000);
  assert.ok(E.run(side, foe, 5, 1).battles === 5);
}
// No opponent yet: the strongest hero of each type by stat line.
{
  const r = A.pick(store(roster), data, { kind: 'battle', role: 'solo', total: 0, shares: [1, 1, 1], foe: null });
  assert.equal(r.byFight, false);
  assert.deepEqual(r.lineup.map(c => c && c.key), ['amadeus', 'petra', 'marlin']);
}
// Nothing saved: no answer.
assert.equal(A.pick(store({}), data, { kind: 'battle', foe: null }), null);
// No overview saved: a typical one stands in, and the types are named.
assert.deepEqual(A.account(store(roster, { overview: {} }), data, 'spire').missing, ['inf', 'cav', 'arc']);

console.log('sim account check: ok');
