/* Pure governor gear and charm arithmetic. Levels are indices: 0 is nothing yet,
   index n is the nth row of the sourced table, and each row's cost buys that step. */
import data from '../_data/governor.json' with { type: 'json' };
import rules from './event-rules.mjs';

var KINDS = { gear: data.gear.pieces, charms: data.charms.slots };
function spec(kind) { if (!Object.hasOwn(KINDS, kind)) throw new Error('Unsupported governor kind'); return data[kind]; }
function max(kind) { return spec(kind).levels.length; }
function row(kind, index) { return index > 0 ? spec(kind).levels[index - 1] : null; }
function level(kind, index) {
  if (!Number.isInteger(index) || index < 0 || index > max(kind)) throw new Error('Unsupported governor level');
  return index;
}
function items(kind) { return KINDS[kind]; }
function stat(kind, index) { var entry = row(kind, level(kind, index)); return entry ? entry.stat : 0; }
function score(kind, index) { var entry = row(kind, level(kind, index)); return entry ? entry.score : 0; }
function verified(kind, index) { var entry = row(kind, index); return !entry || entry.sources.length >= 2; }
function zero(kind) { var bag = {}; spec(kind).materials.forEach(function (id) { bag[id] = 0; }); return bag; }
function add(total, cost) { Object.keys(cost).forEach(function (id) { total[id] += cost[id]; }); return total; }
// Materials for every step after `from` up to and including `to`.
function cost(kind, from, to) {
  level(kind, from); level(kind, to);
  var total = zero(kind);
  for (var i = from + 1; i <= to; i++) add(total, row(kind, i).cost);
  return total;
}
function current(kind, state, id) { var value = state && Object.hasOwn(state, id) ? state[id] : null; return value === null ? null : level(kind, value); }
// Totals to bring every known item up to `target`. Unknown items are listed, never assumed to be at zero.
function toTarget(kind, state, target, bag, options) {
  level(kind, target);
  var troop = options && options.troop && options.troop !== 'all' ? options.troop : null;
  var total = zero(kind), unknown = [], unverified = false, steps = 0, scoreGain = 0, scoreKnown = true, levels = {};
  items(kind).forEach(function (item) {
    var from = current(kind, state, item.id);
    levels[item.id] = from;
    if (troop && item.troop !== troop) return;
    if (from === null) { unknown.push(item.id); return; }
    if (from >= target) return;
    levels[item.id] = target;
    add(total, cost(kind, from, target)); steps += target - from;
    for (var i = from + 1; i <= target; i++) if (!verified(kind, i)) unverified = true;
    if (score(kind, target) === null || (from && score(kind, from) === null)) scoreKnown = false; else scoreGain += score(kind, target) - score(kind, from);
  });
  var missing = zero(kind);
  Object.keys(total).forEach(function (id) { var have = bag && Number.isSafeInteger(bag[id]) ? bag[id] : null; missing[id] = have === null ? null : Math.max(0, total[id] - have); });
  return { kind: kind, target: target, troop: troop || 'all', cost: total, missing: missing, steps: steps, levels: levels, unknown: unknown, unverified: unverified, score: scoreKnown ? scoreGain : null };
}
function affordable(price, bag) { return Object.keys(price).every(function (id) { return price[id] <= bag[id]; }); }
/* Troop weights multiply each step's stat gain by its troop. The presets are Hero gear's
   priority profiles, in its order: each gives a troop [lethality, health], and since every
   governor piece and charm gives its two stats at the same percentage, the troop's weight
   here is their sum (Bear first is 2.2:1.6:4.2). "custom" is the player's own weights
   ("1:1:3", infantry : cavalry : archers, 0 to 10 in tenths) and "score" ranks by governor
   score instead. A troop at 0 never moves. Older saves and links keep working: a goal of
   score reads as the score profile, and the retired "even" and "defence" as custom weights
   they used to mean. */
