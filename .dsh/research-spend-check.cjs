// Research spend (js/research-spend.mjs): the stat values checked against the battle simulator,
// the purse with packs and chests, the plan's limits and order, the KvK comparison, and the
// capture catalogue's resources, packs and chests.
const assert = require('node:assert/strict');
const S = require('../js/research-spend.mjs'), R = require('../js/research-plan.mjs'), E = require('../js/battle-engine.mjs');
const Gear = require('../js/hero-gear-engine.mjs'), catalogue = require('../_data/capture-catalogue.json');
const { projectCapture } = require('../js/capture-proposals.mjs');
const close = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

// What a research gives in battle terms.
assert.deepEqual(S.combat(R.find('a3092')), { troops: ['arc'], kind: 'attack' });
assert.equal(R.find('a3092').stat, 'Archer Attack');
assert.deepEqual(S.combat(R.TECHS.find(t => t.stat === "Squads' Lethality")).troops, ['inf', 'cav', 'arc']);
assert.equal(S.combat(R.TECHS.find(t => t.stat === 'Bread Output')), null);
assert.equal(S.combat(R.TECHS.find(t => t.stat === 'Troops Deployment Capacity')), null);

/* The simulator agrees: attack and lethality multiply (A = base(1+atk)(1+let)), so +2% on the lower
   of the pair is worth more, in the ratio (100 + other) / (100 + this). Bear damage with archers at
   300% attack and 150% lethality rises 250/400 as much from +2% attack as from +2% lethality. */
const side = (atk, lethality, def, hp) => ({ n: [30000, 30000, 90000], tier: [10, 10, 10], tg: [2, 2, 2], atk: [200, 200, atk], let: [150, 150, lethality], def: [200, 200, def], hea: [150, 150, hp], skills: [] });
const base = E.bearExpect(side(300, 150, 200, 150)).mean;
const viaAtk = E.bearExpect(side(302, 150, 200, 150)).mean / base - 1, viaLet = E.bearExpect(side(300, 152, 200, 150)).mean / base - 1;
close(viaAtk / viaLet, 250 / 400, 1e-3, 'bear: attack against lethality');
// The same for staying power: defense and health multiply in D.
const prep = (def, hp) => E.prepare(side(300, 150, def, hp)).D[2];
close((prep(202, 150) / prep(200, 150) - 1) / (prep(200, 152) / prep(200, 150) - 1), 250 / 300, 1e-9, 'defense against health');
// The planner's gain uses exactly that rule.
const running = S.totals({ arc: { attack: 300, lethality: 150, defense: 200, health: 150 }, squads: { attack: 0, lethality: 0, defense: 0, health: 0 } });
const atkTech = R.TECHS.find(t => t.stat === 'Archer Attack' && t.max >= 2), letTech = R.TECHS.find(t => t.stat === 'Archer Lethality' && t.max >= 2);
const w = { inf: [1, 1], cav: [1, 1], arc: [1, 1] };
const ga = S.gain(atkTech, 0, 1, w, JSON.parse(JSON.stringify(running))) / (R.valueAt(atkTech, 1) / 100);
const gl = S.gain(letTech, 0, 1, w, JSON.parse(JSON.stringify(running))) / (R.valueAt(letTech, 1) / 100);
close(ga / gl, 250 / 400, 1e-9, 'planner: attack against lethality');
// Squads' stats add to all three troops; weights follow the shared priority profiles.
assert.deepEqual(S.totals({ inf: { attack: 10, lethality: 0, defense: 0, health: 0 }, squads: { attack: 5 } }).inf.attack, 15);
assert.equal(S.totals({}).arc.attack, null);

// The purse: each resource as In Stock (packs already in it), supply chests a quarter each, custom chests opened for what is short.
let p = S.purse({ bread: 100, 'pack-bread': 900, wood: 0, stone: 0, iron: 0, gold: 5, 'chest-supply-1k': 4, 'chest-custom-1': 3, 'truegold-dust': 2, 'tempered-truegold': 0 });
assert.equal(p.pool.bread, 1100, 'pack-bread is part of bread, not added to it'); assert.equal(p.pool.iron, 1000); assert.equal(p.pool.gold, 5);
const cost = R.RESOURCES.map(() => 0); cost[R.RESOURCES.indexOf('iron')] = 1800;
assert.equal(S.pay(p, cost), true); assert.equal(p.opened[1], 2); assert.equal(p.pool.iron, 200);
cost[R.RESOURCES.indexOf('iron')] = 10000;
assert.equal(S.pay(p, cost), false, 'not enough, even with every chest');
// A balance not recorded does not limit, and is listed.
p = S.purse({});
assert.equal(p.pool.bread, Infinity); assert(p.unknown.includes('gold') && p.unknown.includes('truegold-dust'));

