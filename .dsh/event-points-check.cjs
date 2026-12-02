// The one event points table every calculator uses (js/event-points.js): items, speedups,
// governor score and pet score each on their best days, ties listed together.
// Run: node .dsh/event-points-check.cjs
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const P = require(path.join(root, 'js/event-points.js'));
const { daySpeedupRate } = require('../packages/kingshot/event-rates.mjs');
const pets = JSON.parse(fs.readFileSync(path.join(root, '_data/pets.json'), 'utf8'));
const pages = JSON.parse(fs.readFileSync(path.join(root, '_data/pages.json'), 'utf8'));

// Items: shards and widgets score on different days, so each is its own row.
const shards = P.forItems({ 'mythic-hero-shard': 10 }), widgets = P.forItems({ 'hero-widget': 1 });
assert.deepEqual([shards.prep.points, shards.prep.days], [30400, [2, 3]]);
assert.deepEqual([widgets.prep.points, widgets.prep.days], [8000, [4, 5]]);
assert.equal(P.forItems({ 'masters-manuscript': 5 }).sg, null, 'an event that never scores an item has no cell');
// Speedups score per whole minute at the best row that takes their kind.
assert.deepEqual(P.forItems({}, { construction: 0 }).prep, { day: 1, days: [1], points: 0 });
assert.deepEqual(P.forItems({}, { construction: 10.9, healing: 5 }).prep, { day: 2, days: [2], points: 450 });
const overlapping = [18, 30, null].map(rate => ({ scoring: { type: 'speedup', kinds: ['construction'], rate } }));
assert.equal(daySpeedupRate(overlapping, 'construction'), 30);
assert.equal(daySpeedupRate(overlapping, 'healing'), null);
assert.deepEqual(P.forGovernor('gear', null).prep, { day: 5, days: [5], points: null, unpublished: false });

// Pets: Pet Advancement score through the event rules matches pets.json's published points.
for (const profile of Object.values(pets.profiles)) for (const row of profile.levels) {
  if (!row.advance) continue;
  const cells = P.forPets(row.score), want = pets.points[String(row.level)];
  assert.deepEqual([cells.prep.points, cells.sg.points, cells.brawl.points], [want.kvk, want.sg, want.brawl], 'pet Advance at ' + row.level);
}

// Every calculator that shows event points loads the shared table and its styles.
for (const key of ['gear', 'governor', 'buildings', 'heroes', 'masters', 'pets']) {
  assert.ok(pages[key].scripts.some(s => s.endsWith('js/event-points.js')), key + ' loads js/event-points.js');
  assert.ok(pages[key].css.some(s => s.endsWith('css/event-points.css')), key + ' loads css/event-points.css');
}
console.log('Event points: items, speedups, ties, pet score and page wiring pass.');