var ORDER = ['bear', 'growth', 'combat', 'gen4', 'garrison', 'equal'];
var PROFILES = {};
ORDER.forEach(function (name) {
  var pair = data.profiles[name];
  PROFILES[name] = {};
  ['inf', 'cav', 'arc'].forEach(function (troop) { PROFILES[name][troop] = Math.round((pair[troop][0] + pair[troop][1]) * 10) / 10; });
});
var RETIRED = { even: '1:1:1', defence: '1:0.5:0.7' }, WEIGHT = '(?:10|\\d(?:\\.\\d)?)';
var WEIGHTS = new RegExp('^' + WEIGHT + ':' + WEIGHT + ':' + WEIGHT + '$');
function profileOf(options) {
  var name = options.profile || (options.goal === 'score' ? 'score' : 'bear');
  if (Object.hasOwn(RETIRED, name)) return 'custom';
  if (name !== 'score' && name !== 'custom' && !Object.hasOwn(PROFILES, name)) throw new Error('Unsupported governor profile');
  return name;
}
function parseWeights(text) {
  if (typeof text !== 'string' || !WEIGHTS.test(text)) return null;
  var parts = text.split(':').map(Number);
  return { inf: parts[0], cav: parts[1], arc: parts[2] };
}
// The weights a profile plays by: the preset's own, or the custom ones (1:1:1 until set).
function weightsOf(options) {
  options = options || {};
  var profile = profileOf(options);
  if (profile === 'score') return null;
  if (profile === 'custom') return parseWeights(options.weights) || parseWeights(RETIRED[options.profile] || RETIRED.even);
  return Object.assign({}, PROFILES[profile]);
}
/* Greedy, explainable plan: at each step take the affordable next level with the most
   value for the share of the starting bag it uses. Value is the stat gain weighted by the
   profile's troop weights, or the governor score gain for the score profile. Ties go to
   the heavier troop, then the lower level, then table order, never to table order alone. */
function plan(kind, state, bag, options) {
  options = options || {};
  var profile = profileOf(options), goal = profile === 'score' ? 'score' : 'stats', weights = weightsOf(options) || { inf: 1, cav: 1, arc: 1 };
  var focus = options.focus || 'all', limit = options.limit || 60;
  var left = zero(kind), start = zero(kind), levels = {}, steps = [];
  Object.keys(left).forEach(function (id) {
    var have = bag && Number.isSafeInteger(bag[id]) && bag[id] >= 0 ? bag[id] : 0;
    left[id] = have; start[id] = Math.max(1, have);
  });
  items(kind).forEach(function (item) { levels[item.id] = current(kind, state, item.id); });
  // What the step from `from` to the next level is worth for its share of the starting bag.
  function worth(item, from) {
    var next = row(kind, from + 1), price = next.cost;
    var gain = goal === 'score' ? (next.score === null || (from && row(kind, from).score === null) ? null : next.score - score(kind, from)) : (next.stat - stat(kind, from)) * weights[item.troop];
    if (gain === null) return null;
    var share = Object.keys(price).reduce(function (sum, id) { return sum + price[id] / start[id]; }, 0);
    return { gain: gain, price: price, value: gain / Math.max(share, 1e-9) };
  }
  while (steps.length < limit) {
    var best = null;
    items(kind).forEach(function (item, order) {
      var from = levels[item.id];
      if (from === null || from >= max(kind) || focus !== 'all' && item.troop !== focus) return;
      var price = row(kind, from + 1).cost;
      if (!affordable(price, left)) return;
      var w = worth(item, from);
      if (!w || w.gain <= 0) return;
      var gain = w.gain, value = w.value, weight = weights[item.troop];
      if (!best || value > best.value + 1e-12 || Math.abs(value - best.value) <= 1e-12 && (weight > best.weight || weight === best.weight && (from < best.from || from === best.from && order < best.order))) best = { item: item, from: from, value: value, gain: gain, price: price, order: order, weight: weight };
    });
    if (!best) break;
    Object.keys(best.price).forEach(function (id) { left[id] -= best.price[id]; });
    levels[best.item.id] = best.from + 1;
    var scoreGain = row(kind, best.from + 1).score === null || (best.from && row(kind, best.from).score === null) ? null : score(kind, best.from + 1) - score(kind, best.from);
    steps.push({ id: best.item.id, troop: best.item.troop, from: best.from, to: best.from + 1, cost: best.price, stat: stat(kind, best.from + 1) - stat(kind, best.from), score: scoreGain, value: best.value, before: best.from ? (worth(best.item, best.from - 1) || { value: null }).value : null, verified: verified(kind, best.from + 1) });
  }
  var scoreTotal = steps.every(function (step) { return step.score !== null; }) ? steps.reduce(function (sum, step) { return sum + step.score; }, 0) : null;
  var spent = zero(kind); steps.forEach(function (step) { add(spent, step.cost); });
  return { kind: kind, goal: goal, profile: profile, focus: focus, steps: steps, levels: levels, spent: spent, left: left, score: scoreTotal, truncated: steps.length >= limit };
}
/* Cost to reach: each item with a goal goes to it, and the planner spends up to `scale`
   times the bag (twice by default) on the rest, less what the goals cost. A power spike
   is a planned step worth at least a tenth more for its materials than the level before
   it on the same item, by the value the planner ranks with; `spikes` lists the items that
   take one. */
