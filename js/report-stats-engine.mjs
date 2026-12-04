/* report-stats-engine.mjs — your projected battle report, three troop types by four stats.
   An ES module with no DOM, like js/lead-engine.mjs: the report stats widget bundles it and
   .dsh/report-stats-engine-check.cjs requires it in Node. Every formula comes from
   js/lead-engine.mjs and js/lead-account.mjs; this file only stacks them in report order.

   For each troop type and stat (atk, let, def, hea):

     overview   the saved Bonus Overview with the Squads' row added (a type not filled in
                takes the generation's typical total and is listed in `missing`), plus the
                appointments you hold: King +5% all, Marshal +5% attack, Field Commander
                +10% or +15% lethality (_data/combat.json appointments). In 'strip' mode the
                saved overview already holds them, so they are taken off instead.
     base       overview + the seated hero's stat line, widget stat and hero gear
                + the Town Centre's Truegold row (LeadEngine.panel)
                + any calculator's planned additive change
     report     (100 + base) × widget skills × city × pets × turrets − 100
     sheet      the report without widget skills or the opponent's debuffs: the Battle
                Simulator's Bonus Details, which add both in the fight itself

   The widget skills are the seated heroes' in their role (LeadEngine.reportPanel): a rally
   or the Bear counts rally widgets, a garrison counts defender widgets, solo counts none.
   City and pet layers each net your buff against the opponent's debuff in the same layer
   (LeadEngine.layered): +20% against −20% is ×1.00, not ×0.96. The Bear casts no debuffs,
   so in the Bear role the opponent's debuffs are left out. Turrets add lethality only.

   A calculator's plan is a delta: { additive, overviewAdditive, overrides, unknown }.
   additive is the plan's flat change to the report base, per type plus `all`;
   overviewAdditive is the part of it the Bonus Overview shows (additive defaults to it).
   overrides replace parts of the account: gear pieces, roster entries, pet levels, the
   Town Centre level, the lineup and the role. project() runs the account with and without
   the plan through the same stack, so a +10 base change under +20% city and +10% pets
   reads +13.2 on the report, not +10. */
import * as LeadEngine from './lead-engine.mjs';
import * as LeadAccount from './lead-account.mjs';

var TYPES = ['inf', 'cav', 'arc'], STATS = ['atk', 'let', 'def', 'hea'];
// The Bonus Overview's names for the same four stats.
var LONG = { atk: 'attack', let: 'lethality', def: 'defense', hea: 'health' };
var ROLES = ['bear', 'rally', 'garrison', 'solo'];
// The widget role a march role counts (js/combat.mjs roles).
var WIDGET_ROLE = { bear: 'rally', rally: 'rally', garrison: 'defender', solo: null };

function num(x) { x = +x; return isFinite(x) ? x : 0; }
function attempt(fn, fallback) { try { var v = fn(); return v === undefined || v === null ? fallback : v; } catch (cause) { return fallback; } }
function row(fill) { var out = {}; STATS.forEach(function (s) { out[s] = typeof fill === 'function' ? fill(s) : fill || 0; }); return out; }
function grid(fill) { var out = {}; TYPES.forEach(function (t) { out[t] = row(typeof fill === 'function' ? function (s) { return fill(t, s); } : fill); }); return out; }

// A plan's flat changes, { inf, cav, arc, all } with any stats left out, as a full grid
// with `all` added to every type.
function addGrid(x) {
  x = x || {};
  return grid(function (t, s) { return num(x[t] && x[t][s]) + num(x.all && x.all[s]); });
}
function isEmpty(x) { return !x || TYPES.concat('all').every(function (t) { return !x[t] || STATS.every(function (s) { return !num(x[t][s]); }); }); }

// after − before, cell by cell.
function diff(after, before) { return grid(function (t, s) { return num(after && after[t] && after[t][s]) - num(before && before[t] && before[t][s]); }); }

// The strongest hero you own of each troop type, by stat line and widget stat
// (LeadEngine.candidates), null where you own none.
function autoLineup(roster, data) {
  var by = LeadEngine.candidates(roster, data, 1), out = {};
  TYPES.forEach(function (t) { out[t] = by[t][0] ? by[t][0].key : null; });
  return out;
}

// A lineup as the widget keeps it ({ inf, cav, arc }) or as a page passes it
// (['zoe', 'petra', 'marlin'], in type order).
function asLineup(x) {
  var out = { inf: null, cav: null, arc: null };
  if (Array.isArray(x)) x.forEach(function (key, i) { if (TYPES[i] && typeof key === 'string') out[TYPES[i]] = key; });
  else if (x && typeof x === 'object') TYPES.forEach(function (t) { if (typeof x[t] === 'string' && x[t]) out[t] = x[t]; });
  return out;
}

