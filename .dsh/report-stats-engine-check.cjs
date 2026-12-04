// Report stats engine check — js/report-stats-engine.mjs, the projected battle report widget,
// and the choices it shares with the lead finder (js/lead-account.mjs prefs).
// Pins how the Bonus Overview, heroes, gear, Truegold, appointments and each multiplying
// layer stack, how the opponent's debuffs cancel, and how a calculator's plan is projected.
const assert = require('node:assert/strict');
const E = require('../js/report-stats-engine.mjs');
const L = require('../js/lead-engine.mjs');
const A = require('../js/lead-account.mjs');
const catalogue = require('../_data/heroes.json'), combat = require('../_data/combat.json'), megafauna = require('../_data/megafauna.json'), petData = require('../_data/pets.json');
const data = {
  curve: catalogue.curve,
  heroes: Object.fromEntries(catalogue.heroes.map(h => [h.key, { name: h.name, type: h.type, generation: h.generation, ceiling: h.ceiling }])),
  heroSkills: combat.heroSkills, widgets: combat.widgets, widgetSkill: combat.widgetSkill, megafauna,
  pets: combat.layers.pet.map(layer => { const pet = petData.pets.find(p => p.id === layer.pet); return { id: layer.pet, name: pet.name, stat: layer.stat, side: layer.side, generation: pet.generation, maxLevel: pet.maxLevel, values: pet.skill.ladder.at(-1).values.map(parseFloat) }; }),
  appointments: combat.appointments, turret: combat.layers.turret
};
const near = (a, b, what, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${what}: ${a} vs ${b}`);
const row = (a, l = a, d = a, h = a) => ({ attack: a, lethality: l, defense: d, health: h });
const flat = pct => ({ inf: row(pct), cav: row(pct), arc: row(pct), squads: row(0) });
const each = (g, fn) => E.TYPES.forEach(t => E.STATS.forEach(s => fn(g[t][s], t, s)));
const memory = (init) => { const m = new Map(init ? [[A.PREFS, JSON.stringify(init)]] : []); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };

// ── Shared prefs: the old record still reads, new fields take their defaults ──
{
  const old = A.prefs(memory({ joiners: { bear: [{ key: 'chenko', level: 5 }] }, city: { attack: 20, enemyDefense: 10 }, usePets: false, rallyCap: 900000 }));
  assert.deepEqual(old.joiners.bear, [{ key: 'chenko', level: 5 }], 'joiners are kept');
  assert.deepEqual(old.city, { attack: 20, enemyDefense: 10 }, 'your own buffs and outgoing debuffs are kept as they were');
  assert.equal(old.usePets, false); assert.equal(old.rallyCap, 900000);
  assert.equal(old.role, 'bear'); assert.equal(old.view, 'report');
  assert.deepEqual(old.lineup, { inf: null, cav: null, arc: null });
  assert.deepEqual(old.appointments, { king: false, marshal: false, fieldCommander: 0 });
  assert.equal(old.appointmentsMode, 'add'); assert.equal(old.turrets, 0);
  assert.deepEqual(old.incoming, { city: { attack: 0, defense: 0 }, pets: { lethality: 0, health: 0 } });
  const bad = A.prefs(memory({ role: 'king', view: 3, lineup: ['zoe'], appointments: { king: 'yes', fieldCommander: 12 }, appointmentsMode: 'x', turrets: 7, incoming: { city: { attack: 15, defense: 20 }, pets: { lethality: 9, health: -1 } } }));
  assert.equal(bad.role, 'bear'); assert.equal(bad.view, 'report');
  assert.deepEqual(bad.lineup, { inf: null, cav: null, arc: null });
  assert.deepEqual(bad.appointments, { king: false, marshal: false, fieldCommander: 0 });
  assert.equal(bad.appointmentsMode, 'add'); assert.equal(bad.turrets, 0);
  assert.deepEqual(bad.incoming, { city: { attack: 0, defense: 20 }, pets: { lethality: 5, health: 0 } }, 'out-of-range steps fall back, pet debuffs cap at 5%');
  assert.deepEqual(A.prefs(memory()).joiners, {}, 'an empty save');
  assert.deepEqual(A.prefs({ getItem: () => { throw new Error('blocked'); } }).role, 'bear', 'blocked storage');
  assert.equal(A.prefs(memory([1, 2])).role, 'bear', 'a stored array is not a record');
  const store = memory();
  assert.equal(A.writePrefs({ ...old, role: 'garrison' }, store), true);
  assert.equal(A.prefs(store).role, 'garrison', 'written choices come back');
  assert.deepEqual(A.prefs(store).joiners.bear, [{ key: 'chenko', level: 5 }], 'and the lead finder\'s with them');
  global.location = { search: '?guest=1' };
  assert.equal(A.writePrefs({ role: 'solo' }, store), false, 'a guest sheet keeps nothing');
  assert.equal(A.prefs(store).role, 'garrison');
  delete global.location;
}

// ── Widget codes: every rally and defender widget skill reaches its own row ──
{
  const codes = new Set(Object.values(combat.widgets).map(w => `${w.skill.role} ${w.skill.code}`));
  for (const c of codes) assert.ok(['rally 101', 'rally 102', 'defender 101', 'defender 102', 'defender 112', 'defender 113'].includes(c), `a widget code the report does not place: ${c}`);
  const zero = { atk: [0, 0, 0], let: [0, 0, 0], def: [0, 0, 0], hea: [0, 0, 0] };
  const lineup = [L.copyOf('charles', { stars: 30, widget: 10 }, data), L.copyOf('triton', { stars: 30, widget: 10 }, data), null];
  const g = L.reportPanel(zero, lineup, 'defender', data);
  assert.equal(L.copyOf('charles', { stars: 30 }, data).type, 'inf');
  near(g.hea[0], 15, 'Justice Fist 10 (113) multiplies health by 1.15 in a garrison');
  near(g.def[0], 15, 'Tidal Scepter 10 (112) multiplies defence by 1.15 in a garrison');
  near(g.atk[0], 0, 'attack untouched'); near(g.let[0], 0, 'lethality untouched');
  const r = L.reportPanel(zero, lineup, 'rally', data);
  each({ inf: { atk: r.atk[0], let: r.let[0], def: r.def[0], hea: r.hea[0] }, cav: { atk: 0, let: 0, def: 0, hea: 0 }, arc: { atk: 0, let: 0, def: 0, hea: 0 } }, (v, t, s) => near(v, 0, `defender widgets do nothing in a rally: ${t} ${s}`));
}

// ── An empty save: every type falls back to the generation's typical overview ──
{
  const r = E.evaluate({}, {}, data);
  const typical = megafauna.overview['4'];
  assert.deepEqual(r.missing, ['inf', 'cav', 'arc']);
  assert.ok(r.unknown.includes('overview'));
  each(r.overview, (v, t, s) => near(v, typical, `typical ${t} ${s}`));
  each(r.report, (v, t, s) => near(v, typical, `no heroes, no buffs: report ${t} ${s} is the overview`));
  assert.deepEqual(r.lineup.inf, { key: null, auto: true });
  assert.equal(r.incoming, false);
}

// ── A full Bonus Overview with the Squads' row, heroes, gear and Truegold reproduce a real report ──
// The owner, TG4, rally on Titan Roc 2026-11-04 (.dsh/lead-engine-check.cjs, within 0.25).
const piece = (quality, level, mastery) => ({ quality, level, mastery });
const set = (t, [h, g, c, b]) => ({ [t + '-helm']: h, [t + '-gloves']: g, [t + '-chest']: c, [t + '-boots']: b });
const owner = {
  overview: { squads: row(0), inf: row(389.3, 264.2, 373.6, 257.0), cav: row(326.5, 244.0, 330.1, 218.0), arc: row(345.7, 303.8, 349.3, 296.6) },
  roster: { amadeus: { stars: 22, widget: 4 }, petra: { stars: 27, widget: 3 }, marlin: { stars: 30, widget: 10 }, zoe: { stars: 6, widget: 0 } },
  gear: {
    ...set('arc', [piece('red', 131, 11), piece('mythic', 62, 2), piece('mythic', 62, 2), piece('mythic', 100, 6)]),
    ...set('inf', [piece('mythic', 61, 3), piece('red', 133, 11), piece('mythic', 100, 7), piece('mythic', 65, 3)]),
    ...set('cav', [piece('mythic', 51, 2), piece('mythic', 34, 1), piece('mythic', 34, 1), piece('mythic', 48, 1)])
  },
  town: 'TG 4', pets: {}
};
const game = { atk: [631.5, 654.9, 698.6], def: [554.5, 574.5, 593.4], let: [468.7, 415.7, 693.9], hea: [515.7, 307.2, 453.7] };
{
  const r = E.evaluate(owner, { role: 'rally' }, data);
  assert.deepEqual(r.lineup, { inf: { key: 'amadeus', auto: true }, cav: { key: 'petra', auto: true }, arc: { key: 'marlin', auto: true } }, 'the strongest owned hero of each type');
  each(r.report, (v, t, s) => near(v, game[s][E.TYPES.indexOf(t)], `owner TG4 ${t} ${s}`, 0.25));
  each(r.overview, (v, t, s) => near(v, owner.overview[t][E.LONG[s]], `the overview view is the saved overview: ${t} ${s}`));
  near(r.layers.widget.atk, 12.5, 'Aegis of Fate 4 + Fate\'s Writ 3', 0.01); near(r.layers.widget.let, 15, 'Mistweaver 10');
  // Squads' row adds to every type.
  const sq = E.evaluate({ ...owner, overview: { ...owner.overview, squads: row(10) } }, { role: 'rally' }, data);
  each(sq.overview, (v, t, s) => near(v, owner.overview[t][E.LONG[s]] + 10, `Squads' ${t} ${s}`));
  // The Bear counts rally widgets too; solo counts none; a garrison its defender widgets.
  const bear = E.evaluate(owner, { role: 'bear' }, data), solo = E.evaluate(owner, { role: 'solo' }, data);
  each(bear.report, (v, t, s) => near(v, r.report[t][s], `bear = rally with no buffs: ${t} ${s}`));
  each(solo.report, (v, t, s) => near(v, solo.base[t][s], `solo has no widget skills: ${t} ${s}`));
  // The simulator's sheet: the rally's base with its buffs, before widget skills and debuffs.
  each(r.sheet, (v, t, s) => near(v, solo.report[t][s], `the sheet leaves widget skills to the fight: ${t} ${s}`));
  const hit = E.evaluate(owner, { role: 'rally', city: { attack: 20 }, incoming: { city: { attack: 20 } } }, data), buffed = E.evaluate(owner, { role: 'solo', city: { attack: 20 } }, data);
  each(hit.sheet, (v, t, s) => near(v, buffed.report[t][s], `the sheet leaves the opponent's debuffs to the fight: ${t} ${s}`));
  assert.deepEqual(r.copies.map(c => c && c.key), ['amadeus', 'petra', 'marlin'], 'the seated copies');
  // A picked seat holds when owned and of that type; else the strongest owned takes it.
  const picked = E.evaluate(owner, { role: 'rally', lineup: { inf: 'zoe', cav: 'marlin', arc: 'nobody' } }, data);
  assert.deepEqual(picked.lineup, { inf: { key: 'zoe', auto: false }, cav: { key: 'petra', auto: true }, arc: { key: 'marlin', auto: true } });
  assert.ok(picked.report.inf.atk < r.report.inf.atk, 'a weaker pick lowers its row');
  // Truegold: TG5 adds +4 attack and defence, +3 lethality and health over TG4; TG6 is unread.
  const tg5 = E.evaluate({ ...owner, town: 'TG 5' }, { role: 'solo' }, data);
  near(tg5.base.cav.atk - solo.base.cav.atk, 4, 'TG5 attack'); near(tg5.base.cav.hea - solo.base.cav.hea, 3, 'TG5 health');
  assert.ok(E.evaluate({ ...owner, town: 'TG 6' }, {}, data).unknown.includes('town-tg'));
}

