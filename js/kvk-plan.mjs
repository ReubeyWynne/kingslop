/* The KvK planner: what your save scores in KvK prep or Strongest Governor, what that spending
   leaves you with for good, your priorities for heroes, masters and pets, and what holds you back.

   - Points come from the Town Centre's arithmetic (js/town-centre-engine.mjs `best`), so the two
     pages never disagree: each holding counts once, on the day it scores most.
   - What you keep follows the same lines: speedups and Truegold become levels, shards become
     stars, materials become gear and charm levels, and training speedups become troops. The plan
     objects come from the planners the matching pages use; nothing here prices a step itself.
   - Refinement is each tamed pet's six slots (health and lethality per troop), summed across
     pets because the game applies them account-wide. Each slot sits in a band, Common to
     Legendary, whose cap depends on the pet's refinement group (_data/pet_refinement.json, from
     the client tables). A band opens at a pet level. Taming Marks score per mark. The server
     rolls the slots, so the planner tracks what you have and never plans a number of marks.
   - Stat weights follow the battle simulator, as the Research plan does: attack multiplies with
     lethality and defence with health, so +1% on a stat whose Bonus Overview total is T% is worth
     1 ÷ (100 + T) of its pair, weighted by troop with the hero gear priority profiles.
   - Tiers are the player's own: Lead, Keep up (the default), Spare or Skip for each hero,
     master and pet (preferences.kvk). They order nothing in the game; they only mark where
     investment runs against what the player said matters. */
import rules from './event-rules.mjs';
import Gear from './hero-gear-engine.mjs';
import governor from './governor-engine.mjs';
import heroSpend from './hero-spend.mjs';
import masterSpend from './master-spend.mjs';
import petPlan from './pet-plan.mjs';
import { confirmed, REFINE } from '../packages/kingshot/ledger.mjs';
import heroData from '../_data/heroes.json' with { type: 'json' };
import refineData from '../_data/pet_refinement.json' with { type: 'json' };

var TYPES = ['inf', 'cav', 'arc'];
var SLOTS = REFINE.slice();
var MARKS = ['advanced-taming-mark', 'common-taming-mark'];
var TIERS = [1, 2, 3, 0];
var REFINE_LEVEL = 10;

// The highest rate any day of `event` pays for one of `id`, with the days that pay it.
function itemRate(event, id) {
  var out = { rate: 0, days: [] };
  rules.days(event).forEach(function (entry) {
    entry.rows.forEach(function (row) {
      (row.items || []).forEach(function (item) {
        if (item.id !== id) return;
        if (item.rate > out.rate) out = { rate: item.rate, days: [entry.day] };
        else if (item.rate === out.rate && !out.days.includes(entry.day)) out.days.push(entry.day);
      });
    });
  });
  return out;
}
// Days of `event` that score Pet Advancement score, and the rate.
function petRate(event) {
  var out = { rate: 0, days: [] };
  rules.days(event).forEach(function (entry) {
    entry.rows.forEach(function (row) {
      if (!row.scoring || row.scoring.type !== 'pet') return;
      if (row.scoring.rate > out.rate) out = { rate: row.scoring.rate, days: [entry.day] };
      else if (row.scoring.rate === out.rate && !out.days.includes(entry.day)) out.days.push(entry.day);
    });
  });
  return out;
}

/* Refinement: every tamed pet, its slots (null where not read) with each slot's cap and band
   where the cap was read, whether refinement is open (level 10 or more), the highest band its
   level opens and that band's cap, the account totals per troop and stat from the slots read,
   and the marks held with what they score in `event`. */