// The seated trio: your pick for each type when you own that hero and it is of that type,
// else the strongest you own. auto marks the seats nobody picked.
function seat(roster, picked, data) {
  var auto = autoLineup(roster, data), out = {};
  picked = asLineup(picked);
  TYPES.forEach(function (t) {
    var key = picked[t], copy = key && LeadEngine.copyOf(key, roster && roster[key], data);
    if (copy && copy.type === t) out[t] = { key: key, auto: false, copy: copy };
    else out[t] = { key: auto[t], auto: true, copy: auto[t] ? LeadEngine.copyOf(auto[t], roster[auto[t]], data) : null };
  });
  return out;
}

// The appointments you hold, added to the visible stat totals of every type. In 'strip'
// mode they are already in the saved Bonus Overview, so they are taken off.
function appointmentsLayer(held, mode, data) {
  var a = (data && data.appointments) || {}, out = row(0), sign = mode === 'strip' ? -1 : 1;
  held = held || {};
  if (held.king) STATS.forEach(function (s) { out[s] += num(a.king && a.king.allPct); });
  if (held.marshal) out.atk += num(a.marshal && a.marshal.attackPct);
  var fc = num(held.fieldCommander), office = a.fieldCommander || {};
  if (fc) out.let += fc === num(office.afterKvkWinPct) ? fc : num(office.lethalityPct);
  STATS.forEach(function (s) { out[s] *= sign; });
  return out;
}

// Castle turrets: a lethality factor by how many stand (0–4).
function turretLayer(count, data) {
  var steps = (data && data.turret && data.turret.byCountPct) || [0];
  var pct = num(steps[Math.max(0, Math.min(steps.length - 1, count | 0))]);
  return { let: pct };
}

// The opponent's debuffs on you, as LeadEngine.layered's foe layers. The Bear casts none.
function incomingLayer(incoming, role) {
  var city = LeadEngine.blank(), pet = LeadEngine.blank();
  if (role !== 'bear' && incoming) {
    var c = incoming.city || {}, p = incoming.pets || {};
    city.enemyAttack = num(c.attack); city.enemyDefense = num(c.defense);
    pet.enemyLethality = num(p.lethality); pet.enemyHealth = num(p.health);
  }
  return { city: city, pet: pet };
}

// Your own city buffs and pet skills as layers. prefs.city also holds your debuffs on the
// opponent (enemyAttack, enemyDefense); only the four own stats count here.
function ownLayers(prefs, petLevels, data) {
  var city = LeadEngine.blank();
  STATS.forEach(function (s) { city[LONG[s]] = num(prefs.city && prefs.city[LONG[s]]); });
  var pet = prefs.usePets === false ? LeadEngine.blank() : LeadEngine.petLayer(petLevels || {}, data);
  return { city: city, pet: pet };
}

// One layer's net percentage per stat, own buff − the opponent's debuff in that layer.
function net(own, foe) {
  var zero = { atk: [0, 0, 0], let: [0, 0, 0], def: [0, 0, 0], hea: [0, 0, 0] };
  var p = LeadEngine.layered(zero, own, foe);
  return row(function (s) { return p[s][0]; });
}

// The prefs the engine reads, each in range (LeadAccount.prefs does the same for storage).
function settings(prefs) { return LeadAccount.prefs({ getItem: function () { return JSON.stringify(prefs || {}); } }); }

// The account as a page's PlayerLedger holds it; every reader may throw or be missing.
function fromStore(store) {
  return {
    overview: LeadAccount.combat(store).overview,
    roster: LeadAccount.roster(store),
    gear: attempt(function () { return store.snapshot().heroGear.pieces; }, {}),
    town: attempt(function () { return store.buildings().levels['town-center']; }, null),
    pets: LeadAccount.petLevels(store)
  };
}

function merged(saved, planned) {
  var out = Object.assign({}, saved || {});
  Object.keys(planned || {}).forEach(function (k) { out[k] = planned[k] && typeof planned[k] === 'object' && !Array.isArray(planned[k]) ? Object.assign({}, out[k], planned[k]) : planned[k]; });
  return out;
}

