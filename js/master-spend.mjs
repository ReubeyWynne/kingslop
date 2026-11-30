/* What the masters bag can actually be spent on. Event points for Master Emblems and
   Master's Manuscripts are paid per piece consumed, so a piece only scores if an unlocked
   master still has a step it can pay for. One plan serves the Town Centre totals and the
   Masters page, so both count the same spendable pieces.

   Costs come from _data/masters.json (.dsh/build-masters.py):
   - Emblems: a master's affinity class (levels 10, 20 … 100) costs its own emblems.
     The game lets affinity reach level 40 first, then holds the class (and its jump in
     the affinity stat) until Relationship Advancement is paid. The player marks that
     pending class (`ready`) at a level ending in 0, because the game shows it, not us. General Master
     Emblems turn into any master's emblems; converting scores nothing, spending does.
     Own emblems pay first. The same allocation rule as for hero shards shares general emblems.
   - Manuscripts: each skill level costs its manuscripts and needs its requirement (an
     affinity level, or a total of the master's four skill levels). Level 1 of a skill is
     free once affinity allows it. Steps are paid whole, cheapest first across every
     master, which is the same rule as the building plan's points ceiling. A class the
     emblems pay for counts first, so the skills it opens can take manuscripts too.
   - Special Research: from Kindred Soul (affinity 100 with its class paid), each of its 1,000
     levels costs that master's emblems at its page's price (5, 10, 20, 30, 60). After the
     classes, each master's leftover own emblems buy whole levels in order, then general
     emblems buy the cheapest next level across masters until none fits. A class pending at
     100 is paid first; if it is not, no research is counted.
   Unknown levels or balances count as nothing and are listed, so a total is never inflated. */
import data from '../_data/masters.json' with { type: 'json' };
import { confirmed, masterEmblemId as emblemId } from '../packages/kingshot/ledger.mjs';
import { bestItemRate } from '../packages/kingshot/event-rates.mjs';
import { allocateSharedSteps } from '../packages/kingshot/step-allocation.mjs';

