/* Research spend: which research your speedups, resources, gold and Truegold Dust buy the most
   combat for, and what the general speedups put into research cost in KvK points against troops.

   Value. The battle model (js/battle-engine.mjs, MATHS.md) multiplies the stats in pairs:
     a troop's attack strength  = base × (1 + attack%) × (1 + lethality%)
     a troop's staying power    = base × (1 + defense%) × (1 + health%)
   so a research level that adds x% to a stat whose total (Bonus Overview, Squads' row included) is
   T% raises that product by x / (100 + T): the same +1% is worth more on the lower stat of a pair,
   and less as the stat grows. Each troop's two products are weighted by the hero and governor gear
   priority profiles (js/hero-gear-engine.mjs PROFILES, per troop [lethality, health]: attack counts
   with lethality and defense with health), so the three pages agree on what a troop is worth.
   A step's gain is the weighted sum of those rises; with no Bonus Overview recorded every stat
   counts from 0%, which only ranks them by the profile and is said so.

   Economy and growth research, march size and the T11 unlocks are not combat stats in that sense:
   they are left out of the score (gain 0) and listed, never ranked by a guess.

   The plan. Research is bought one step at a time, the step (with any research it needs first,
   which the game requires before it can start) that gives the most gain per minute of research
   time at your research speed, while the minutes, resources, gold, Truegold Dust and the Academy
   and War Academy levels allow. Resources come from what the city holds and the packs in the
   backpack, then supply chests at their average (a random resource, so a quarter of each), then
   custom chests opened for the resource that is short, the smallest first. A balance not recorded
   does not limit the plan and is listed, so a plan is never cut short by a blank.

   KvK. On KvK prep every minute of speedup used on research scores 30 points on days 1 and 5
   (_data/event_rules.json), and every Truegold Dust 1,000. A general minute could instead train
   troops on day 4, scoring the tier's points per troop at your training speed with the KvK buff
   (js/troop-spend.mjs). The difference is what each general minute put into research gives up. */
import R from './research-plan.mjs';
import Gear from './hero-gear-engine.mjs';
import Troops from './troop-spend.mjs';
import rules from '../_data/event_rules.json' with { type: 'json' };

var TROOPS = { Infantry: 'inf', Cavalry: 'cav', Archer: 'arc' };
var PAIRS = { attack: 0, lethality: 0, defense: 1, health: 1 };
var RAW = ['bread', 'wood', 'stone', 'iron'];
// A custom chest's choice, by level: Lv.1 gives 10K bread or wood, 2K stone or 500 iron; x10 a level.
var CUSTOM = { bread: 10000, wood: 10000, stone: 2000, iron: 500 };
var SUPPLY = { '1k': 1000, '10k': 10000, '100k': 100000 };