// The projected report for one account. account: { overview, roster, gear, town, pets, gen }
// (fromStore gives it); prefs: LeadAccount.prefs's record; delta: a calculator's plan, or none.
function evaluate(account, prefs, data, delta) {
  account = account || {}; delta = delta || {};
  var p = settings(prefs), o = delta.overrides || {};
  var role = ROLES.indexOf(o.role) >= 0 ? o.role : p.role;
  var roster = merged(account.roster, o.heroes);
  var gen = LeadAccount.generation(roster, data, account.gen);
  var ov = LeadAccount.overview(account.overview, gen, data);
  var appt = appointmentsLayer(p.appointments, p.appointmentsMode, data);

  // The Bonus Overview, as the game would show it before and with the plan.
  var saved = grid(function (t, s) { return ov.rows[t][LONG[s]] + appt[s]; });
  var ovAdd = addGrid(delta.overviewAdditive);
  var overview = grid(function (t, s) { return saved[t][s] + ovAdd[t][s]; });

  // The additive report base: the overview, the seated heroes and their gear, Truegold, the plan.
  var seats = seat(roster, o.lineup ? asLineup(o.lineup) : p.lineup, data);
  var copies = TYPES.map(function (t) { return seats[t].copy; });
  var town = LeadEngine.townLayer(Object.hasOwn(o, 'town') ? o.town : account.town);
  var gear = LeadEngine.gearLayer(merged(account.gear, o.gear));
  var rows = {};
  TYPES.forEach(function (t) { rows[t] = {}; STATS.forEach(function (s) { rows[t][LONG[s]] = saved[t][s]; }); });
  var panel = LeadEngine.panel(rows, copies, data, gear, town);
  var add = addGrid(delta.additive !== undefined ? delta.additive : delta.overviewAdditive);
  TYPES.forEach(function (t, i) { STATS.forEach(function (s) { panel[s][i] += add[t][s]; }); });
  var base = grid(function (t, s) { return panel[s][TYPES.indexOf(t)]; });

  // The multiplying layers.
  var wRole = WIDGET_ROLE[role], zero = { atk: [0, 0, 0], let: [0, 0, 0], def: [0, 0, 0], hea: [0, 0, 0] };
  var withWidgets = wRole ? LeadEngine.reportPanel(panel, copies, wRole, data) : panel;
  var widgetPct = wRole ? LeadEngine.reportPanel(zero, copies, wRole, data) : zero;
  var own = ownLayers(p, merged(account.pets, o.pets), data), foe = incomingLayer(p.incoming, role), none = incomingLayer(null, role);
  var layered = LeadEngine.layered(withWidgets, own, foe);
  var turret = turretLayer(p.turrets, data);
  var report = grid(function (t, s) {
    var v = layered[s][TYPES.indexOf(t)];
    return s === 'let' ? (100 + v) * (1 + turret.let / 100) - 100 : v;
  });

  // The Battle Simulator's sheet: Bonus Details with your buffs, before widget skills (the
  // simulator adds them by role from the widget level) and the opponent's debuffs.
  var plain = LeadEngine.layered(panel, own, none);
  var sheet = grid(function (t, s) {
    var v = plain[s][TYPES.indexOf(t)];
    return s === 'let' ? (100 + v) * (1 + turret.let / 100) - 100 : v;
  });

  var cityNet = net({ city: own.city, pet: LeadEngine.blank() }, { city: foe.city, pet: LeadEngine.blank() });
  var petNet = net({ city: LeadEngine.blank(), pet: own.pet }, { city: LeadEngine.blank(), pet: foe.pet });
  var debuff = net({ city: LeadEngine.blank(), pet: LeadEngine.blank() }, foe);
  var unknown = [];
  if (ov.missing.length) unknown.push('overview');
  if (!town.known) unknown.push('town-tg');
  (delta.unknown || []).forEach(function (u) { if (unknown.indexOf(u) < 0) unknown.push(u); });

  return {
    role: role, gen: gen, view: p.view,
    lineup: { inf: { key: seats.inf.key, auto: seats.inf.auto }, cav: { key: seats.cav.key, auto: seats.cav.auto }, arc: { key: seats.arc.key, auto: seats.arc.auto } },
    overview: overview, base: base, report: report, sheet: sheet,
    copies: copies,
    layers: {
      widget: row(function (s) { return widgetPct[s][0]; }),
      city: cityNet, pet: petNet, turret: row(function (s) { return s === 'let' ? turret.let : 0; }),
      appointments: appt
    },
    // The opponent's debuff in each stat (its two layers together), negative or 0.
    debuffs: debuff,
    debuffed: row(function (s) { return debuff[s] < 0; }),
    incoming: incomingActive(foe, none),
    missing: ov.missing.slice(), unknown: unknown, town: town
  };
}

function incomingActive(foe, none) { return JSON.stringify(foe) !== JSON.stringify(none); }

// The account now and with a calculator's plan, through the same stack, and what the
// opponent's debuffs cost the figures shown. delta may be null: then after is null and
// the changes are all 0.
function project(account, prefs, data, delta) {
  var before = evaluate(account, prefs, data, null);
  var active = delta && (!isEmpty(delta.additive) || !isEmpty(delta.overviewAdditive) || Object.keys(delta.overrides || {}).length);
  var after = active ? evaluate(account, prefs, data, delta) : null;
  var shown = after || before;
  var calm = Object.assign({}, settings(prefs), { incoming: null });
  var undebuffed = evaluate(account, calm, data, active ? delta : null);
  return {
    before: before, after: after, shown: shown,
    delta: { report: diff(shown.report, before.report), overview: diff(shown.overview, before.overview) },
    debuffDelta: diff(shown.report, undebuffed.report)
  };
}