// The plan: within the minutes, prerequisites first, never past a building level, best value first.
const none = S.plan({ levels: {}, minutes: 0, have: {} });
assert.equal(none.steps.length, 0);
const top = Object.fromEntries(R.TECHS.map(t => [t.key, t.max]));
assert.equal(S.plan({ levels: top, minutes: 1e9, have: {} }).steps.length, 0, 'nothing left to research');
const levels = {};
const run = S.plan({ levels, buildings: { academy: '30', 'war-academy': '30' }, speed: 50, minutes: 60 * 24 * 60, have: {}, weights: Gear.PROFILES.bear });
assert(run.steps.length > 0);
assert(run.seconds <= run.budget * 60, 'within the minutes');
const walk = {};
for (const s of run.steps) {
  const tech = R.find(s.key);
  for (let l = s.from; l < s.to; l++) {
    assert.equal(walk[s.key] || 0, l, s.key + ' in order');
    for (const [need, lv] of tech.levels[l].after) assert((walk[need] || 0) >= lv, `${tech.name} ${l + 1} after ${R.find(need).name} ${lv}`);
    assert(R.rank(tech.levels[l].building) <= R.rank('30'), tech.name + ' within the building level');
    walk[s.key] = l + 1;
  }
}
// Bear first weighs archers three times: the first combat step is an archer stat (or what it needs).
const firstGain = run.steps.find(s => s.gain > 0);
assert(/Archer|Squads'/.test(R.find(firstGain.key).stat), R.find(firstGain.key).stat);
// With no Bonus Overview it says so; with one, a higher attack total moves value to lethality.
assert.equal(run.overviewKnown, false);
const overview = { arc: { attack: 900, lethality: 0, defense: 0, health: 0 }, inf: { attack: 900, lethality: 0, defense: 0, health: 0 }, cav: { attack: 900, lethality: 0, defense: 0, health: 0 }, squads: { attack: 0, lethality: 0, defense: 0, health: 0 } };
const tilted = S.plan({ levels, buildings: { academy: '30', 'war-academy': '30' }, speed: 50, minutes: 60 * 24 * 60, have: {}, weights: { inf: [1, 0], cav: [1, 0], arc: [1, 0] }, overview });
const plain = S.plan({ levels, buildings: { academy: '30', 'war-academy': '30' }, speed: 50, minutes: 60 * 24 * 60, have: {}, weights: { inf: [1, 0], cav: [1, 0], arc: [1, 0] } });
const first = (r, kind) => r.steps.findIndex(s => S.combat(R.find(s.key)) && S.combat(R.find(s.key)).kind === kind);
assert(first(tilted, 'lethality') < first(plain, 'lethality'), 'lethality sooner when attack is already high');
assert.equal(tilted.overviewKnown, true);
// Resources limit the plan: with no bread there is nothing to buy.
const broke = S.plan({ levels, buildings: { academy: '30', 'war-academy': '30' }, speed: 50, minutes: 60 * 24 * 60, have: { bread: 0, wood: 0, stone: 0, iron: 0, gold: 0, 'truegold-dust': 0, 'tempered-truegold': 0 } });
assert.equal(broke.steps.length, 0);
// A low Academy stops the plan at its level.
const low = S.plan({ levels, buildings: { academy: '5', 'war-academy': '0' }, speed: 0, minutes: 60 * 24 * 365, have: {} });
for (const s of low.steps) { const tech = R.find(s.key); for (let l = s.from; l < s.to; l++) assert(R.rank(tech.levels[l].building) <= 5, tech.name); }

// KvK: research minutes and Truegold Dust at the prep rates; troops at the camp's tier and speed with the KvK buff.
const k = S.kvk({ minutes: 1000, cost: R.RESOURCES.map((r) => r === 'truegold-dust' ? 3 : 0) }, 500, { training: { facts: { speed: 100, inf: 10, cav: 9, arc: 8 } }, preferences: {} });
assert.equal(k.minuteRate, 30); assert.equal(k.dustRate, 1000); assert.equal(k.research, 33000);
assert.equal(k.troopTier, 10);
const T = require('../js/troop-spend.mjs');
close(k.troopRate, 60 * 60 / T.seconds(10, k.trainingSpeed), 1e-9, 'T10 points a minute');
close(k.forgone, 500 * (k.troopRate - 30), 1e-6, 'points given up');
assert.equal(S.kvk({ minutes: 10, cost: R.RESOURCES.map(() => 0) }, 10, {}).troopRate, null);

// The capture catalogue: packs by resource, chests by kind, the city's resources with their secured parts.
assert.deepEqual(catalogue.items['100013'], ['pack-bread', 10000]);
assert.deepEqual(catalogue.items['100145'], ['pack-iron', 1000000]);
assert.deepEqual([catalogue.items['100092'], catalogue.items['100095']], [['chest-supply-10k'], ['chest-supply-10k']]);
assert.deepEqual([catalogue.items['100103'], catalogue.items['100106']], [['chest-custom-3'], ['chest-custom-3']]);
assert.deepEqual(catalogue.wallet['192'], ['bread']); assert.deepEqual(catalogue.wallet['106'], ['gold']);
const proposed = projectCapture({ sections: {
  resources: { at: 1, rows: [{ id: 102, count: 100 }, { id: 192, count: 50 }, { id: 106, count: 7 }] },
  backpack: { at: 1, rows: [{ id: 100012, count: 3 }, { id: 100112, count: 2 }, { id: 100101, count: 4 }, { id: 100104, count: 1 }] }
} }).rows;
const value = id => proposed.find(r => r.id === id).value;
assert.equal(value('bread'), 5150, 'In Stock: the city with its secured part, and the packs');
assert.equal(projectCapture({ sections: { resources: { at: 1, rows: [{ id: 102, count: 100 }, { id: 106, count: 7 }] } } }).rows.map(r => r.id).join(), 'gold', 'no In Stock without the backpack'); assert.equal(value('gold'), 7); assert.equal(value('pack-bread'), 5000); assert.equal(value('chest-custom-1'), 5);

console.log('Research spend: simulator-checked stat values, the purse and chests, the plan\'s limits and order, KvK points against troops and the capture catalogue pass.');
