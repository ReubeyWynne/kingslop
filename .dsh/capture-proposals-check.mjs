import assert from 'node:assert/strict';
import { projectCapture } from '../js/capture-proposals.mjs';
import { readCapture } from '../packages/kingshot/capture.mjs';
import { makeCapture } from './capture-fixture.mjs';

const at = 1795000000000;
const { rows, gearSets } = projectCapture({ sections: {
  backpack: { at, rows: [
    { id: 500240, count: 9 }, { id: 200101, count: 2 }, { id: 200102, count: 3 },
    { id: 500230, count: 3 }, { id: 500231, count: 2 }, { id: 500011, count: 22 },
    { id: 500252, count: 4 }, { id: 570001, count: 10 }, { id: 570300, count: 0 },
    { id: 999999, count: 60 }
  ] },
  heroes: { at, rows: [{ id: 50011, level: 42, stars: 14, widget: 2, skills: [
    { id: 500116, level: 4 }, { id: 500117, level: 5 }, { id: 500114, level: 3 }
  ] }] },
  heroGear: { at, rows: [
    { id: 1011501, heroId: 50011, slot: 1, enhancement: 80, mastery: 5 },
    { id: 1021501, heroId: 50011, slot: 2, enhancement: 120, mastery: 11 },
    { id: 1031501, heroId: 50011, slot: 3, enhancement: 100, mastery: 10 },
    { id: 1041401, heroId: 50004, slot: 4 },
    { id: 1041501, enhancement: 90 },
    { id: 1021501, heroId: 50004, slot: 1, enhancement: 99 },
    { id: 1033501, heroId: 50004, slot: 3, enhancement: 99 }
  ] },
  governor: { at, rows: [
    { id: 1010, slot: 1, charms: [{ id: 204, slot: 1 }, { id: 104, slot: 2 }] },
    { id: 30571, slot: 3, charms: [{ id: 1211, slot: 2 }] },
    { id: 4000, slot: 4, charms: [{ id: 100, slot: 1 }] }
  ] },
  masters: { at, rows: [
    { id: 7001, level: 10, classLevel: 1, research: 12, skills: [
      { id: 70014, level: 0 }, { id: 7001, level: 6 }, { id: 70011, level: 4 }, { id: 70012, level: 7 }
    ] },
    { id: 7002, level: 20, classLevel: 3 },
    { id: 7003, level: 20, research: 1 },
    { id: 7004, level: 23, classLevel: 5 }
  ] },
  academy: { at, rows: [{ id: 3092, level: 2 }, { id: 1001, level: 4 }] },
  warAcademy: { at: null, rows: [{ id: 7001, level: 3 }] }
} });