var BANDS = refineData.bands.map(function (band) { return band.id; });
var GROUP = {};
refineData.groups.forEach(function (group) { group.pets.forEach(function (id) { GROUP[id] = group.caps; }); });
// The band whose cap is `cap` for `pet`, or null when the cap is not one of the pet's.
function bandOf(pet, cap) {
  var caps = GROUP[pet];
  if (!caps) return null;
  var at = caps.findIndex(function (c) { return Math.abs(c - cap) < 0.005; });
  return at === -1 ? null : at;
}
// The highest band that `level` opens: Mythic and Legendary both open at 50.
function topBand(level) {
  var top = null;
  refineData.bands.forEach(function (band, at) { if (level !== null && level >= band.level) top = at; });
  return top;
}
function refinement(snapshot, event) {
  var section = snapshot.pets || { roster: {}, provenance: {} }, saved = section.refine || {};
  var totals = {}, read = 0, open = 0;
  TYPES.forEach(function (t) { totals[t] = { lethality: 0, health: 0 }; });
  var pets = petPlan.PETS.filter(function (pet) { return Object.hasOwn(section.roster, pet.id); }).map(function (pet) {
    var record = section.roster[pet.id], slots = {}, caps = {}, bands = {}, own = saved[pet.id] || {}, count = 0;
    SLOTS.forEach(function (slot) {
      var entry = Object.hasOwn(own, slot) ? own[slot] : null, value = Array.isArray(entry) ? entry[0] : entry, cap = Array.isArray(entry) ? entry[1] : null;
      slots[slot] = value; caps[slot] = cap; bands[slot] = cap === null ? null : bandOf(pet.id, cap);
      if (value !== null) { count += 1; var parts = slot.split('-'); totals[parts[0]][parts[1]] += value; }
    });
    var isOpen = record.level !== null && record.level >= REFINE_LEVEL, top = topBand(record.level);
    if (isOpen) open += 1;
    read += count;
    return { id: pet.id, name: pet.name, generation: pet.generation, level: record.level, open: isOpen, slots: slots, caps: caps, bands: bands, read: count,
      groupCaps: GROUP[pet.id] ? GROUP[pet.id].slice() : null, top: top, topCap: top === null || !GROUP[pet.id] ? null : GROUP[pet.id][top] };
  });
  TYPES.forEach(function (t) { totals[t].lethality = round(totals[t].lethality); totals[t].health = round(totals[t].health); });
  var marks = MARKS.map(function (id) {
    var have = confirmed(snapshot, id), each = itemRate(event, id);
    return { id: id, have: have, rate: each.rate, days: each.days, points: have === null ? null : have * each.rate };
  });
  var points = marks.every(function (m) { return m.points !== null; }) ? marks.reduce(function (sum, m) { return sum + m.points; }, 0) : null;
  return { pets: pets, totals: totals, read: read, open: open, marks: marks, points: points };
}
function round(n) { return Math.round(n * 100) / 100; }

// The tier saved for kind:id, or 2 (Keep up) when none is.
function tierOf(snapshot, kind, key) {
  var saved = snapshot.preferences && snapshot.preferences.kvk && snapshot.preferences.kvk.tiers;
  var name = kind + ':' + key;
  return saved && Object.hasOwn(saved, name) ? saved[name] : 2;
}

/* Priorities: one row per owned hero, unlocked master and tamed pet, with its tier, where it
   stands and its next step. A hero's next step is its next star step in shards; a master's its
   next affinity class in emblems; a pet's its next Advance with what it scores. */
function priorities(snapshot, event) {
  var heroes = (snapshot.heroes && snapshot.heroes.roster) || {}, masters = (snapshot.masters && snapshot.masters.roster) || {}, pets = (snapshot.pets && snapshot.pets.roster) || {};
  var pet = petRate(event);
  var out = { heroes: [], masters: [], pets: [] };
  heroSpend.HEROES.forEach(function (hero) {
    if (!Object.hasOwn(heroes, hero.key)) return;
    var record = heroes[hero.key], at = record.stars, step = at === null || at >= heroSpend.STAR_STEPS.length ? null : heroSpend.STAR_STEPS[at];
    var own = confirmed(snapshot, heroSpend.shardId(hero.key));
    out.heroes.push({ kind: 'hero', id: hero.key, name: hero.name, generation: hero.generation, rarity: hero.rarity, troop: heroType(hero.key), tier: tierOf(snapshot, 'hero', hero.key),
      rank: at, stars: at, exclusive: heroSpend.EXCLUSIVE.includes(hero.key), next: step === null ? null : { shards: step, own: own, ready: own !== null && own >= step } });
  });
  masterSpend.MASTERS.forEach(function (master) {
    if (!Object.hasOwn(masters, master.id)) return;
    var record = masters[master.id], affinity = record.affinity, cls = affinity === null ? null : masterSpend.classAt(master, affinity, record.ready);
    var next = cls === null || cls >= master.classes.length ? null : master.classes[cls];
    var own = confirmed(snapshot, masterSpend.emblemId(master.id));
    out.masters.push({ kind: 'master', id: master.id, name: master.name, tier: tierOf(snapshot, 'master', master.id), rank: affinity, affinity: affinity,
      next: next ? { level: next.level, emblems: next.emblems, own: own, ready: own !== null && own >= next.emblems, gated: next.level <= affinity } : null });
  });
  petPlan.PETS.forEach(function (entry) {
    if (!Object.hasOwn(pets, entry.id)) return;
    var record = pets[entry.id], next = petPlan.nextAdvance(entry, record);
    out.pets.push({ kind: 'pet', id: entry.id, name: entry.name, generation: entry.generation, tier: tierOf(snapshot, 'pet', entry.id), rank: record.level, level: record.level, max: entry.maxLevel,
      next: next ? { level: next.level, waiting: record.level === next.level, cost: next.cost, score: next.cost.score, points: next.cost.score * pet.rate, days: pet.days } : null });
  });
  return out;
}
var HERO_TYPES = {};
heroData.heroes.forEach(function (h) { HERO_TYPES[h.key] = h.type; });
function heroType(key) { return Object.hasOwn(HERO_TYPES, key) ? HERO_TYPES[key] : null; }