var EMBLEM = 'master-emblem', GENERAL = 'general-master-emblem', MANUSCRIPT = 'masters-manuscript', ITEMS = [EMBLEM, MANUSCRIPT];
var MASTERS = ((data && data.masters) || []).map(function (master) { return { id: master.id, name: master.name, unlockDay: master.unlockDay, verified: master.verified, classes: master.affinity.classes, skills: master.skills, research: master.research || [] }; });
var RESEARCH_MAX = 1000;
// Emblems for Special Research level `level` (1–1000), from the page it sits on.
function researchCost(master, level) {
  var page = master.research.find(function (entry) { return level >= entry.levels[0] && level <= entry.levels[1]; });
  return page ? page.emblems : null;
}
function find(id) { return MASTERS.find(function (master) { return master.id === id; }) || null; }
// The class a master stands in at an affinity level, 0 before level 1 and 11 (Kindred Soul) at 100, one less while
// that level's class is still pending. The talent level is the same number.
function classAt(master, affinity, pending) {
  if (affinity === null) return null;
  var n = master.classes.filter(function (entry) { return entry.level <= affinity; }).length;
  return pending && gate(master, affinity) ? n - 1 : n;
}
// The class at a gate: levels 10, 20 … 100 each hold their class until it is paid.
function gate(master, affinity) { return affinity !== null && affinity >= 10 && affinity % 10 === 0 ? master.classes.find(function (entry) { return entry.level === affinity; }) || null : null; }
function total(levels) { return levels.reduce(function (sum, level) { return sum + level; }, 0); }
// Can the skill take its next level? Needs the affinity or total skill level that level names.
function open(master, affinity, levels, at) {
  var skill = master.skills[at], level = levels[at];
  if (level >= skill.max) return false;
  var need = skill.levels[level].requires;
  return !need || (need.affinity === undefined || affinity >= need.affinity) && (need.total === undefined || total(levels) >= need.total);
}
function plan(snapshot) {
  var roster = (snapshot.masters && snapshot.masters.roster) || {}, unknown = [], masters = {}, items = {};
  var owned = MASTERS.filter(function (master) { return Object.hasOwn(roster, master.id); });
  function note(id, item) { if (!unknown.includes(id)) unknown.push(id); if (item && !items[item].unknown.includes(id)) items[item].unknown.push(id); }
  // With no masters recorded nothing can be spent yet, which is unknown rather than zero.
  ITEMS.forEach(function (id) { items[id] = { amount: 0, pool: 0, used: 0, left: 0, unknown: [] }; });
  if (!owned.length) ITEMS.forEach(function (id) { note('masters', id); });
  owned.forEach(function (master) {
    var copy = roster[master.id];
    masters[master.id] = { id: master.id, name: master.name, affinity: copy.affinity, talent: classAt(master, copy.affinity, copy.ready), emblems: null, research: null, manuscripts: null };
    if (copy.affinity === null) { note('master-affinity-' + master.id, EMBLEM); note('master-affinity-' + master.id, MANUSCRIPT); }
  });

  // Emblems: one class advancement per master with a class pending, own emblems first, then general ones shared.
  var waiting = owned.filter(function (master) { var copy = roster[master.id]; return copy.ready && gate(master, copy.affinity); });
  var general = confirmed(snapshot, GENERAL);
  if (general === null && waiting.length) note(GENERAL, EMBLEM);
  var groups = waiting.map(function (master) {
    var own = confirmed(snapshot, emblemId(master.id));
    if (own === null) note(emblemId(master.id), EMBLEM);
    return { totals: [0, gate(master, roster[master.id].affinity).emblems], own: own || 0, shared: true };
  });
  var picks = allocateSharedSteps(general || 0, groups), used = 0;
  waiting.forEach(function (master, at) {
    var cost = groups[at].totals[1], step = picks[at].steps, next = gate(master, roster[master.id].affinity);
    masters[master.id].emblems = { from: roster[master.id].affinity, to: roster[master.id].affinity, paid: Boolean(step), className: next.name, cost: cost, spend: step ? cost : 0, own: groups[at].own, ownUsed: step ? cost - picks[at].general : 0, general: picks[at].general };
    items[EMBLEM].amount += step ? cost : 0; used += picks[at].general;
  });
  // Special Research: masters at Kindred Soul, or at 100 with the class just paid. Own leftovers first, in order.
  var studying = [];
  owned.forEach(function (master) {
    var copy = roster[master.id], entry = masters[master.id];
    if (copy.affinity !== 100 || !master.research.length) return;
    if (copy.ready && !(entry.emblems && entry.emblems.paid)) return;
    if (copy.research === undefined || copy.research === null) { note('master-research-' + master.id, EMBLEM); return; }
    var own = confirmed(snapshot, emblemId(master.id));
    if (own === null) { if (!copy.ready) note(emblemId(master.id), EMBLEM); own = 0; }
    var spare = own - (entry.emblems ? entry.emblems.ownUsed : 0), state = { master: master, from: copy.research, to: copy.research, own: 0, general: 0 };
    for (var cost = researchCost(master, state.to + 1); state.to < RESEARCH_MAX && cost !== null && cost <= spare; cost = researchCost(master, state.to + 1)) { spare -= cost; state.own += cost; state.to++; }
    studying.push(state);
  });
  var free = general === null ? 0 : general - used;
  for (;;) {
    var pick = null;
    studying.forEach(function (state) {
      if (state.to >= RESEARCH_MAX) return;
      var cost = researchCost(state.master, state.to + 1);
      if (cost !== null && cost <= free && (!pick || cost < pick.cost)) pick = { state: state, cost: cost };
    });
    if (!pick) break;
    free -= pick.cost; pick.state.general += pick.cost; pick.state.to++;
  }
  studying.forEach(function (state) {
    var spend = state.own + state.general;
    masters[state.master.id].research = { from: state.from, to: state.to, spend: spend, own: state.own, general: state.general };
    items[EMBLEM].amount += spend; used += state.general;
  });
  if (studying.length && general === null) note(GENERAL, EMBLEM);
  items[EMBLEM].used = used;
  if (general === null) items[EMBLEM].pool = items[EMBLEM].left = null;
  else { items[EMBLEM].pool = general; items[EMBLEM].left = general - used; }

  // Manuscripts: whole skill levels, cheapest first across every master, each once its requirement is met.
  var pool = confirmed(snapshot, MANUSCRIPT), left = pool || 0, state = [];
  if (pool === null && owned.length) note(MANUSCRIPT, MANUSCRIPT);
  owned.forEach(function (master) {
    var copy = roster[master.id];
    if (copy.affinity === null) return;
    if (copy.skills.some(function (level) { return level === null; })) { note('master-skills-' + master.id, MANUSCRIPT); return; }
    var levels = copy.skills.map(function (level, at) { return Math.min(level, master.skills[at].max); });
    // Skill gates read the affinity level, which a class payment does not change.
    state.push({ master: master, affinity: copy.affinity, from: levels.slice(), levels: levels, spend: 0, learningXp: 0 });
  });
  for (;;) {
    var best = null;
    state.forEach(function (entry) {
      entry.levels.forEach(function (level, at) {
        if (!open(entry.master, entry.affinity, entry.levels, at)) return;
        var step = entry.master.skills[at].levels[level];
        if (!best || step.manuscripts < best.step.manuscripts) best = { entry: entry, at: at, step: step };
      });
    });
    if (!best || best.step.manuscripts > left) break;
    left -= best.step.manuscripts; best.entry.levels[best.at]++;
    best.entry.spend += best.step.manuscripts; best.entry.learningXp += best.step.learningXp;
  }
  state.forEach(function (entry) {
    masters[entry.master.id].manuscripts = { from: entry.from, to: entry.levels.slice(), spend: entry.spend, learningXp: entry.learningXp };
    items[MANUSCRIPT].amount += entry.spend;
  });
  items[MANUSCRIPT].used = items[MANUSCRIPT].amount;
  if (pool === null) items[MANUSCRIPT].pool = items[MANUSCRIPT].left = null;
  else { items[MANUSCRIPT].pool = pool; items[MANUSCRIPT].left = left; }
  return { masters: masters, items: items, unknown: unknown, owned: owned.length };
}
/* The snapshot an event calculator should score: the emblem and manuscript balances become
   the pieces the plan can consume, so rates and days stay with the event rules. */