// ── Appointments: added on top, or taken out of an overview read while holding them ──
{
  const held = { king: true, marshal: true, fieldCommander: 15 };
  assert.deepEqual(E.appointmentsLayer(held, 'add', data), { atk: 10, let: 20, def: 5, hea: 5 });
  assert.deepEqual(E.appointmentsLayer({ fieldCommander: 10 }, 'add', data), { atk: 0, let: 10, def: 0, hea: 0 });
  assert.deepEqual(E.appointmentsLayer(held, 'strip', data), { atk: -10, let: -20, def: -5, hea: -5 });
  const plain = E.evaluate(owner, { role: 'solo' }, data);
  const add = E.evaluate(owner, { role: 'solo', appointments: held }, data);
  const strip = E.evaluate(owner, { role: 'solo', appointments: held, appointmentsMode: 'strip' }, data);
  each(add.base, (v, t, s) => near(v - plain.base[t][s], { atk: 10, let: 20, def: 5, hea: 5 }[s], `appointment added ${t} ${s}`));
  each(strip.base, (v, t, s) => near(plain.base[t][s] - v, { atk: 10, let: 20, def: 5, hea: 5 }[s], `appointment stripped ${t} ${s}`));
  near(add.overview.inf.atk - plain.overview.inf.atk, 10, 'appointments show in the overview view');
}