function reach(kind, state, bag, goals, options) {
  options = options || {};
  var scale = options.scale || 2, levels = {}, free = {}, pinned = zero(kind), pinSteps = 0, pinScore = 0, pinUnverified = false, route = [];
  items(kind).forEach(function (item) {
    var from = current(kind, state, item.id), goal = goals && Object.hasOwn(goals, item.id) && goals[item.id] !== null ? level(kind, goals[item.id]) : null;
    levels[item.id] = from;
    free[item.id] = goal === null ? from : null;
    if (from === null || goal === null || goal <= from) return;
    levels[item.id] = goal;
    add(pinned, cost(kind, from, goal)); pinSteps += goal - from;
    for (var g = from; g < goal; g++) route.push({ id: item.id, from: g, to: g + 1, cost: cost(kind, g, g + 1) });
    for (var i = from + 1; i <= goal; i++) if (!verified(kind, i)) pinUnverified = true;
    pinScore = pinScore === null || score(kind, goal) === null || (from && score(kind, from) === null) ? null : pinScore + score(kind, goal) - score(kind, from);
  });
  var budget = {};
  Object.keys(pinned).forEach(function (id) { var have = bag && Number.isSafeInteger(bag[id]) && bag[id] >= 0 ? bag[id] : 0; budget[id] = Math.max(0, Math.floor(have * scale) - pinned[id]); });
  var planned = plan(kind, free, budget, { profile: options.profile, weights: options.weights, limit: 5000 });
  Object.keys(planned.levels).forEach(function (id) { if (free[id] !== null) levels[id] = planned.levels[id]; });
  planned.steps.forEach(function (step) { route.push({ id: step.id, from: step.from, to: step.to, cost: step.cost }); });
  var spikes = [];
  planned.steps.forEach(function (step) { if (step.before !== null && step.before > 0 && step.value >= 1.1 * step.before && spikes.indexOf(step.id) < 0) spikes.push(step.id); });
  return {
    kind: kind, levels: levels, cost: add(Object.assign({}, pinned), planned.spent), steps: pinSteps + planned.steps.length, spikes: spikes, route: route,
    score: pinScore === null || planned.score === null ? null : pinScore + planned.score,
    unverified: pinUnverified || planned.steps.some(function (step) { return !step.verified; })
  };
}
/* How far along a route (reach's `route`: the goals first, then the planner's steps in
   order) the bag of each material pays: `paid` steps of `of` before that material runs
   out. The material that runs out first is the one to collect; one that pays the whole
   way is already gathered for the route. */
function lasts(kind, route, bag) {
  var out = {};
  spec(kind).materials.forEach(function (id) {
    var have = bag && Number.isSafeInteger(bag[id]) && bag[id] >= 0 ? bag[id] : 0, used = 0, paid = 0;
    for (var i = 0; i < route.length; i++) { used += route[i].cost[id] || 0; if (used > have) break; paid += 1; }
    out[id] = { paid: paid, of: route.length };
  });
  return out;
}
/* Harvest Custom Chests: each opens as one reward of the player's choice (data.chest). The
   planner never picks the speedups. chestSplit finds how many chests to open as each
   material so that the bag plus what they give buys the most value with `plan` (the stat
   gain weighted by the troop profile, or the governor score), and opens no more than that
   needs. Gear and charms are planned apart, so each half of a split is valued once and
   remembered. A coarse grid is refined by moving and dropping smaller groups of chests, as
   Hero gear's Gear Boost Custom Chests are. */