function budget(snapshot, known) {
  var result = known || plan(snapshot), inventory = Object.assign({}, snapshot.inventory);
  ITEMS.forEach(function (id) { inventory[id] = { amount: result.items[id].amount, status: 'confirmed', provenance: null }; });
  return Object.assign({}, snapshot, { inventory: inventory });
}
// Points one master's spendable pieces score in an event, each kind on its best day.
function points(rules, event, entry) {
  var days = rules.days(event), emblem = bestItemRate(days, EMBLEM), manuscript = bestItemRate(days, MANUSCRIPT);
  var emblems = (entry.emblems ? entry.emblems.spend : 0) + (entry.research ? entry.research.spend : 0);
  var fromEmblems = emblem ? emblems * emblem.rate : 0, fromManuscripts = entry.manuscripts && manuscript ? entry.manuscripts.spend * manuscript.rate : 0;
  return { emblems: fromEmblems, manuscripts: fromManuscripts, total: fromEmblems + fromManuscripts, emblemDay: emblem && emblem.day, manuscriptDay: manuscript && manuscript.day };
}
// What an unknown id from the plan asks for, so pages can name it: { kind, master }.
function missing(id) {
  if (id === 'masters') return { kind: 'masters', master: null };
  var m = /^master-(affinity|skills|emblems|research)-([a-z][a-z0-9]*)$/.exec(id), master = m && find(m[2]);
  return master ? { kind: m[1], master: master } : null;
}

// The exports as one object: the default export, what the page's classic scripts read as
// window.MasterSpend and what require() returns to the CommonJS checks.
const api = { EMBLEM: EMBLEM, GENERAL: GENERAL, MANUSCRIPT: MANUSCRIPT, ITEMS: ITEMS.slice(), MASTERS: MASTERS, RESEARCH_MAX: RESEARCH_MAX, emblemId: emblemId, find: find, classAt: classAt, gate: gate, open: open, researchCost: researchCost, plan: plan, budget: budget, points: points, missing: missing };
const exportedITEMS = api.ITEMS;
export { EMBLEM, GENERAL, MANUSCRIPT, exportedITEMS as ITEMS, MASTERS, RESEARCH_MAX, emblemId, find, classAt,
  gate, open, researchCost, plan, budget, points, missing };
export { api as default, api as 'module.exports' };