// ── City, pets and turrets multiply; the opponent's debuff cancels only in its own layer ──
{
  const acct = { overview: flat(100) };
  const plain = E.evaluate(acct, { role: 'solo' }, data);
  near(plain.report.inf.atk, 100, 'no hero, no buffs');
  const city = E.evaluate(acct, { role: 'solo', city: { attack: 20 } }, data);
  near(city.report.inf.atk, 200 * 1.2 - 100, 'city +20%');
  // +20% own against −20% incoming in the city layer: ×1.00, not ×0.96.
  const cancel = E.evaluate(acct, { role: 'solo', city: { attack: 20 }, incoming: { city: { attack: 20 } } }, data);
  near(cancel.report.inf.atk, 100, 'same-layer cancellation'); near(cancel.layers.city.atk, 0, 'net city 0%');
  assert.equal(cancel.debuffed.atk, true, 'the column is still marked: a debuff is on');
  near(cancel.debuffs.atk, -20, 'the debuff on its own');
  // Across layers it multiplies: city +20 against pet debuff 0 and city debuff 0 → ×1.2 × (1 − 0.05) for lethality.
  const pets = { 'alpha-black-panther': 100 }; // 10% lethality
  const petCancel = E.evaluate({ ...acct, pets }, { role: 'solo', incoming: { pets: { lethality: 5 } } }, data);
  near(petCancel.layers.pet.let, 5, 'Panther 10% − Grizzly Bear 5% = 5% net');
  near(petCancel.report.inf.let, 200 * 1.05 - 100, 'pet layer net');
  const moose = E.evaluate(acct, { role: 'rally', incoming: { pets: { health: 5 }, city: { defense: 10 } } }, data);
  near(moose.report.arc.hea, 200 * 0.95 - 100, 'Moose −5% health'); near(moose.report.arc.def, 200 * 0.9 - 100, 'city defence down');
  assert.equal(moose.incoming, true);
  // Pets off: the saved levels are ignored.
  near(E.evaluate({ ...acct, pets }, { role: 'solo', usePets: false }, data).report.inf.let, 100, 'pets switched off');
  // Turrets: lethality only.
  const t4 = E.evaluate(acct, { role: 'solo', turrets: 4 }, data);
  near(t4.report.inf.let, 200 * 1.2 - 100, '4 turrets +20% lethality'); near(t4.report.inf.atk, 100, 'turrets leave attack alone');
  near(E.evaluate(acct, { role: 'solo', turrets: 1 }, data).report.cav.let, 200 * 1.08 - 100, '1 turret +8%');
  // Your outgoing debuffs on the opponent (prefs.city.enemy*) never touch your own figures.
  near(E.evaluate(acct, { role: 'solo', city: { enemyAttack: 20, enemyDefense: 20 } }, data).report.inf.atk, 100, 'outgoing debuffs are not incoming');
}