// The combat stat a research gives: { troops: ['arc'] or all three, kind: 'attack' … } or null.
function combat(tech) {
  if (!tech.percent || tech.unlock) return null;
  var m = /^(Infantry|Cavalry|Archer|Squads') (Attack|Lethality|Defense|Health)$/.exec(tech.stat);
  if (!m) return null;
  return { troops: m[1] === "Squads'" ? ['inf', 'cav', 'arc'] : [TROOPS[m[1]]], kind: m[2].toLowerCase() };
}
// Bonus Overview totals (%), per troop and stat, Squads' row added; null where not recorded.
function totals(overview) {
  var out = {};
  ['inf', 'cav', 'arc'].forEach(function (t) {
    out[t] = {};
    Object.keys(PAIRS).forEach(function (k) {
      var own = overview && overview[t] && typeof overview[t][k] === 'number' ? overview[t][k] : null, squads = overview && overview.squads && typeof overview.squads[k] === 'number' ? overview.squads[k] : 0;
      out[t][k] = own === null ? null : own + squads;
    });
  });
  return out;
}
// The gain of raising `tech` from `from` to `to`, against the running totals (which it then raises).
function gain(tech, from, to, weights, running, apply) {
  var c = combat(tech);
  if (!c || to <= from) return 0;
  var add = (R.valueAt(tech, to) - R.valueAt(tech, from)) / 100, sum = 0;
  c.troops.forEach(function (t) {
    var w = weights[t] ? weights[t][PAIRS[c.kind]] || 0 : 0, total = running[t][c.kind] || 0;
    sum += w * add / (100 + total);
    if (apply) running[t][c.kind] = total + add;
  });
  return sum;
}

function balance(have, id) { var v = have ? have[id] : undefined; return typeof v === 'number' && v >= 0 ? v : null; }

/* The bag the plan pays from. have: inventory balances by id (null or missing = not recorded). */
function purse(have) {
  var out = { pool: {}, chests: { 1: 0, 2: 0, 3: 0 }, unknown: [], opened: { 1: 0, 2: 0, 3: 0 } };
  RAW.concat(['gold']).forEach(function (r) {
    // A resource is the game's In Stock: the city's and the packs' together (pack-bread is only its packs' part).
    var stock = balance(have, r);
    if (stock === null) { out.pool[r] = Infinity; out.unknown.push(r); return; }
    out.pool[r] = stock;
  });
  Object.keys(SUPPLY).forEach(function (size) {
    var n = balance(have, 'chest-supply-' + size);
    if (n) RAW.forEach(function (r) { out.pool[r] += n * SUPPLY[size] / 4; });
  });
  [1, 2, 3].forEach(function (lv) { out.chests[lv] = balance(have, 'chest-custom-' + lv) || 0; });
  var dust = balance(have, 'truegold-dust'), tempered = balance(have, 'tempered-truegold');
  out.pool['truegold-dust'] = dust === null ? Infinity : dust; if (dust === null) out.unknown.push('truegold-dust');
  out.pool['tempered-truegold'] = tempered === null ? Infinity : tempered; if (tempered === null) out.unknown.push('tempered-truegold');
  return out;
}
function copyPurse(p) { return { pool: Object.assign({}, p.pool), chests: Object.assign({}, p.chests), unknown: p.unknown, opened: Object.assign({}, p.opened) }; }
// Pay a cost (R.RESOURCES order) from the purse, opening custom chests for a short resource; false if it cannot.
function pay(p, cost) {
  for (var i = 0; i < R.RESOURCES.length; i++) {
    var r = R.RESOURCES[i], need = cost[i];
    if (!need) continue;
    if (p.pool[r] >= need) { p.pool[r] -= need; continue; }
    if (!CUSTOM[r]) return false;
    for (var lv = 1; lv <= 3 && p.pool[r] < need; lv++) {
      var each = CUSTOM[r] * Math.pow(10, lv - 1), open = Math.min(p.chests[lv], Math.ceil((need - p.pool[r]) / each));
      p.chests[lv] -= open; p.opened[lv] += open; p.pool[r] += open * each;
    }
    if (p.pool[r] < need) return false;
    p.pool[r] -= need;
  }
  return true;
}

function buildingOk(tech, at, buildings) {
  var tree = R.TREES.find(function (t) { return t.id === tech.tree; }), have = buildings ? buildings[tree.building] : null;
  if (have === undefined || have === null || R.rank(have) === null) return true;
  return R.rank(have) >= R.rank(tech.levels[at].building);
}

/* The steps one research level takes from `levels`: the research it needs first (at the least
   level each needs) and the level itself; null if a building level is short. */
function bundle(key, levels, buildings) {
  var tech = R.find(key), at = levels[key] || 0;
  if (tech.levels[at].after.every(function (n) { return (levels[n[0]] || 0) >= n[1]; })) return buildingOk(tech, at, buildings) ? [[key, at]] : null;
  var needs = R.implied(key, at + 1, levels), steps = [];
  var keys = Object.keys(needs);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i], other = R.find(k);
    for (var l = levels[k] || 0; l < needs[k]; l++) { if (!buildingOk(other, l, buildings)) return null; steps.push([k, l]); }
  }
  if (!buildingOk(tech, at, buildings)) return null;
  steps.push([key, at]);
  // In the order the game allows: each step once everything it names stands high enough.
  var have = {}, out = [];
  steps.forEach(function (s) { if (!Object.hasOwn(have, s[0])) have[s[0]] = levels[s[0]] || 0; });
  var lv = function (k) { return Object.hasOwn(have, k) ? have[k] : levels[k] || 0; };
  while (steps.length) {
    var i = steps.findIndex(function (s) { return have[s[0]] === s[1] && R.find(s[0]).levels[s[1]].after.every(function (n) { return lv(n[0]) >= n[1]; }); });
    if (i < 0) return null;
    var s = steps.splice(i, 1)[0];
    out.push(s); have[s[0]] = s[1] + 1;
  }
  return out;
}

/* The plan.
   input: { levels, buildings, speed, minutes, have, overview, weights, maxSteps }
   - levels: research.levels; an unread research counts from level 0 and is listed.
   - minutes: the speedup minutes the plan may spend (research plus the general ones you give it).
   - weights: a priority profile, per troop [lethality, health].
   Returns { steps: [{ key, from, to, seconds, cost, gain }], minutes, cost, gains, opened, unknown, unread, left, skipped }. */