/* What the event's spending leaves you with for good, route by route, from the Town Centre's
   best total (`best`, TownCentre.best) and its plans. Each route lists the lines it scores and
   what stays after the event: levels, stars, troops or rolls. */
var ROUTES = [
  { id: 'troops', test: function (line) { return line.kind === 'troops'; } },
  { id: 'research', test: function (line) { return line.id === 'speedup-research' || line.id === 'truegold-dust'; } },
  { id: 'buildings', test: function (line) { return line.id === 'speedup-construction' || line.id === 'truegold' || line.id === 'tempered-truegold'; } },
  { id: 'heroes', test: function (line) { return /^hero-shards-|-hero-shard$|^hero-widget/.test(line.id); } },
  { id: 'gear', test: function (line) { return line.id === 'forgehammer' || line.id === 'mithril'; } },
  { id: 'governor', test: function (line) { return line.kind === 'governor'; } },
  { id: 'masters', test: function (line) { return /^master/.test(line.id) || line.id === 'speedup-learning'; } },
  { id: 'pets', test: function (line) { return MARKS.includes(line.id); } },
  { id: 'general', test: function (line) { return line.id === 'speedup-general'; } },
  { id: 'healing', test: function (line) { return line.id === 'speedup-healing'; } }
];
function keep(snapshot, best, event) {
  var routes = ROUTES.map(function (route) { return { id: route.id, points: 0, lines: [], days: [], gains: [] }; });
  best.lines.forEach(function (line) {
    var at = ROUTES.findIndex(function (route) { return route.test(line); }), route = routes[at === -1 ? routes.length - 1 : at];
    if (at === -1) { route = routes.find(function (r) { return r.id === 'other'; }) || (routes.push({ id: 'other', points: 0, lines: [], days: [], gains: [] }), routes[routes.length - 1]); }
    route.points += line.points; route.lines.push(line);
    if (!route.days.includes(line.day)) route.days.push(line.day);
  });
  routes.forEach(function (route) { route.days.sort(function (a, b) { return a - b; }); });
  var by = {}; routes.forEach(function (route) { by[route.id] = route; });
  // Troops: troops trained, by tier.
  if (best.troops && best.troops.plan) {
    var tiers = {};
    by.troops.lines.forEach(function (line) { tiers[line.tier] = (tiers[line.tier] || 0) + line.amount; });
    Object.keys(tiers).sort(function (a, b) { return b - a; }).forEach(function (tier) { by.troops.gains.push({ kind: 'troops', tier: Number(tier), n: tiers[tier] }); });
  }
  // Buildings: each building the Truegold plan raises.
  if (by.buildings.points && best.buildings) Object.keys(best.buildings.buildings).forEach(function (key) {
    var b = best.buildings.buildings[key];
    if (b.steps) by.buildings.gains.push({ kind: 'building', id: b.id, name: b.name, from: b.from, to: b.to });
  });
  // Heroes: star and widget steps the shards and widgets pay for.
  if (by.heroes.points && best.heroes) Object.keys(best.heroes.heroes).forEach(function (key) {
    var h = best.heroes.heroes[key];
    if (h.shards && h.shards.to > h.shards.from) by.heroes.gains.push({ kind: 'stars', id: key, name: h.name, from: h.shards.from, to: h.shards.to });
    if (h.widget && h.widget.to > h.widget.from) by.heroes.gains.push({ kind: 'widget', id: key, name: h.name, from: h.widget.from, to: h.widget.to });
  });
  // Hero gear: the enhancement steps the hammers and mithril pay for.
  if (by.gear.points && best.gear && best.gear.plan) by.gear.gains.push({ kind: 'gear', steps: best.gear.plan.steps });
  // Governor gear and charms: the score plan's stat gains, per troop.
  if (by.governor.points) ['gear', 'charms'].forEach(function (kind) {
    var plan = governorScorePlan(snapshot, kind);
    if (!plan) return;
    var stats = {};
    plan.steps.forEach(function (step) { stats[step.troop] = round((stats[step.troop] || 0) + step.stat); });
    TYPES.forEach(function (t) { if (stats[t]) by.governor.gains.push({ kind: 'governor', part: kind, troop: t, stats: governor.data[kind].stats.slice(), percent: stats[t] }); });
  });
  // Masters: classes and skill levels the emblems and manuscripts pay for.
  if (by.masters.points && best.masters) Object.keys(best.masters.masters).forEach(function (key) {
    var m = best.masters.masters[key];
    if (m.emblems && m.emblems.paid) by.masters.gains.push({ kind: 'class', id: key, name: m.name, className: m.emblems.className });
    if (m.research && m.research.to > m.research.from) by.masters.gains.push({ kind: 'study', id: key, name: m.name, from: m.research.from, to: m.research.to });
    if (m.manuscripts && m.manuscripts.spend) by.masters.gains.push({ kind: 'skills', id: key, name: m.name, levels: m.manuscripts.to.reduce(function (s, n) { return s + n; }, 0) - m.manuscripts.from.reduce(function (s, n) { return s + n; }, 0) });
  });
  // Pets: one refinement roll per mark.
  if (by.pets.points) by.pets.lines.forEach(function (line) { by.pets.gains.push({ kind: 'rolls', id: line.id, n: line.amount }); });
  return routes.filter(function (route) { return route.points > 0; }).sort(function (a, b) { return b.points - a.points; });
}
// The governor planner's score plan over the saved levels and materials, as the Town Centre runs it.
function governorScorePlan(snapshot, kind) {
  var section = kind === 'gear' ? snapshot.governorGear : snapshot.governorCharms, field = kind === 'gear' ? 'pieces' : 'slots', levels = {}, bag = {}, any = false;
  governor.items(kind).forEach(function (item) {
    var entry = section && section.status === 'tracked' && Object.hasOwn(section[field] || {}, item.id) ? section[field][item.id] : null;
    levels[item.id] = entry ? entry.level : null; if (entry) any = true;
  });
  var missing = false;
  governor.data[kind].materials.forEach(function (id) { var have = confirmed(snapshot, id); if (have === null) missing = true; bag[id] = have || 0; });
  if (!any || missing) return null;
  return governor.plan(kind, levels, bag, { goal: 'score', limit: 2000 });
}

