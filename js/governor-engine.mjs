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
  while (steps.length < limit) {
    var best = null;
    items(kind).forEach(function (item, order) {
      var from = levels[item.id];
      if (from === null || from >= max(kind) || focus !== 'all' && item.troop !== focus) return;
      var next = row(kind, from + 1), price = next.cost;
      if (!affordable(price, left)) return;
      var gain = goal === 'score' ? (next.score === null || (from && row(kind, from).score === null) ? null : next.score - score(kind, from)) : (next.stat - stat(kind, from)) * weights[item.troop];
      if (gain === null || gain <= 0) return;
      var share = Object.keys(price).reduce(function (sum, id) { return sum + price[id] / start[id]; }, 0);
      var value = gain / Math.max(share, 1e-9), weight = weights[item.troop];
      if (!best || value > best.value + 1e-12 || Math.abs(value - best.value) <= 1e-12 && (weight > best.weight || weight === best.weight && (from < best.from || from === best.from && order < best.order))) best = { item: item, from: from, value: value, gain: gain, price: price, order: order, weight: weight };
    });
    if (!best) break;
    Object.keys(best.price).forEach(function (id) { left[id] -= best.price[id]; });
    levels[best.item.id] = best.from + 1;
    var scoreGain = row(kind, best.from + 1).score === null || (best.from && row(kind, best.from).score === null) ? null : score(kind, best.from + 1) - score(kind, best.from);
    steps.push({ id: best.item.id, troop: best.item.troop, from: best.from, to: best.from + 1, cost: best.price, stat: stat(kind, best.from + 1) - stat(kind, best.from), score: scoreGain, verified: verified(kind, best.from + 1) });
  }
  var scoreTotal = steps.every(function (step) { return step.score !== null; }) ? steps.reduce(function (sum, step) { return sum + step.score; }, 0) : null;
  var spent = zero(kind); steps.forEach(function (step) { add(spent, step.cost); });
  return { kind: kind, goal: goal, profile: profile, focus: focus, steps: steps, levels: levels, spent: spent, left: left, score: scoreTotal, truncated: steps.length >= limit };
}
/* Cost to reach, in order: the greedy planner run on past the bag, up to `target`. Each
   step is the run of levels on one item with the most value for its share of the whole
   route's materials, so a cheap level that opens a big one is bought with it. Value is
   the profile's, as in `plan`. Steps the profile gives nothing for (a troop at 0, a level
   with no published score) come last. Walking the bag along the route says, after each
   step, what is still short. */
function ahead(kind, state, target, bag, options) {
  options = options || {};
  level(kind, target);
  var profile = profileOf(options), goal = profile === 'score' ? 'score' : 'stats', weights = weightsOf(options) || { inf: 1, cav: 1, arc: 1 };
  var troop = options.troop && options.troop !== 'all' ? options.troop : null;
  var levels = {}, total = zero(kind), live = [];
  items(kind).forEach(function (item, order) {
    var from = current(kind, state, item.id);
    levels[item.id] = from;
    if (from === null || from >= target || troop && item.troop !== troop) return;
    add(total, cost(kind, from, target));
    live.push({ item: item, order: order });
  });
  var scale = {};
  Object.keys(total).forEach(function (id) { scale[id] = Math.max(1, total[id]); });
  function gainOf(item, from, to) {
    if (goal === 'score') return row(kind, to).score === null || (from && row(kind, from).score === null) ? null : score(kind, to) - score(kind, from);
    return (stat(kind, to) - stat(kind, from)) * weights[item.troop];
  }
  function scoreOf(from, to) { return row(kind, to).score === null || (from && row(kind, from).score === null) ? null : score(kind, to) - score(kind, from); }
  var steps = [];
  function push(item, from, to, valued) {
    levels[item.id] = to;
    var verifiedRun = true;
    for (var i = from + 1; i <= to; i++) if (!verified(kind, i)) verifiedRun = false;
    steps.push({ id: item.id, troop: item.troop, from: from, to: to, cost: cost(kind, from, to), stat: stat(kind, to) - stat(kind, from), score: scoreOf(from, to), valued: valued, verified: verifiedRun });
  }
  for (;;) {
    var best = null;
    live.forEach(function (entry) {
      var item = entry.item, from = levels[item.id], share = 0, weight = weights[item.troop];
      for (var to = from + 1; to <= target; to++) {
        var price = row(kind, to).cost;
        Object.keys(price).forEach(function (id) { share += price[id] / scale[id]; });
        var gain = gainOf(item, from, to);
        if (gain === null || gain <= 0) continue;
        var value = gain / Math.max(share, 1e-12);
        if (!best || value > best.value + 1e-12 || Math.abs(value - best.value) <= 1e-12 && (weight > best.weight || weight === best.weight && (from < best.from || from === best.from && entry.order < best.order))) best = { item: item, from: from, to: to, value: value, weight: weight, order: entry.order };
      }
    });
    if (!best) break;
    push(best.item, best.from, best.to, true);
  }
  live.forEach(function (entry) { var from = levels[entry.item.id]; if (from < target) push(entry.item, from, target, false); });
  var spent = zero(kind), have = {};
  Object.keys(spent).forEach(function (id) { have[id] = bag && Number.isSafeInteger(bag[id]) && bag[id] >= 0 ? bag[id] : null; });
  steps.forEach(function (step) {
    add(spent, step.cost);
    step.short = {};
    Object.keys(spent).forEach(function (id) { step.short[id] = Math.max(0, spent[id] - (have[id] || 0)); });
    step.covered = Object.keys(step.short).every(function (id) { return step.short[id] === 0; });
  });
  return { kind: kind, target: target, troop: troop || 'all', profile: profile, steps: steps, groups: group(kind, steps), cost: total };
}
/* The route as the page lists it: steps that take several items through the same levels
   one after another become one group, and so do a group's next levels on the same items.
   A group never spans the point where the bag runs out. */