var CHEST_OPTIONS = Object.keys(data.chest.rewards);
// What a bag holds: the five materials, then the chests.
var BAG_IDS = data.materials.map(function (m) { return m.id; }).concat(data.chest.id);
function chestRewards(split) {
  var out = {};
  CHEST_OPTIONS.forEach(function (id) { out[id] = (split && split[id] || 0) * data.chest.rewards[id]; });
  return out;
}
function withChests(bag, split) {
  var out = {}, add = chestRewards(split);
  data.materials.forEach(function (m) { var have = bag && Number.isSafeInteger(bag[m.id]) && bag[m.id] >= 0 ? bag[m.id] : 0; out[m.id] = have + (add[m.id] || 0); });
  return out;
}
function planValue(planned, weights) {
  return planned.steps.reduce(function (sum, step) { return sum + (planned.goal === 'score' ? step.score || 0 : step.stat * weights[step.troop]); }, 0);
}
function chestSplit(state, bag, chests, options) {
  options = options || {};
  var n = Number.isSafeInteger(chests) && chests > 0 ? Math.min(chests, 1e4) : 0, weights = weightsOf(options) || { inf: 1, cav: 1, arc: 1 };
  var memo = { gear: {}, charms: {} };
  function half(kind, split) {
    var key = spec(kind).materials.map(function (id) { return split[id]; }).join(',');
    if (memo[kind][key] === undefined) memo[kind][key] = planValue(plan(kind, state[kind], withChests(bag, split), { profile: options.profile, weights: options.weights, limit: 2000 }), weights);
    return memo[kind][key];
  }
  function value(split) { return half('gear', split) + half('charms', split); }
  function used(split) { return CHEST_OPTIONS.reduce(function (sum, id) { return sum + split[id]; }, 0); }
  function empty() { var out = {}; CHEST_OPTIONS.forEach(function (id) { out[id] = 0; }); return out; }
  function better(a, b) {
    var va = value(a), vb = value(b), tol = 1e-9 * Math.max(1, Math.abs(vb));
    if (va > vb + tol) return true;
    if (va < vb - tol) return false;
    return used(a) < used(b);
  }
  var none = empty(), base = value(none), best = none;
  if (n > 0) {
    var step = Math.max(1, Math.ceil(n / 6));
    (function grid(i, left, split) {
      if (i === CHEST_OPTIONS.length) { if (better(split, best)) best = Object.assign({}, split); return; }
      for (var k = 0; k <= left; k += step) { split[CHEST_OPTIONS[i]] = k; grid(i + 1, left - k, split); }
      split[CHEST_OPTIONS[i]] = 0;
    })(0, n, empty());
    for (; step >= 1; step = Math.floor(step / 2)) {
      for (var moved = true, rounds = 0; moved && rounds < 60; rounds++) {
        moved = false;
        var tries = [];
        CHEST_OPTIONS.forEach(function (from) {
          if (best[from] < step) return;
          var drop = Object.assign({}, best); drop[from] -= step; tries.push(drop);
          CHEST_OPTIONS.forEach(function (to) { if (to !== from) { var move = Object.assign({}, best); move[from] -= step; move[to] += step; tries.push(move); } });
        });
        CHEST_OPTIONS.forEach(function (to) { if (used(best) + step <= n) { var more = Object.assign({}, best); more[to] += step; tries.push(more); } });
        tries.forEach(function (t) { if (better(t, best)) { best = t; moved = true; } });
      }
      if (step === 1) break;
    }
  }
  return { chests: n, split: best, opened: used(best), kept: n - used(best), rewards: chestRewards(best), bag: withChests(bag, best), gain: value(best) - base };
}
/* Cost to reach with chests: open each chest as the material whose shortfall it covers the
   largest share of, until nothing is short or no chest is left. */
