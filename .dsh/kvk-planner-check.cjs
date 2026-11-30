// KvK planner: the refinement and priority sections of the save, the planner's arithmetic
// against the Town Centre, and the page's wiring and dictionaries.
// Run: node .dsh/kvk-planner-check.cjs
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const Ledger = require('../js/player-ledger.mjs'), K = require('../js/kvk-plan.mjs'), T = require('../js/town-centre-engine.mjs');
const pages = require('../_data/pages.json');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
function storage() { const v = new Map(); return { getItem: k => v.has(k) ? v.get(k) : null, setItem: (k, x) => v.set(k, x), removeItem: k => v.delete(k) }; }

// The save: refinement slots merge, null forgets, and forgetting the pet forgets its slots.
const store = Ledger.create(storage());
store.setPet('gray-wolf', { level: 30 });
store.setPetRefine('gray-wolf', { 'arc-lethality': 4.69, 'inf-health': 1.01 });
store.setPetRefine('gray-wolf', { 'inf-health': null });
assert.deepEqual(store.pets().refine, { 'gray-wolf': { 'arc-lethality': 4.69 } });
store.setPet('gray-wolf', { level: 31 });
assert.deepEqual(store.pets().refine, { 'gray-wolf': { 'arc-lethality': 4.69 } }, 'levelling keeps the slots');
assert.throws(() => store.setPetRefine('gray-wolf', { 'arc-lethality': 1.234 }), 'two decimals at most');
assert.throws(() => store.setPetRefine('gray-wolf', { 'arc-attack': 1 }), 'only the six slots');
assert.throws(() => store.setPetRefine('gray-wolf', { 'arc-health': 101 }));
// A slot with its cap read: [percentage, cap], never above the cap; the cap names the band.
store.setPetRefine('gray-wolf', { 'cav-health': [1.06, 2.01] });
assert.deepEqual(store.pets().refine['gray-wolf']['cav-health'], [1.06, 2.01]);
assert.throws(() => store.setPetRefine('gray-wolf', { 'cav-health': [2.5, 2.01] }), 'not above the cap');
assert.throws(() => store.setPetRefine('gray-wolf', { 'cav-health': [1, 2, 3] }));
store.setPetRefine('gray-wolf', { 'cav-health': null });
// The caps from the client tables match the Refine screens read on 30 Nov 2026.
[['gray-wolf', 2.01, 1], ['lynx', 4.02, 1], ['bison', 4.02, 1], ['cheetah', 6.03, 1], ['moose', 6.03, 1], ['moose', 10.06, 2], ['grizzly-bear', 8.72, 1], ['lion', 14.53, 2]]
  .forEach(([pet, cap, band]) => assert.equal(K.bandOf(pet, cap), band, pet + ' ' + cap));
assert.equal(K.bandOf('lion', 6.03), null, 'a cap that is not the pet\'s has no band');
assert.deepEqual([K.topBand(9), K.topBand(10), K.topBand(29), K.topBand(50)], [null, 0, 1, 5], 'Mythic and Legendary both open at 50');
const pets = require('../_data/pets.json').pets.map(p => p.id), grouped = require('../_data/pet_refinement.json').groups.flatMap(g => g.pets);
assert.deepEqual(grouped.slice().sort(), pets.slice().sort(), 'every pet has one refinement group');
// Priorities: Keep up is the default and is never stored.
store.setKvkTier('hero', 'amadeus', 1); store.setKvkTier('pet', 'gray-wolf', 0); store.setKvkTier('pet', 'gray-wolf', 2);
assert.deepEqual(store.kvk(), { tiers: { 'hero:amadeus': 1 } });
assert.throws(() => store.setKvkTier('building', 'embassy', 1));
assert.throws(() => store.setKvkTier('hero', 'amadeus', 4));
// Both survive a backup round trip; older saves without them stay valid.
const copy = Ledger.create(storage()); copy.importJSON(store.exportJSON());
assert.deepEqual(copy.pets().refine, store.pets().refine); assert.deepEqual(copy.kvk(), store.kvk());
store.setPet('gray-wolf', null);
assert.equal(store.snapshot().pets.refine, undefined, 'forgetting the pet forgets its slots');
store.setKvkTier('hero', 'amadeus', null);
assert.equal(store.snapshot().preferences.kvk, undefined);

// The planner on one save.
const s = Ledger.create(storage());
s.setHero('amadeus', { level: 80, stars: 20, widget: 5, skills: [5, 4, 5] }); s.setHero('fahd', { level: 60, stars: 12 });
s.setBalance(Ledger.heroShardId('amadeus'), 300);
s.setBalance('speedup-research', 30000); s.setBalance('speedup-training', 40000); s.setBalance('speedup-general', 20000);
s.setBalance('advanced-taming-mark', 12); s.setBalance('common-taming-mark', 80);
s.setPet('gray-wolf', { level: 30 }); s.setPet('lynx', { level: 25 }); s.setPet('bison', { level: 8 });
s.setPetRefine('gray-wolf', { 'inf-health': 2.01, 'arc-lethality': 4.69 });
s.setTraining('speed', 120); s.setTraining('inf', 10); s.setTraining('cav', 10); s.setTraining('arc', 10); s.setTraining('capacity', 900);
['bread', 'wood', 'stone', 'iron'].forEach(r => s.setBalance(r, 1e9));
s.setCombat({ overview: { inf: { attack: 300, lethality: 250, defense: 300, health: 260 }, cav: { attack: 280, lethality: 240, defense: 280, health: 250 }, arc: { attack: 320, lethality: 220, defense: 300, health: 240 }, squads: { attack: 50, lethality: 20, defense: 50, health: 20 } } }, 'manual');
s.setKvkTier('hero', 'fahd', 1); s.setKvkTier('hero', 'amadeus', 3);
const snap = s.snapshot();