function group(kind, steps) {
  var out = [];
  function same(a, b) { return a.length === b.length && a.every(function (id, i) { return id === b[i]; }); }
  steps.forEach(function (step) {
    var last = out[out.length - 1];
    if (last && last.covered === step.covered && last.valued === step.valued && last.from === step.from && last.to === step.to && last.ids.indexOf(step.id) < 0) {
      last.ids.push(step.id); last.troops.push(step.troop); add(last.cost, step.cost); last.score = last.score === null || step.score === null ? null : last.score + step.score;
    } else out.push({ ids: [step.id], troops: [step.troop], from: step.from, to: step.to, cost: Object.assign({}, step.cost), score: step.score, valued: step.valued, covered: step.covered, verified: step.verified });
    var now = out[out.length - 1];
    now.short = Object.assign({}, step.short);
    if (!step.verified) now.verified = false;
  });
  // A finished group followed by the same items' next levels is one longer group.
  var merged = [];
  out.forEach(function (g) {
    var last = merged[merged.length - 1];
    if (last && same(last.ids, g.ids) && last.to === g.from && last.covered === g.covered && last.valued === g.valued) {
      last.to = g.to; add(last.cost, g.cost); last.score = last.score === null || g.score === null ? null : last.score + g.score; last.short = g.short; last.verified = last.verified && g.verified;
    } else merged.push(g);
  });
  merged.forEach(function (g) { g.stat = stat(kind, g.to) - stat(kind, g.from); });
  return merged;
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
   from the defaults, and w the custom weights as 1_1_3. A sheet is { gear, charms, bag, prefs }, each keyed by id. */
var DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', BAG_MAX = 1e9;
var NAMES = ORDER.concat('score', 'custom');
var PREFS = { profile: ['p', NAMES.concat(Object.keys(RETIRED))], weights: ['w', 'weights'], gearTarget: ['gt', 'gear'], charmTarget: ['ct', 'charms'] };
function prefDefaults() { return { profile: 'bear', gearTarget: max('gear'), charmTarget: max('charms') }; }
function encodeLink(sheet) {
  var out = { gov: ['gear', 'charms'].map(function (kind) {
    return items(kind).map(function (item) { var value = sheet[kind] && sheet[kind][item.id]; return Number.isInteger(value) ? DIGITS[level(kind, value)] : '.'; }).join('');
  }).join('') };
  var bag = data.materials.map(function (m) { var n = sheet.bag && sheet.bag[m.id]; return Number.isSafeInteger(n) && n >= 0 && n <= BAG_MAX ? String(n) : ''; });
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
  if (bag.length && bag.length !== data.materials.length) return invalid;
  for (var b = 0; b < data.materials.length; b++) {
    var text = bag[b] || '';
    if (text && (!/^\d{1,10}$/.test(text) || Number(text) > BAG_MAX)) return invalid;
    sheet.bag[data.materials[b].id] = text ? Number(text) : null;
  }
  var keys = Object.keys(PREFS);
  for (var k = 0; k < keys.length; k++) {
    var key = keys[k], rule = PREFS[key], raw = params.get(rule[0]);
    if (raw === null) continue;
    if (Array.isArray(rule[1])) { if (!rule[1].includes(raw)) return invalid; sheet.prefs[key] = raw; }
    else if (rule[1] === 'weights') { if (!parseWeights(raw.replace(/_/g, ':'))) return invalid; sheet.prefs[key] = raw.replace(/_/g, ':'); }
    else { var n = Number(raw); if (!/^\d+$/.test(raw) || n < 1 || n > max(rule[1])) return invalid; sheet.prefs[key] = n; }
  }
  if (Object.hasOwn(RETIRED, sheet.prefs.profile)) { if (!sheet.prefs.weights) sheet.prefs.weights = RETIRED[sheet.prefs.profile]; sheet.prefs.profile = 'custom'; }
  return sheet;
}

// The exports as one object: the default export, what the page's classic scripts read as
// window.Governor and what require() returns to the CommonJS checks.
const api = { data: data, max: max, items: items, stat: stat, score: score, verified: verified, cost: cost, toTarget: toTarget, plan: plan, ahead: ahead, profiles: function () { return NAMES.slice(); }, weights: weightsOf, parseWeights: parseWeights, WEIGHTS: WEIGHTS, events: events, describe: describe, prefDefaults: prefDefaults, encodeLink: encodeLink, readLink: readLink };
const exportedProfiles = api.profiles;
export { data, max, items, stat, score, verified, cost, toTarget, plan, ahead,
  exportedProfiles as profiles, weightsOf as weights, parseWeights, WEIGHTS, events, describe,
  prefDefaults, encodeLink, readLink };
export { api as default, api as 'module.exports' };