function chestCover(need, bag, chests) {
  var n = Number.isSafeInteger(chests) && chests > 0 ? Math.min(chests, 1e4) : 0, split = {}, short = {};
  CHEST_OPTIONS.forEach(function (id) {
    var have = bag && Number.isSafeInteger(bag[id]) && bag[id] >= 0 ? bag[id] : 0;
    split[id] = 0; short[id] = Math.max(0, (need[id] || 0) - have);
  });
  for (var opened = 0; opened < n; opened++) {
    var pick = null, best = 0;
    CHEST_OPTIONS.forEach(function (id) {
      if (!short[id]) return;
      var share = Math.min(short[id], data.chest.rewards[id]) / need[id];
      if (share > best + 1e-12) { best = share; pick = id; }
    });
    if (!pick) break;
    split[pick] += 1; short[pick] = Math.max(0, short[pick] - data.chest.rewards[pick]);
  }
  var used = CHEST_OPTIONS.reduce(function (sum, id) { return sum + split[id]; }, 0);
  return { chests: n, split: split, opened: used, kept: n - used, rewards: chestRewards(split), bag: withChests(bag, split) };
}
// Event days that score governor score gains, with the points a score gain would be worth.
function events(kind, gain) {
  spec(kind);
  var out = [];
  Object.keys(rules.data.events).forEach(function (event) {
    rules.days(event).forEach(function (day) {
      day.rows.forEach(function (entry) {
        var rate = rules.rate(entry);
        if (rules.governorKind(entry) !== kind || rate === null) return;
        out.push({ event: event, day: day.day, rate: rate, points: gain === null || gain === undefined ? null : gain * rate });
      });
    });
  });
  return out;
}
function describe(kind, index) {
  level(kind, index);
  if (!index) return { index: 0 };
  var entry = row(kind, index);
  return kind === 'gear' ? { index: index, tier: entry.tier, grade: entry.grade, stars: entry.stars } : { index: index, level: entry.level };
}
/* A sheet in the address. gov= holds one character per gear piece, then one per charm
   (0-9, a-z, A-Z for the level, "." for not set); bag= the materials in table order joined
   by "." (blank is not counted); p, gt and ct the troop profile and targets when they differ
   from the defaults, w the custom weights as 1_1_3, and g the goals for Cost to reach. A sheet is { gear, charms, bag, prefs }, each keyed by id. */
var DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', BAG_MAX = 1e9;
var NAMES = ORDER.concat('score', 'custom');
/* Cost to reach plans with up to this many times the bag (`reach`'s scale), so 2 is up to
   twice what you hold. */
var BUDGETS = ['1', '1.5', '2', '3', '5'];
var PREFS = { profile: ['p', NAMES.concat(Object.keys(RETIRED))], weights: ['w', 'weights'], gearTarget: ['gt', 'gear'], charmTarget: ['ct', 'charms'], goals: ['g', 'goals'], budget: ['b', BUDGETS] };
/* Goals for Cost to reach, as one string in gov='s form: a level per gear piece then per
   charm, "." where the planner chooses. */
