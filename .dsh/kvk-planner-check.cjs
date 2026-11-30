// KvK planner: the refinement and plan sections of the save, pet refinement, the account reading
// (roles, stat values, Bear rallies, roulette, holds), the routes against the Town Centre, and the
// wiring and dictionaries of the planner and the Pets page's refinement widget.
// Run: node .dsh/kvk-planner-check.cjs
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const Ledger = require('../js/player-ledger.mjs'), K = require('../js/kvk-plan.mjs'), R = require('../js/pet-refinement.mjs'), A = require('../js/kvk-account.mjs'), T = require('../js/town-centre-engine.mjs');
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
  .forEach(([pet, cap, band]) => assert.equal(R.bandOf(pet, cap), band, pet + ' ' + cap));
assert.equal(R.bandOf('lion', 6.03), null, 'a cap that is not the pet\'s has no band');
assert.deepEqual([R.topBand(9), R.topBand(10), R.topBand(29), R.topBand(50)], [null, 0, 1, 5], 'Mythic and Legendary both open at 50');
const pets = require('../_data/pets.json').pets.map(p => p.id), grouped = require('../_data/pet_refinement.json').groups.flatMap(g => g.pets);
assert.deepEqual(grouped.slice().sort(), pets.slice().sort(), 'every pet has one refinement group');
// The plan: roles, focus, spending and Bear rallies; null goes back to what the save suggests.
store.setKvkPlan({ roles: ['bear', 'joiner'], spending: 'more' });
store.setKvkPlan({ spending: null, rallies: 6 });
assert.deepEqual(store.kvk().plan, { roles: ['bear', 'joiner'], rallies: 6 });
assert.throws(() => store.setKvkPlan({ roles: ['bear', 'tank'] }));
assert.throws(() => store.setKvkPlan({ rallies: 21 }));
assert.throws(() => store.setKvkPlan({ focus: 'arena' }));
// Both survive a backup round trip; older saves without them stay valid.
const copy = Ledger.create(storage()); copy.importJSON(store.exportJSON());
assert.deepEqual(copy.pets().refine, store.pets().refine); assert.deepEqual(copy.kvk(), store.kvk());
store.setPet('gray-wolf', null);
assert.equal(store.snapshot().pets.refine, undefined, 'forgetting the pet forgets its slots');
store.setKvkPlan({ roles: null, rallies: null });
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
const snap = s.snapshot();

// Refinement: totals add the slots read; the marks score at the event's best rate.
const r = K.refinement(snap, 'prep');
assert.deepEqual(r.pets.map(p => [p.id, p.open, p.read]), [['gray-wolf', true, 2], ['lynx', true, 0], ['bison', false, 0]]);
assert.deepEqual(r.totals.inf, { lethality: 0, health: 2.01 }); assert.deepEqual(r.totals.arc, { lethality: 4.69, health: 0 });
assert.deepEqual(r.marks.map(m => [m.id, m.rate, m.days]), [['advanced-taming-mark', 15000, [3, 5]], ['common-taming-mark', 1150, [3, 5]]]);
assert.equal(r.points, 12 * 15000 + 80 * 1150);
assert.deepEqual(K.refinement(snap, 'sg').marks[0].days, [3, 7]);
assert.deepEqual(R.itemRate('prep', 'bread'), { rate: 0, days: [] });
assert.throws(() => R.itemRate('unknown', 'bread'), /Unsupported event/);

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