// ── Plans from other calculators, as additive grids ──

// Island attribute ids 10101–10116: attack, defence, lethality, health for infantry,
// cavalry, archers, then the Squads' row (all types). js/island-buffs.json, js/mystic-plan.mjs.
var ISLAND_STATS = ['atk', 'def', 'let', 'hea'], ISLAND_TYPES = ['inf', 'cav', 'arc', 'all'];
function islandCell(id) {
  var n = (id | 0) - 10101;
  if (n < 0 || n > 15) return null;
  return { type: ISLAND_TYPES[Math.floor(n / 4)], stat: ISLAND_STATS[n % 4] };
}
// A draft Island layout against the saved buffs. draft is islandBuffSources's Map (or an
// object) of id → { points }, saved the ledger's islandBuffs().buffs (id → %), scale
// js/island-buff-sources.json's points per 1%. null when the draft cannot be totalled.
function fromIslandDiff(draft, saved, scale) {
  if (!draft) return null;
  scale = num(scale) || 100;
  var out = {}, ids = {};
  var get = function (id) { var v = draft instanceof Map ? draft.get(Number(id)) || draft.get(String(id)) : draft[id]; return v ? num(typeof v === 'object' ? v.points : v) / scale : 0; };
  (draft instanceof Map ? Array.from(draft.keys()) : Object.keys(draft)).forEach(function (id) { ids[id] = true; });
  Object.keys(saved || {}).forEach(function (id) { ids[id] = true; });
  Object.keys(ids).forEach(function (id) {
    var cell = islandCell(id);
    if (!cell) return;
    var change = get(id) - num(saved && saved[id]);
    if (!change) return;
    out[cell.type] = out[cell.type] || {};
    out[cell.type][cell.stat] = num(out[cell.type][cell.stat]) + change;
  });
  return out;
}

// A research plan's gains (js/research-spend.mjs plan().gains: stat label → { value, percent }).
var RESEARCH_TYPES = { Infantry: 'inf', Cavalry: 'cav', Archer: 'arc', "Squads'": 'all' };
var RESEARCH_STATS = { Attack: 'atk', Lethality: 'let', Defense: 'def', Health: 'hea' };
function fromResearchGains(gains) {
  var out = {};
  Object.keys(gains || {}).forEach(function (label) {
    var m = /^(Infantry|Cavalry|Archer|Squads') (Attack|Lethality|Defense|Health)$/.exec(label), g = gains[label];
    if (!m || !g || g.percent === false) return;
    var t = RESEARCH_TYPES[m[1]], s = RESEARCH_STATS[m[2]];
    out[t] = out[t] || {};
    out[t][s] = num(out[t][s]) + num(g.value);
  });
  return out;
}


// ── The data the engine needs, cut from the site's _data files ──
// heroes: _data/heroes.json, combat: _data/combat.json, pets: _data/pets.json,
// megafauna: _data/megafauna.json. The widget's bundle carries this and nothing more:
// the lead finder's shape (js/lead-data.liquid) without hero skills or the stock opponents.
function slimData(site) {
  var heroes = {}, combat = site.combat, megafauna = site.megafauna;
  site.heroes.heroes.forEach(function (h) { heroes[h.key] = { name: h.name, type: h.type, generation: h.generation, ceiling: h.ceiling }; });
  return {
    curve: site.heroes.curve, heroes: heroes,
    widgets: combat.widgets, widgetSkill: combat.widgetSkill,
    pets: combat.layers.pet.map(function (layer) {
      var pet = site.pets.pets.filter(function (p) { return p.id === layer.pet; })[0];
      return { id: layer.pet, name: pet.name, stat: layer.stat, side: layer.side, generation: pet.generation, maxLevel: pet.maxLevel, values: pet.skill.ladder[pet.skill.ladder.length - 1].values.map(parseFloat) };
    }),
    megafauna: { generations: megafauna.generations, overview: megafauna.overview },
    appointments: combat.appointments, turret: combat.layers.turret
  };
}

export { slimData, TYPES, STATS, LONG, ROLES, WIDGET_ROLE, addGrid, diff, autoLineup, asLineup, seat, appointmentsLayer,
  turretLayer, incomingLayer, ownLayers, fromStore, evaluate, project, islandCell, fromIslandDiff, fromResearchGains };

// The same exports as one object: what require() returns to the CommonJS checks.
const api = { slimData, TYPES, STATS, LONG, ROLES, WIDGET_ROLE, addGrid, diff, autoLineup, asLineup, seat, appointmentsLayer,
  turretLayer, incomingLayer, ownLayers, fromStore, evaluate, project, islandCell, fromIslandDiff, fromResearchGains };
export { api as default, api as 'module.exports' };
