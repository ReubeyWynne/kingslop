// Mystic plan check — js/mystic-relay.mjs and js/mystic-plan.mjs, the Battle Simulator's
// stage planner. Pins the relay rules, the stage table's shape and the squad search.
const assert = require('node:assert/strict');
const R = require('../js/mystic-relay.mjs');
const P = require('../js/mystic-plan.mjs');
const E = require('../js/battle-engine.mjs');
const catalogue = require('../_data/heroes.json'), combat = require('../_data/combat.json'), megafauna = require('../_data/megafauna.json');
const data = {
  curve: catalogue.curve,
  heroes: Object.fromEntries(catalogue.heroes.map(h => [h.key, { name: h.name, type: h.type, generation: h.generation, ceiling: h.ceiling }])),
  heroSkills: combat.heroSkills, widgets: combat.widgets, widgetSkill: combat.widgetSkill, megafauna, pets: []
};
const side = (n, pct) => ({ n, tier: [10, 10, 10], tg: [0, 0, 0], atk: [pct, pct, pct], let: [pct, pct, pct], def: [pct, pct, pct], hea: [pct, pct, pct], skills: [] });

// Labels: ten stages to a chapter; the room is the id's first digit.
assert.equal(P.label(10285), '29-5'); assert.equal(P.label(60265), '27-5'); assert.equal(P.label(10270), '27-10');
assert.equal(P.idOf('coliseum', '29-5'), 10285); assert.equal(P.idOf('spire', ' 27 - 5 '), 60265);
assert.equal(P.idOf('coliseum', '29-11'), null); assert.equal(P.idOf('forest', '1-1'), null); assert.equal(P.idOf('spire', 'x'), null);
assert.equal(P.roomOf(10285), 'coliseum'); assert.equal(P.roomOf(60001), 'spire'); assert.equal(P.roomOf(20108), null);

// The table's shape (.dsh/build-mystic-stages.py): per type attack, defence, lethality, health,
// then the all-troops row, which adds to every type.
const table = {
  stages: { 60265: ['27-5', [['m', ['h1']], ['m', []], ['missing', []]]] },
  monsters: { m: { troops: [[10, 0, 72820], [9, 2, 54620], [10, 0, 54620]], stats: [494, 494, 329, 329, 1, 2, 3, 4, 5, 6, 7, 8, 10, 0, 0, 0] } },
  heroes: { h1: { key: 'zoe', stars: 30, skills: [5, 4, 3], widget: 8 } }
};
const stage = P.stageOf(table, 60265);
assert.equal(stage.label, '27-5'); assert.equal(stage.room, 'spire');
assert.equal(stage.squads.length, 2, 'a squad whose monster is missing is left out');
assert.deepEqual(stage.squads[0].n, [72820, 54620, 54620]); assert.deepEqual(stage.squads[0].tier, [10, 9, 10]); assert.deepEqual(stage.squads[0].tg, [0, 2, 0]);
assert.deepEqual(stage.squads[0].atk, [504, 11, 15]); assert.deepEqual(stage.squads[0].def, [494, 2, 6]);
assert.deepEqual(stage.squads[0].let, [329, 3, 7]); assert.deepEqual(stage.squads[0].hea, [329, 4, 8]);
assert.deepEqual(stage.squads[0].heroes, [{ key: 'zoe', levels: [5, 4, 3], widget: 8 }]);
assert.equal(P.stageOf(table, 60266), null);
// A skill the table leaves out is not learned: level 0.
assert.deepEqual(P.stageOf({ ...table, heroes: { h1: { key: 'saul', skills: [2] } } }, 60265).squads[0].heroes[0].levels, [2, 0, 0]);

// The mined table matches the reports it was checked against (research notes, 2026-10-31):
// Coliseum 27-1 +234% attack and defence, +119% lethality and health, 182,060 troops at 40/30/30;
// Spire 28-6 +529% attack, 183,430 troops.
{
  const mined = require('../js/mystic-stages.json');
  const c = P.stageOf(mined, 10261), s = P.stageOf(mined, 60276);
  assert.equal(c.label, '27-1'); assert.equal(c.squads.length, 3);
  assert.deepEqual(c.squads[0].n, [72820, 54620, 54620]); assert.deepEqual(c.squads[0].atk, [234, 234, 234]); assert.deepEqual(c.squads[0].hea, [119, 119, 119]);
  assert.equal(s.label, '28-6'); assert.equal(s.squads[0].n.reduce((a, b) => a + b), 183430); assert.deepEqual(s.squads[0].atk, [529, 529, 529]);
  assert.equal(Object.keys(mined.stages).length, 3000, 'every Coliseum and Spire stage');
}

// The relay: survivors carry over, and the stage is cleared only when every enemy squad is out.
{
  const rand = E.rng(5);
  const strong = E.prepare(side([100000, 0, 0], 400)), weak = E.prepare(side([20000, 0, 0], 50));
  const r = R.relay([strong], [weak, weak, weak], rand);
  assert.equal(r.win, true); assert.equal(r.fights, 3);
  assert.ok(r.left > 0 && r.left < 100000, 'one squad carries its losses through three fights');
  const lost = R.relay([weak], [strong], rand);
  assert.equal(lost.win, false); assert.equal(lost.left, 0);
  // Three weak squads wear one strong squad down that one alone could not.
  const mid = side([60000, 0, 0], 200), foe = side([100000, 0, 0], 200);
  assert.ok(R.odds([mid, mid, mid], [foe], 200, 3).win > R.odds([mid], [foe], 200, 3).win);
  assert.deepEqual(R.odds([], [foe], 10, 1), { win: 0, left: 0, runs: 0 });
}

// The plan: three squads that share no hero, each with its own mix, and the clear chance.
{
  const roster = { amadeus: { stars: 24, widget: 10 }, petra: { stars: 24, widget: 10 }, marlin: { stars: 24, widget: 10 }, jabel: { stars: 12 }, zoe: { stars: 12 }, quinn: { stars: 12 }, chenko: { stars: 6 }, howard: { stars: 6 }, saul: { stars: 6 } };
  const store = { heroes: () => ({ roster }), combat: () => ({ overview: {}, troops: [] }), snapshot: () => ({ heroGear: { pieces: {} } }), buildings: () => ({ levels: { 'town-center': 'TG 4' } }), pets: () => ({ roster: {} }) };
  const enemy = side([40000, 30000, 30000], 60);
  const r = P.plan(store, data, { stage: { id: 10285, label: '29-5', room: 'coliseum', squads: [enemy, enemy, enemy] }, size: 190410 });
  assert.equal(r.squads.length, 3);
  const keys = r.squads.flatMap(s => s.lineup.filter(Boolean).map(c => c.key));
  assert.equal(new Set(keys).size, keys.length, 'no hero in two squads');
  assert.deepEqual(r.squads[0].lineup.map(c => c.key), ['amadeus', 'petra', 'marlin'], 'the strongest lineup leads');
  r.squads.forEach(s => { assert.equal(s.counts.reduce((a, b) => a + b), 190410); assert.ok(Math.abs(s.mix.reduce((a, b) => a + b) - 1) < 1e-9); });
  assert.ok(r.win > 0.9, 'a weak stage is cleared: ' + r.win);
  assert.equal(r.squads[0].side.tier[0], 10, 'the Coliseum fields Level 10 troops');
  assert.equal(P.plan({ ...store, heroes: () => ({ roster: {} }) }, data, { stage: { id: 10285, room: 'coliseum', squads: [enemy] } }), null);
}

console.log('mystic plan check: ok');