function plan(input) {
  var levels = {}, unread = [], weights = input.weights || Gear.PROFILES.bear, speed = input.speed || 0;
  R.TECHS.forEach(function (t) { var lv = R.level(input.levels, t.key); if (lv === null) unread.push(t.key); levels[t.key] = lv === null ? 0 : Math.min(lv, t.max); });
  var running = totals(input.overview), overviewKnown = true;
  ['inf', 'cav', 'arc'].forEach(function (t) { Object.keys(PAIRS).forEach(function (k) { if (running[t][k] === null) { overviewKnown = false; running[t][k] = 0; } }); });
  var money = purse(input.have), budget = Math.max(0, input.minutes || 0) * 60, used = 0, steps = [], cost = R.RESOURCES.map(function () { return 0; });
  var candidates = R.TECHS.filter(function (t) { return combat(t); });
  // Each candidate's path, kept until a research on it moves.
  var paths = {};
  for (var guard = 0; guard < (input.maxSteps || 3000); guard++) {
    var best = null;
    candidates.forEach(function (t) {
      if (levels[t.key] >= t.max) return;
      if (!Object.hasOwn(paths, t.key)) paths[t.key] = bundle(t.key, levels, input.buildings);
      var path = paths[t.key];
      if (!path) return;
      var secs = 0, g = 0, trial = { inf: Object.assign({}, running.inf), cav: Object.assign({}, running.cav), arc: Object.assign({}, running.arc) }, sum = R.RESOURCES.map(function () { return 0; });
      path.forEach(function (s) { var tech = R.find(s[0]), step = tech.levels[s[1]]; secs += R.seconds(step.seconds, speed); g += gain(tech, s[1], s[1] + 1, weights, trial, true); step.cost.forEach(function (n, i) { sum[i] += n; }); });
      if (!(g > 0) || used + secs > budget) return;
      var ratio = g / secs;
      if (!best || ratio > best.ratio) best = { path: path, secs: secs, gain: g, cost: sum, ratio: ratio };
    });
    if (!best) break;
    var wallet = copyPurse(money);
    if (!pay(wallet, best.cost)) { candidates = candidates.filter(function (t) { return t.key !== best.path[best.path.length - 1][0]; }); continue; }
    money = wallet; used += best.secs;
    var moved = {};
    best.path.forEach(function (s) { moved[s[0]] = true; });
    Object.keys(paths).forEach(function (k) { var p = paths[k]; if (moved[k] || !p || p.some(function (s) { return moved[s[0]]; })) delete paths[k]; });
    best.path.forEach(function (s) {
      var tech = R.find(s[0]), step = tech.levels[s[1]], last = steps[steps.length - 1], g = gain(tech, s[1], s[1] + 1, weights, running, true), secs = R.seconds(step.seconds, speed);
      step.cost.forEach(function (n, i) { cost[i] += n; });
      levels[s[0]] = s[1] + 1;
      if (last && last.key === s[0] && last.to === s[1]) { last.to += 1; last.seconds += secs; last.gain += g; step.cost.forEach(function (n, i) { last.cost[i] += n; }); }
      else steps.push({ key: s[0], from: s[1], to: s[1] + 1, seconds: secs, cost: step.cost.slice(), gain: g });
    });
  }
  // What the plan adds, stat by stat, as the game shows it.
  var gains = {};
  steps.forEach(function (s) {
    var tech = R.find(s.key), add = R.shown(tech, R.valueAt(tech, s.to) - R.valueAt(tech, s.from));
    if (!combat(tech) || !add) return;
    gains[tech.stat] = gains[tech.stat] || { value: 0, percent: tech.percent };
    gains[tech.stat].value += add;
  });
  var left = {};
  Object.keys(money.pool).forEach(function (r) { left[r] = money.pool[r] === Infinity ? null : money.pool[r]; });
  return { steps: steps, seconds: used, minutes: Math.ceil(used / 60), budget: budget / 60, cost: cost, gains: gains, opened: money.opened, chestsLeft: money.chests, unknown: money.unknown, unread: unread, overviewKnown: overviewKnown, left: left };
}

/* KvK prep points for the research a plan buys, and for troops trained with the same general
   minutes instead. snapshot: the shared save (for training facts and plans). */