// ── The Bear casts no debuffs ──
{
  const acct = { overview: flat(100) };
  const inc = { city: { attack: 20, defense: 20 }, pets: { lethality: 5, health: 5 } };
  const bear = E.evaluate(acct, { role: 'bear', incoming: inc, city: { defense: 10 } }, data);
  each(bear.report, (v, t, s) => near(v, s === 'def' ? 200 * 1.1 - 100 : 100, `Bear ignores incoming debuffs: ${t} ${s}`));
  assert.equal(bear.incoming, false);
  each({ inf: bear.debuffed, cav: bear.debuffed, arc: bear.debuffed }, v => assert.equal(v, false));
  const garrison = E.evaluate(acct, { role: 'garrison', incoming: inc }, data);
  near(garrison.report.inf.atk, 200 * 0.8 - 100, 'a garrison takes the same debuffs');
}

// ── A plan's additive change is amplified by the multiplying layers ──
{
  const acct = { overview: flat(100), pets: { 'giant-rhino': 100 } }; // +10% attack
  const plan = { additive: { all: { atk: 10 } }, overviewAdditive: { all: { atk: 10 } } };
  const p = E.project(acct, { role: 'solo', city: { attack: 20 } }, data, plan);
  each(p.delta.report, (v, t, s) => near(v, s === 'atk' ? 13.2 : 0, `+10 under +20% city and +10% pets reads +13.2: ${t} ${s}`));
  each(p.delta.overview, (v, t, s) => near(v, s === 'atk' ? 10 : 0, `the overview shows the plain +10: ${t} ${s}`));
  const debuffed = E.project({ overview: flat(100) }, { role: 'rally', incoming: { city: { attack: 20 } } }, data, plan);
  near(debuffed.delta.report.cav.atk, 8, 'under a −20% city debuff with no own buff, +10 reads +8.0');
  near(debuffed.debuffDelta.cav.atk, 210 * 0.8 - 210, 'what the debuff costs the figures shown');
  near(debuffed.debuffDelta.cav.let, 0, 'no debuff on lethality');
  // A report-only plan (hero gear, Truegold) moves the report and leaves the overview alone.
  const gearOnly = E.project(owner, { role: 'rally' }, data, { overrides: { gear: { 'inf-helm': piece('red', 133, 11) } } });
  assert.ok(gearOnly.delta.report.inf.let > 0, 'a better helm raises infantry lethality');
  each(gearOnly.delta.overview, (v, t, s) => near(v, 0, `hero gear is not in the overview: ${t} ${s}`));
  near(gearOnly.delta.report.cav.let, 0, 'and touches no other type');
  // No plan: nothing moves and after is null.
  const none = E.project(owner, {}, data, null);
  assert.equal(none.after, null);
  each(none.delta.report, v => near(v, 0, 'no plan'));
  assert.equal(E.project(owner, {}, data, { additive: { inf: { atk: 0 } } }).after, null, 'an all-zero plan is no plan');
  // additive defaults to overviewAdditive.
  near(E.project({ overview: flat(100) }, { role: 'solo' }, data, { overviewAdditive: { inf: { hea: 5 } } }).delta.report.inf.hea, 5, 'overview-only plans reach the report');
}