// Refinement: totals add the slots read; the marks score at the event's best rate.
const r = K.refinement(snap, 'prep');
assert.deepEqual(r.pets.map(p => [p.id, p.open, p.read]), [['gray-wolf', true, 2], ['lynx', true, 0], ['bison', false, 0]]);
assert.deepEqual(r.totals.inf, { lethality: 0, health: 2.01 }); assert.deepEqual(r.totals.arc, { lethality: 4.69, health: 0 });
assert.deepEqual(r.marks.map(m => [m.id, m.rate, m.days]), [['advanced-taming-mark', 15000, [3, 5]], ['common-taming-mark', 1150, [3, 5]]]);
assert.equal(r.points, 12 * 15000 + 80 * 1150);
assert.deepEqual(K.refinement(snap, 'sg').marks[0].days, [3, 7]);

// What you keep: the routes add up to the Town Centre's best total, each line counted once.
for (const event of ['prep', 'sg']) {
  const best = T.forLedger(s).best(event), routes = K.keep(snap, best, event);
  assert.equal(routes.reduce((sum, route) => sum + route.points, 0), best.total, event + ': routes add up to the best total');
  assert.equal(routes.reduce((n, route) => n + route.lines.length, 0), best.lines.length, event + ': every line in one route');
}
const prep = K.keep(snap, T.forLedger(s).best('prep'), 'prep');
assert.deepEqual(prep.find(r => r.id === 'heroes').gains, [{ kind: 'stars', id: 'amadeus', name: 'Amadeus', from: 20, to: 24 }]);
assert.equal(prep.find(r => r.id === 'troops').gains[0].tier, 10);
assert.deepEqual(prep.find(r => r.id === 'pets').gains.map(g => g.n), [12, 80]);

// Priorities: tiers, standing and the next step from the planners the matching pages use.
const pri = K.priorities(snap, 'prep');
assert.deepEqual(pri.heroes.map(h => [h.id, h.tier, h.stars, h.next.shards]), [['amadeus', 3, 20, 40], ['fahd', 1, 12, 15]]);
const wolf = pri.pets.find(p => p.id === 'gray-wolf');
assert.equal(wolf.next.waiting, true); assert.equal(wolf.next.points, wolf.next.score * 50);

// What holds you back, in order: the waiting Advance, the marks, the unread pet, the stat pairs, the troop, the tier.
const holds = K.bottlenecks(snap, 'prep');
assert.deepEqual(holds.map(h => h.kind), ['advance', 'marks', 'refine', 'pair', 'pair', 'troop', 'over']);
assert.deepEqual(holds[2].pets, ['Lynx'], 'Bison is below level 10');
const pair = holds[3];
assert.deepEqual([pair.troop, pair.low, pair.high, pair.lowValue, pair.highValue], ['arc', 'lethality', 'attack', 240, 370]);
assert.equal(pair.ratio, Math.round(470 / 340 * 100) / 100);
assert.deepEqual([holds[6].name, holds[6].lead], ['Amadeus', 'Fahd']);
// Hero gear is not a hero's: no hold names a hero for its gear.
assert(!holds.some(h => /gear/.test(h.kind)));
// Skip leaves a pet out of the Advance check.
s.setKvkTier('pet', 'gray-wolf', 0);
assert(!K.bottlenecks(s.snapshot(), 'prep').some(h => h.kind === 'advance'));
// An empty save gives an empty answer, never an error.
const empty = Ledger.create(storage()).snapshot();
assert.deepEqual(K.bottlenecks(empty, 'prep'), []);
assert.deepEqual(K.refinement(empty, 'prep').pets, []);

// Wiring: the page, its scripts in order, the ledger drawer link, and every kvkp key in every dictionary.
const page = pages.kvkplan;
assert.equal(page.canonicalPath, '/kvk-planner/');
assert(page.scripts.indexOf('../js/town-centre-engine.mjs') < page.scripts.indexOf('../js/kvk-plan.mjs'));
assert(page.scripts.at(-1) === '../js/pages/kvk-planner.mjs');
assert(read('_includes/topbar.html').includes('kvk-planner/'));
const html = read('kvk-planner/index.html'), code = read('js/pages/kvk-planner.mjs');
assert(html.includes('x-data="kvkPlanner"') && code.includes("Alpine.data('kvkPlanner'"));
const dicts = {};
for (const file of fs.readdirSync(path.join(__dirname, '..', 'i18n')).filter(f => f.endsWith('.js'))) {
  const box = { window: {} }; vm.runInNewContext(read('i18n/' + file), box); Object.assign(dicts, box.window.__BH_I18N_DATA);
}
const used = new Set([...html.matchAll(/"(kvkp\.[A-Za-z0-9.-]+)"/g)].map(m => m[1]));
const EN = eval('(' + code.match(/const EN = (\{[\s\S]*?\n\});/)[1] + ')');
Object.keys(EN).forEach(k => used.add('kvkp.' + k));
for (const [code2, dict] of Object.entries(dicts)) for (const key of used) assert(typeof dict[key] === 'string' && dict[key].length, code2 + ' has ' + key);
for (const key of Object.keys(EN)) assert.equal(dicts.en['kvkp.' + key], EN[key], 'English dictionary matches the page: ' + key);

console.log('KvK planner save sections, refinement, routes, priorities, bottlenecks, wiring and dictionaries checked.');