var GOALS = /^[0-9a-zA-Z.]{24}$/;
function readGoals(text) {
  var out = { gear: {}, charms: {} };
  if (typeof text !== 'string' || !GOALS.test(text)) return out;
  var gearCount = items('gear').length;
  for (var i = 0; i < text.length; i++) {
    var kind = i < gearCount ? 'gear' : 'charms', item = items(kind)[i < gearCount ? i : i - gearCount], value = DIGITS.indexOf(text.charAt(i));
    if (text.charAt(i) !== '.' && value >= 0 && value <= max(kind)) out[kind][item.id] = value;
  }
  return out;
}
function writeGoals(goals) {
  var text = ['gear', 'charms'].map(function (kind) {
    return items(kind).map(function (item) { var value = goals && goals[kind] && goals[kind][item.id]; return Number.isInteger(value) ? DIGITS[level(kind, value)] : '.'; }).join('');
  }).join('');
  return /^\.+$/.test(text) ? '' : text;
}
function prefDefaults() { return { profile: 'bear', gearTarget: max('gear'), charmTarget: max('charms'), budget: '2' }; }
function encodeLink(sheet) {
  var out = { gov: ['gear', 'charms'].map(function (kind) {
    return items(kind).map(function (item) { var value = sheet[kind] && sheet[kind][item.id]; return Number.isInteger(value) ? DIGITS[level(kind, value)] : '.'; }).join('');
  }).join('') };
  var bag = BAG_IDS.map(function (id) { var n = sheet.bag && sheet.bag[id]; return Number.isSafeInteger(n) && n >= 0 && n <= BAG_MAX ? String(n) : ''; });
  // The chest count is a sixth value, left off when blank so that older links stay the same.
  if (!bag[bag.length - 1]) bag.pop();
  if (bag.some(Boolean)) out.bag = bag.join('.');
  var own = sheet.prefs || {}, prefs = Object.assign(prefDefaults(), own.goal === 'score' ? { profile: 'score' } : {}, own), defaults = prefDefaults();
  if (prefs.profile !== 'custom') delete prefs.weights;
  Object.keys(PREFS).forEach(function (key) { if (prefs[key] !== undefined && prefs[key] !== defaults[key]) out[PREFS[key][0]] = key === 'weights' ? prefs[key].replace(/:/g, '_') : String(prefs[key]); });
  return out;
}
// The sheet a query string carries: null without gov=, { invalid: true } when it cannot be read.
function readLink(search) {
  var params = new URLSearchParams(search), gov = params.get('gov');
  if (gov === null) return null;
  var invalid = { invalid: true }, gearCount = items('gear').length, charmCount = items('charms').length;
  if (gov.length !== gearCount + charmCount) return invalid;
  var sheet = { gear: {}, charms: {}, bag: {}, prefs: {} };
  for (var i = 0; i < gov.length; i++) {
    var kind = i < gearCount ? 'gear' : 'charms', item = items(kind)[i < gearCount ? i : i - gearCount], ch = gov.charAt(i), value = DIGITS.indexOf(ch);
    if (ch === '.') value = null; else if (value < 0 || value > max(kind)) return invalid;
    sheet[kind][item.id] = value;
  }
  var bag = params.has('bag') ? params.get('bag').split('.') : [];
  if (bag.length && bag.length !== BAG_IDS.length && bag.length !== BAG_IDS.length - 1) return invalid;
  for (var b = 0; b < BAG_IDS.length; b++) {
    var text = bag[b] || '';
    if (text && (!/^\d{1,10}$/.test(text) || Number(text) > BAG_MAX)) return invalid;
    sheet.bag[BAG_IDS[b]] = text ? Number(text) : null;
  }
  var keys = Object.keys(PREFS);
  for (var k = 0; k < keys.length; k++) {
    var key = keys[k], rule = PREFS[key], raw = params.get(rule[0]);
    if (raw === null) continue;
    if (Array.isArray(rule[1])) { if (!rule[1].includes(raw)) return invalid; sheet.prefs[key] = raw; }
    else if (rule[1] === 'goals') { if (!GOALS.test(raw)) return invalid; sheet.prefs[key] = raw; }
    else if (rule[1] === 'weights') { if (!parseWeights(raw.replace(/_/g, ':'))) return invalid; sheet.prefs[key] = raw.replace(/_/g, ':'); }
    else { var n = Number(raw); if (!/^\d+$/.test(raw) || n < 1 || n > max(rule[1])) return invalid; sheet.prefs[key] = n; }
  }
  if (Object.hasOwn(RETIRED, sheet.prefs.profile)) { if (!sheet.prefs.weights) sheet.prefs.weights = RETIRED[sheet.prefs.profile]; sheet.prefs.profile = 'custom'; }
  return sheet;
}

// The exports as one object: the default export, what the page's classic scripts read as
// window.Governor and what require() returns to the CommonJS checks.
const api = { data: data, max: max, items: items, stat: stat, score: score, verified: verified, cost: cost, toTarget: toTarget, plan: plan, reach: reach, lasts: lasts, chestSplit: chestSplit, chestCover: chestCover, chestRewards: chestRewards, CHEST_OPTIONS: CHEST_OPTIONS, BAG_IDS: BAG_IDS, BUDGETS: BUDGETS, readGoals: readGoals, writeGoals: writeGoals, profiles: function () { return NAMES.slice(); }, weights: weightsOf, parseWeights: parseWeights, WEIGHTS: WEIGHTS, events: events, describe: describe, prefDefaults: prefDefaults, encodeLink: encodeLink, readLink: readLink };
const exportedProfiles = api.profiles;
export { data, max, items, stat, score, verified, cost, toTarget, plan, reach, lasts, chestSplit, chestCover, chestRewards, CHEST_OPTIONS, BAG_IDS, BUDGETS, readGoals, writeGoals,
  exportedProfiles as profiles, weightsOf as weights, parseWeights, WEIGHTS, events, describe,
  prefDefaults, encodeLink, readLink };
export { api as default, api as 'module.exports' };