function kvk(result, generalMinutes, snapshot) {
  var minutesRate = 0, dustRate = 0;
  (rules.events.prep || []).forEach(function (day) {
    (day.rows || day.tasks || []).forEach(function (row) {
      if (row.scoring && row.scoring.type === 'speedup' && row.scoring.kinds.indexOf('research') >= 0) minutesRate = Math.max(minutesRate, row.scoring.rate);
      (row.items || []).forEach(function (item) { if (item.id === 'truegold-dust') dustRate = Math.max(dustRate, item.rate); });
    });
  });
  var dust = result.cost[R.RESOURCES.indexOf('truegold-dust')] || 0;
  var research = result.minutes * minutesRate + dust * dustRate;
  // A general minute on troop day: the best camp's points per minute at its tier and the KvK training speed.
  var facts = (snapshot && snapshot.training && snapshot.training.facts) || {}, plans = snapshot && snapshot.preferences && snapshot.preferences.training;
  var speed = Troops.speeds(facts, plans, 'prep').day, perMinute = null, tier = null;
  if (speed !== null) {
    ['inf', 'cav', 'arc'].forEach(function (camp) {
      var t = facts[camp], row = t && Troops.TIERS[t];
      if (!row || !row.points || !row.points.kvk) return;
      var rate = row.points.kvk * 60 / Troops.seconds(t, speed);
      if (perMinute === null || rate > perMinute) { perMinute = rate; tier = t; }
    });
  }
  var general = Math.min(generalMinutes || 0, result.minutes);
  return { minuteRate: minutesRate, dustRate: dustRate, research: research, troopRate: perMinute, troopTier: tier, trainingSpeed: speed,
    forgone: perMinute === null ? null : Math.max(0, general * (perMinute - minutesRate)) };
}

/* What a goal still needs beyond your bag: the cost paid as a plan pays it (city and packs, supply
   chests at their average, custom chests for what is short), and what is left unpaid per resource.
   A balance not recorded is listed, not counted as short. */
function cover(cost, have) {
  var p = purse(have), short = {};
  R.RESOURCES.forEach(function (r, i) {
    var need = cost[i];
    if (!need) return;
    var one = R.RESOURCES.map(function (x, j) { return j === i ? need : 0; });
    if (pay(p, one)) return;
    // Pay what there is; the rest is short.
    var each = CUSTOM[r] || 0;
    for (var lv = 1; lv <= 3 && each; lv++) { p.pool[r] += p.chests[lv] * each * Math.pow(10, lv - 1); p.opened[lv] += p.chests[lv]; p.chests[lv] = 0; }
    short[r] = need - p.pool[r]; p.pool[r] = 0;
  });
  return { short: short, opened: p.opened, unknown: p.unknown.filter(function (r) { return cost[R.RESOURCES.indexOf(r)] > 0; }) };
}

/* One research to a level as a goal: every level it and the research it needs still take from
   `levels` (unread counts from 0), with their base seconds, the time at your speed, the cost and
   the building levels they wait on that you are below. */
function goal(key, level, levels, buildings, speed) {
  var tech = R.find(key), at = Math.min(level, tech.max), have = function (k) { return R.level(levels, k) || 0; };
  var target = Object.assign({}, R.implied(key, at, levels)), steps = [], cost = R.RESOURCES.map(function () { return 0; }), seconds = 0, waits = {};
  target[key] = Math.max(at, have(key));
  Object.keys(target).forEach(function (k) {
    var t = R.find(k), from = have(k);
    if (target[k] <= from) return;
    for (var l = from; l < target[k]; l++) {
      var step = t.levels[l], tree = R.TREES.find(function (x) { return x.id === t.tree; }), built = buildings ? buildings[tree.building] : null;
      step.cost.forEach(function (n, i) { cost[i] += n; });
      seconds += R.seconds(step.seconds, speed);
      if (built !== null && built !== undefined && R.rank(built) !== null && R.rank(built) < R.rank(step.building) && !(waits[tree.building] && R.rank(waits[tree.building]) >= R.rank(step.building))) waits[tree.building] = step.building;
    }
    steps.push({ key: k, from: from, to: target[k] });
  });
  return { steps: steps, cost: cost, seconds: seconds, levels: steps.reduce(function (n, s) { return n + s.to - s.from; }, 0), waits: waits };
}

const api = { cover: cover, goal: goal, combat: combat, totals: totals, gain: gain, purse: purse, pay: pay, plan: plan, kvk: kvk, CUSTOM: CUSTOM, SUPPLY: SUPPLY };
export { cover, goal, combat, totals, gain, purse, pay, plan, kvk, CUSTOM, SUPPLY };
export { api as default, api as 'module.exports' };