assert.deepEqual(Object.fromEntries(rows.map(({ kind, id, value }) => [`${kind}:${id}`, value])), {
  'inventory:forgehammer': 9,
  'inventory:speedup-general': 17,
  'inventory:hero-gear-xp': 230,
  'inventory:hero-shards-amadeus': 22,
  'inventory:hero-widgets-amadeus': 4,
  'inventory:master-emblems-valora': 10,
  'inventory:masters-manuscript': 0,
  'heroes:amadeus': { level: 42, stars: 14, widget: 2, skills: { 0: 3, 2: 4 } },
  'masters:valora': { affinity: 10, ready: true, research: 12, skills: { 0: 4, 3: 0 } },
  'masters:pan': { affinity: 20, ready: false },
  'masters:roman': { research: 1 },
  'governorGear:cav-1': 10,
  'governorCharms:cav-1-1': 4,
  'governorGear:inf-1': 57,
  'governorCharms:inf-1-2': 21,
  'governorGear:inf-2': 0,
  'governorCharms:inf-2-1': 0,
  'research:a3092': 2,
  'research:w7001': 3
});
assert.equal(rows.find(row => row.id === 'a3092').at, at);
assert.equal(rows.find(row => row.id === 'w7001').at, null);
assert.equal(rows.find(row => row.id === 'forgehammer').labelKey, 'gear.hammers');
assert.match(rows.find(row => row.id === 'forgehammer').icon, /^\/img\//);
assert.equal(gearSets.length, 1);
assert.equal(gearSets[0].type, 'inf');
assert.deepEqual(gearSets[0].choices.map(choice => [choice.id, choice.label,
  choice.rows.map(({ id, value }) => [id, value])]), [
  [50004, 'Howard', [['inf-boots', { quality: 'epic' }]]],
  [50011, 'Amadeus', [
    ['inf-helm', { quality: 'mythic', level: 80, mastery: 5 }],
    ['inf-gloves', { quality: 'red', level: 120, mastery: 11 }],
    ['inf-chest', { level: 100, mastery: 10 }]
  ]]
]);

assert.deepEqual(projectCapture({ sections: {
  backpack: { rows: [{ id: 200101, count: 2 }, { id: 200102, count: 1 }, { id: 200102, count: 3 }] },
  heroes: { rows: [{ id: 50011 }, { id: 50011, level: 42 }] },
  heroGear: { rows: [
    { id: 1011501, heroId: 50011, enhancement: 30 }, { id: 1011501, heroId: 50011, enhancement: 60 }
  ] },
  academy: { rows: [{ id: 3092, level: 4 }, { id: 3092, level: 5 }] }
} }), { rows: [], gearSets: [] });
assert.deepEqual(projectCapture({}), { rows: [], gearSets: [] });
// Mystic Trial: each room's best cleared stage; an id from another room is not a stage of this one.
assert.deepEqual(projectCapture({ sections: { climbtower: { at, rows: [
  { id: 1, bestLevel: 10284 }, { id: 6, bestLevel: 60297 }, { id: 2, bestLevel: 0 }, { id: 3, bestLevel: 40112 }, { id: 9, bestLevel: 90001 }
] } } }).rows.map(({ kind, id, value, labelKey }) => [kind, id, value, labelKey]), [
  ['mystic', 'coliseum', 10284, 'sim.mystic.r.coliseum'], ['mystic', 'spire', 60297, 'sim.mystic.r.spire'], ['mystic', 'forest', 0, 'sim.mystic.r.forest']
]);
assert.deepEqual(projectCapture({ sections: {
  currencies: { at, rows: [{ id: 101, count: 230575 }, { id: 107, count: 9 }] },
  backpack: { at, rows: [{ id: 600027, count: 3 }] }
} }).rows.map(({ id, value }) => [id, value]), [['lucky-chip', 3], ['gems', 230575]], 'gems and Lucky Chips import');
assert.deepEqual(projectCapture({ sections: { pets: { at, rows: [
  { id: 55006, level: 80, breaks: 7, tamed: 1, refine: [{ id: 10111, value: 956 }, { id: 10108, value: 873 }, { id: 99999, value: 5 }] },
  { id: 55007, level: 50, breaks: 5, tamed: 1, refine: [] },
  { id: 55001, level: 10, breaks: 0, tamed: 0 }
] } } }).rows.map(({ kind, id, value, label }) => [kind, id, value, label]), [
  ['pets', 'lion', { level: 80, advanced: false }, 'Lion'],
  ['petRefine', 'lion', { 'arc-lethality': 9.56, 'cav-health': 8.73 }, 'Lion'],
  ['pets', 'grizzly-bear', { level: 50, advanced: true }, 'Grizzly Bear']
], 'tamed pets import their level, advance and refinement in hundredths of a %');
const troopRows = (sections) => projectCapture({ sections }).rows.map(({ id, value }) => [id, value]);
const army = { troops: { at, rows: [{ id: 31000, count: 300 }, { id: 11000, count: 50 }, { id: 31001, count: 9 }] },
  hospital: { at, rows: [{ id: 31000, count: 7 }] },
  camps: { at, rows: [{ id: 321, level: 34 }, { id: 323, level: 52 }] } };
assert.deepEqual(troopRows(army), [['troop-arc-t10-tg4', 307], ['troop-inf-t10-tg0', 50]],
  'troops add the infirmary and take the Truegold level from their camp');
assert.deepEqual(troopRows({ troops: army.troops }), [], 'without the camps the Truegold level is unknown');
assert.deepEqual(projectCapture({ sections: { heroes: { rows: [{ id: 50011, level: 1, stars: 22, training: 80 }] } } })
  .rows.map(row => row.value), [{ level: 80, stars: 22 }], 'a trained hero fights at the training level');
const [captured] = (await readCapture(makeCapture({
  accounts: [{ sections: ['island'], islandCase: 'buffs' }]
}))).accounts;
const island = captured.sections.island;
const perks = (section) => projectCapture({ sections: { island: section } }).rows;
const values = Object.fromEntries(perks(island).filter(row => row.value).map(row => [row.id, row.value]));
assert.deepEqual(values, {
  '10101': 1.5, // Only the higher placed Windmill counts, not either in the warehouse.
  '10115': 2, '10116': 2, // Owned Golden Sunset counts even when not equipped.
  '10408': 60, // The Fountain grants both level 1 and level 3 Healing Speed.
});
assert.equal(perks(island).find(row => row.id === '10101').at, island.at);
assert.equal(perks(island).find(row => row.id === '10113').value, 0);
assert.equal(perks(island).some(row => row.id === '10506'), false, 'flat deployment capacity is not a percentage');
assert.equal(perks({ ...island, ownedSkins: [...island.ownedSkins, { id: 8512, level: 3 }] })
  .find(row => row.id === '10115').value, 5, 'two owned scenery bonuses add together');
assert.deepEqual(perks({ ...island, buildings: [...island.buildings, { id: 7008 }] }), [],
  'an unreadable decoration level cannot yield a total');
assert.deepEqual(perks({ ...island, ownedSkins: [{ id: 9000, level: 1 }] }), [],
  'an unrecognised skin cannot confirm a partial total');
assert.equal(perks({ ...island, buildings: [...island.buildings, { id: 7062 }] }).find(row => row.id === '10101').value, 1.5,
  'a known path needs no level to rule out a buff');

console.log('Capture proposals check passed');