// The account: an even Bonus Overview with infantry defence ahead reads as rally and garrison lead;
// an archer-led one reads as a Bear lead. Everyone joins.
const reading = A.infer(snap);
assert.deepEqual(reading.roles, ['rally', 'garrison', 'joiner']);
assert.deepEqual(reading.evidence.map(e => e.id).filter(id => id !== 'tg'), ['infHold', 'even']);
const archer = Ledger.create(storage());
archer.setCombat({ overview: { inf: { attack: 200, lethality: 200, defense: 200, health: 200 }, cav: { attack: 160, lethality: 180, defense: 160, health: 170 }, arc: { attack: 220, lethality: 240, defense: 180, health: 245 } } }, 'manual');
assert.deepEqual(A.infer(archer.snapshot()).roles, ['bear', 'joiner']);
assert(A.infer(archer.snapshot()).evidence.some(e => e.id === 'arcLead'));
const w = A.mix(['bear', 'joiner'], 'save', 'same');
assert(Math.abs(Object.values(w).reduce((a, b) => a + b, 0) - 1) < 1e-9, 'the fight weights add up to 1');
assert.equal(w.rally, 0, 'joining adds nothing to a stat');
const grid = A.values(w);
assert.equal(Math.max(...Object.values(grid)), grid['arc-atk'], 'archer attack leads for a Bear lead');
assert(grid['inf-def'] > 0 && grid['inf-hea'] > 0, 'home defence gives infantry defence and health a value');
const pvp = A.values(A.mix(['garrison', 'joiner'], 'save', 'same'));
assert(pvp['inf-hea'] > grid['inf-hea'], 'a garrison lead values infantry health more');
// Bear Trap: the army split over the rallies, a token of infantry each, never above the cap.
const bear = A.bear({ inf: 249121, cav: 220607, arc: 444376 }, 7);
assert.deepEqual([bear.perRally.inf, bear.perRally.cav, bear.perRally.arc], [1000, 31515, 63482]);
assert(Math.abs(bear.room - 7 * (A.CAP - 1000 - 31515 - 63482)) <= 7, "room is what the cap leaves in each rally");
assert(bear.gain(10000) > 0 && bear.gain(50000) > bear.gain(10000), 'more archers add damage');
assert(bear.gain(2 * bear.room) - bear.gain(bear.room) < bear.gain(bear.room), 'past the cap, archers only push cavalry out');
assert.equal(A.bear({ inf: null, cav: null, arc: null }, 7), null);
// The roulette: chests by 120 spins, 300 scoring spins at most, free spins first.
assert.equal(A.rouletteCost(10, 0), A.ROULETTE.ten);
assert.equal(A.rouletteCost(12, 2), A.ROULETTE.ten);
// Holds: an empty save holds nothing and flags nothing.
// An empty save gives an empty answer, never an error.
const empty = Ledger.create(storage()).snapshot();
assert.deepEqual(A.holds(empty, ['joiner'], 'save', A.values(A.mix(['joiner'], 'save', 'same')), 'same').filter(h => h.kind === 'over'), []);
assert.deepEqual(K.refinement(empty, 'prep').pets, []);
assert.deepEqual(A.infer(empty).roles, ['joiner']);

// Wiring: the page, its scripts in order, the ledger drawer link, and every kvkp key in every dictionary.
const page = pages.kvkplan, html = read('kvk-planner/index.html'), code = read('js/pages/kvk-planner.mjs');
assert.equal(page.canonicalPath, '/kvk-planner/');
assert(page.scripts.indexOf('../js/town-centre-engine.mjs') < page.scripts.indexOf('../js/kvk-plan.mjs'));
assert(page.scripts.at(-1) === '../js/pages/kvk-planner.mjs');
assert(read('_includes/topbar.html').includes('kvk-planner/'));
// The Pets page carries the refinement widget, with its words in every dictionary.
const petsHtml = read('pets/index.html'), petsCode = read('js/pages/pet-den.mjs');
assert(petsHtml.includes('id="refinement"') && petsHtml.includes('x-data="petRefinement"') && petsCode.includes("Alpine.data('petRefinement'"));
assert(html.includes('../pets/#refinement'));
assert(html.includes('x-data="kvkPlanner"') && code.includes("Alpine.data('kvkPlanner'"));
const dicts = {};
for (const file of fs.readdirSync(path.join(__dirname, '..', 'i18n')).filter(f => f.endsWith('.js'))) {
  const box = { window: {} }; vm.runInNewContext(read('i18n/' + file), box); Object.assign(dicts, box.window.__BH_I18N_DATA);
}
const used = new Set([...(html + petsHtml).matchAll(/"(kvkp\.[A-Za-z0-9.-]+)"/g)].map(m => m[1]));
const REFINE_EN = eval('(' + petsCode.match(/const REFINE_EN = (\{[\s\S]*?\n\});/)[1] + ')');
Object.keys(REFINE_EN).forEach(k => used.add('kvkp.' + k));
const EN = eval('(' + code.match(/const EN = (\{[\s\S]*?\n\});/)[1] + ')');
Object.keys(EN).forEach(k => used.add('kvkp.' + k));
for (const [code2, dict] of Object.entries(dicts)) for (const key of used) assert(typeof dict[key] === 'string' && dict[key].length, code2 + ' has ' + key);
for (const key of Object.keys(EN)) assert.equal(dicts.en['kvkp.' + key], EN[key], 'English dictionary matches the page: ' + key);

console.log('KvK planner save sections, refinement, account reading, Bear rallies, routes, wiring and dictionaries checked.');