// ── Overrides: heroes, Truegold, lineup and role, and the unknowns a plan carries ──
{
  const heroes = E.project(owner, { role: 'rally' }, data, { overrides: { heroes: { marlin: { widget: 10, stars: 30 }, petra: { widget: 10 } } } });
  assert.ok(heroes.delta.report.cav.atk > 0, 'Fate\'s Writ 3 → 10 raises the attack multiplier and Petra\'s stat');
  assert.ok(heroes.delta.report.inf.atk > 0, 'the rally attack multiplier reaches every type');
  near(heroes.delta.overview.cav.atk, 0, 'widgets are not in the overview');
  const tc = E.project(owner, { role: 'solo' }, data, { overrides: { town: 'TG 5' }, unknown: ['pet-refine-rolls'] });
  near(tc.delta.report.arc.atk, 4, 'TG4 → TG5'); assert.ok(tc.after.unknown.includes('pet-refine-rolls'));
  const lu = E.project(owner, { role: 'rally' }, data, { overrides: { lineup: ['zoe', null, null], role: 'garrison' } });
  assert.equal(lu.after.lineup.inf.key, 'zoe'); assert.equal(lu.after.role, 'garrison');
  assert.equal(lu.before.role, 'rally');
  const pets = E.project({ overview: flat(100) }, { role: 'solo' }, data, { overrides: { pets: { 'giant-rhino': 50 } } });
  near(pets.delta.report.inf.atk, 200 * 0.05, 'Giant Rhino 50 → 5% attack');
}

