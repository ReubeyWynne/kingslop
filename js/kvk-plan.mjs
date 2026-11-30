/* The KvK planner's points: what your save scores in KvK prep or Strongest Governor, split into
   the routes that spend it, and what each route leaves you with for good.

   - Points come from the Town Centre's arithmetic (js/town-centre-engine.mjs `best`), so the two
     pages never disagree: each holding counts once, on the day it scores most.
   - What you keep follows the same lines: speedups and Truegold become levels, shards become
     stars, materials become gear and charm levels, and training speedups become troops. The plan
     objects come from the planners the matching pages use; nothing here prices a step itself.
   - The account reading (roles, stat values, holds) is js/kvk-account.mjs. Pet refinement is
     js/pet-refinement.mjs, shown on the Pets page. */
import governor from './governor-engine.mjs';
import ledger from './player-ledger.mjs';
import refine from './pet-refinement.mjs';

var TYPES = ['inf', 'cav', 'arc'];
var MARKS = refine.MARKS;
var refinement = refine.refinement, itemRate = refine.itemRate;
var confirmed = ledger.confirmed;
function round(n) { return Math.round(n * 100) / 100; }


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

const api = { TYPES: TYPES, MARKS: MARKS, itemRate: itemRate, refinement: refinement, keep: keep };
export { TYPES, MARKS, itemRate, refinement, keep };
export { api as default, api as 'module.exports' };