/* The weights the page reads stats by: the hero gear priority profile saved with your hero gear
   (Bear first until one is), or the profile named. Per troop [lethality and attack, health and defence]. */
function weights(snapshot, profile) {
  var prefs = snapshot.preferences && snapshot.preferences.heroGear, chosen = profile || prefs && prefs.profile;
  if (chosen === 'custom' && prefs && prefs.weights) return { id: 'custom', weights: prefs.weights };
  if (!Object.hasOwn(Gear.PROFILES, chosen)) chosen = 'bear';
  return { id: chosen, weights: Gear.PROFILES[chosen] };
}
// Bonus Overview totals per troop and stat (Squads' row added), or null where not recorded.
function overview(snapshot) {
  var rows = snapshot.combat && snapshot.combat.overview;
  if (!rows) return null;
  var out = {}, any = false;
  TYPES.forEach(function (t) {
    if (!rows[t]) { out[t] = null; return; }
    any = true; out[t] = {};
    ['attack', 'lethality', 'defense', 'health'].forEach(function (k) { out[t][k] = rows[t][k] + (rows.squads && typeof rows.squads[k] === 'number' ? rows.squads[k] : 0); });
  });
  return any ? out : null;
}

/* What holds you back, in order of how much it matters:
   - advance: a pet waits at its level cap for an Advance (its score is event points),
   - marks: Taming Marks held while a pet is open to refinement, worth points in the event,
   - refine: tamed pets past level 10 whose refinement is not recorded,
   - pair: a stat that trails its partner, so +1% on it is worth most,
   - troop: the troop your priority puts first is not your strongest,
   - refineTroop: the troop your priority puts first has the least refinement,
   - over: a Spare or Skip hero, master or pet ahead of a Lead one. */