// ── Plans from the Island and Research pages ──
{
  assert.deepEqual(E.islandCell(10101), { type: 'inf', stat: 'atk' });
  assert.deepEqual(E.islandCell(10103), { type: 'inf', stat: 'let' }, 'matches capture-catalogue petRefine 10103 inf-lethality');
  assert.deepEqual(E.islandCell(10112), { type: 'arc', stat: 'hea' });
  assert.deepEqual(E.islandCell(10116), { type: 'all', stat: 'hea' });
  assert.equal(E.islandCell(10403), null, 'speeds are not combat stats');
  const draft = new Map([[10101, { points: 500 }], [10115, { points: 250 }], [10404, { points: 900 }]]);
  assert.deepEqual(E.fromIslandDiff(draft, { 10101: 3, 10114: 1 }, 100), { inf: { atk: 2 }, all: { let: 2.5, def: -1 } });
  assert.deepEqual(E.fromIslandDiff({ 10105: { points: 100 } }, {}, 100), { cav: { atk: 1 } });
  assert.equal(E.fromIslandDiff(null, {}, 100), null, 'an incomplete draft');
  assert.deepEqual(E.fromResearchGains({ "Squads' Lethality": { value: 1.5, percent: true }, 'Archer Defense': { value: 2, percent: true }, 'Infantry Attack': { value: 1, percent: true }, 'Research Speed': { value: 5, percent: true } }),
    { all: { let: 1.5 }, arc: { def: 2 }, inf: { atk: 1 } });
  const grid = E.addGrid({ all: { atk: 1 }, inf: { atk: 2 } });
  assert.equal(grid.inf.atk, 3); assert.equal(grid.cav.atk, 1); assert.equal(grid.arc.let, 0);
}

// ── The account from a PlayerLedger, readers that throw included ──
{
  const store = {
    heroes: () => ({ roster: owner.roster }), combat: () => ({ overview: owner.overview, troops: [] }),
    snapshot: () => ({ heroGear: { pieces: owner.gear } }), buildings: () => ({ levels: { 'town-center': 'TG 4' } }),
    pets: () => ({ roster: { 'giant-rhino': { level: 30 } } })
  };
  const acct = E.fromStore(store);
  assert.equal(acct.town, 'TG 4'); assert.deepEqual(acct.pets, { 'giant-rhino': 30 });
  each(E.evaluate(acct, { role: 'rally', usePets: false }, data).report, (v, t, s) => near(v, game[s][E.TYPES.indexOf(t)], `from the ledger ${t} ${s}`, 0.25));
  const broken = new Proxy({}, { get: () => () => { throw new Error('no'); } });
  const empty = E.fromStore(broken);
  assert.deepEqual(empty.roster, {}); assert.equal(empty.town, null);
  assert.deepEqual(E.evaluate(empty, {}, data).missing, ['inf', 'cav', 'arc']);
}

// ── The widget's bundle carries slimData's cut of the data, and it gives the same figures ──
{
  const slim = E.slimData({ heroes: catalogue, combat, pets: petData, megafauna });
  assert.ok(JSON.stringify(slim).length < 12000, 'the cut stays small');
  for (const role of E.ROLES) each(E.evaluate(owner, { role, city: { attack: 20 }, incoming: { city: { defense: 10 } } }, slim).report, (v, t, s) => near(v, E.evaluate(owner, { role, city: { attack: 20 }, incoming: { city: { defense: 10 } } }, data).report[t][s], `slim ${role} ${t} ${s}`));
}

console.log('Report stats engine: shared prefs, widget codes, empty saves, overview and Squads\', heroes, gear and Truegold, appointments, layer cancellation, the Bear, plan amplification, overrides, Island and Research plans, the simulator\'s sheet and the slim data pass.');