var PAIRS = [['attack', 'lethality', 0], ['defense', 'health', 1]];
function bottlenecks(snapshot, event, options) {
  options = options || {};
  var out = [], rows = priorities(snapshot, event), refine = refinement(snapshot, event), w = weights(snapshot, options.profile).weights;
  var weight = function (t) { return w[t] ? w[t][0] + w[t][1] : 0; };
  rows.pets.forEach(function (pet) {
    if (pet.tier === 0 || !pet.next || !pet.next.waiting) return;
    out.push({ kind: 'advance', id: pet.id, name: pet.name, level: pet.level, score: pet.next.score, points: pet.next.points, days: pet.next.days, cost: pet.next.cost, tier: pet.tier });
  });
  var held = refine.marks.filter(function (m) { return m.have; });
  if (held.length && refine.open) out.push({ kind: 'marks', marks: held, points: held.reduce(function (s, m) { return s + m.points; }, 0), days: held[0].days });
  var unread = refine.pets.filter(function (pet) { return pet.open && !pet.read; });
  if (unread.length) out.push({ kind: 'refine', pets: unread.map(function (pet) { return pet.name; }) });
  var totals = overview(snapshot);
  if (totals) {
    var pairs = [];
    TYPES.forEach(function (t) {
      if (!totals[t]) return;
      PAIRS.forEach(function (pair) {
        var a = totals[t][pair[0]], b = totals[t][pair[1]], low = a <= b ? pair[0] : pair[1], high = low === pair[0] ? pair[1] : pair[0];
        var gap = Math.abs(a - b);
        if (gap < 15) return;
        // +1% on the lower stat raises the pair's product by 1/(100+low); on the higher by 1/(100+high).
        var ratio = (100 + totals[t][high]) / (100 + totals[t][low]);
        pairs.push({ kind: 'pair', troop: t, low: low, high: high, lowValue: round(totals[t][low]), highValue: round(totals[t][high]), ratio: Math.round(ratio * 100) / 100, worth: (w[t] ? w[t][pair[2]] : 0) * (ratio - 1) });
      });
    });
    pairs.sort(function (x, y) { return y.worth - x.worth; });
    pairs.filter(function (p) { return p.worth > 0; }).slice(0, 2).forEach(function (p) { out.push(p); });
    // The troop the priority weighs most, against the troop with the most attack and staying power.
    var known = TYPES.filter(function (t) { return totals[t]; });
    if (known.length === 3) {
      var first = known.slice().sort(function (x, y) { return weight(y) - weight(x); })[0];
      var strength = function (t) { return (1 + totals[t].attack / 100) * (1 + totals[t].lethality / 100) * (1 + totals[t].defense / 100) * (1 + totals[t].health / 100); };
      var top = known.slice().sort(function (x, y) { return strength(y) - strength(x); })[0];
      if (top !== first && weight(first) > weight(top)) out.push({ kind: 'troop', troop: first, strongest: top, ratio: Math.round(strength(top) / strength(first) * 100) / 100 });
    }
  }
  if (refine.read) {
    var refineFirst = TYPES.slice().sort(function (x, y) { return weight(y) - weight(x); })[0];
    var sum = function (t) { return refine.totals[t].lethality + refine.totals[t].health; };
    var most = TYPES.slice().sort(function (x, y) { return sum(y) - sum(x); })[0];
    if (most !== refineFirst && sum(most) - sum(refineFirst) >= 1) out.push({ kind: 'refineTroop', troop: refineFirst, most: most, value: round(sum(refineFirst)), mostValue: round(sum(most)) });
  }
  ['heroes', 'masters', 'pets'].forEach(function (group) {
    var list = rows[group].filter(function (row) { return row.rank !== null; }), leads = list.filter(function (row) { return row.tier === 1; });
    if (!leads.length) return;
    var lowest = leads.reduce(function (a, b) { return b.rank < a.rank ? b : a; });
    list.filter(function (row) { return (row.tier === 3 || row.tier === 0) && row.rank > lowest.rank; }).sort(function (a, b) { return b.rank - a.rank; }).slice(0, 2).forEach(function (row) {
      out.push({ kind: 'over', group: group, id: row.id, name: row.name, tier: row.tier, rank: row.rank, lead: lowest.name, leadId: lowest.id, leadRank: lowest.rank });
    });
  });
  return out;
}

const api = { BANDS: BANDS, bandOf: bandOf, topBand: topBand, TYPES: TYPES, SLOTS: SLOTS, MARKS: MARKS, TIERS: TIERS, REFINE_LEVEL: REFINE_LEVEL, itemRate: itemRate, petRate: petRate, refinement: refinement, tierOf: tierOf, priorities: priorities, keep: keep, weights: weights, overview: overview, bottlenecks: bottlenecks };
export { BANDS, bandOf, topBand, TYPES, SLOTS, MARKS, TIERS, REFINE_LEVEL, itemRate, petRate, refinement, tierOf, priorities, keep, weights, overview, bottlenecks };
export { api as default, api as 'module.exports' };
