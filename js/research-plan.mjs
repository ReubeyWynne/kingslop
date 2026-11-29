/* Research: the Academy and War Academy tables (_data/research.json, from the game files by
   .dsh/build-research.py) and the sums the Research page shows from the levels you record.

   - A level's `value` and `power` are the research's totals at that level, so what a research
     gives now is its current level's value; a level not yet started gives nothing.
   - Remaining cost and time add every level above the one recorded, up to the target (the
     research's top level unless given). An unread research counts from level 0 and is listed,
     so a total says where it may run high.
   - Time is the base time divided by (1 + research speed), the way the game's own timer reads
     (Precision Targeting V level 6: 17d 08:40 base, 10d 12:04:01 at 65.3%).
   - A level waits on its Academy or War Academy level and on other researches; `blocker` names the
     first one not met. An unread building level or research does not block, but is not met either. */
import data from '../_data/research.json' with { type: 'json' };

var RESOURCES = data.resources.slice();
var TREES = data.trees.map(function (tree) { return Object.assign({}, tree); });
var TECHS = data.techs;
var BY_KEY = {};
TECHS.forEach(function (tech) { BY_KEY[tech.key] = tech; });
function find(key) { return Object.hasOwn(BY_KEY, key) ? BY_KEY[key] : null; }
function inTree(id) { return TECHS.filter(function (tech) { return tech.tree === id; }); }
// The tree's ladder: rows from the top, each with its researches in order.
function rows(id) {
  var out = [];
  inTree(id).forEach(function (tech) { var last = out[out.length - 1]; if (last && last.row === tech.row) last.techs.push(tech); else out.push({ row: tech.row, techs: [tech] }); });
  return out;
}
// The tree's families: every tier of one research line (Tooling Up I–VII) as one entry, in the
// order the tree reaches its first tier.
function families(id) {
  var out = [], index = {};
  inTree(id).forEach(function (tech) {
    if (!Object.hasOwn(index, tech.family)) { index[tech.family] = out.length; out.push({ family: tech.family, stat: tech.stat, percent: tech.percent, unlock: tech.unlock, icon: tech.icon, tiers: [] }); }
    out[index[tech.family]].tiers.push(tech);
  });
  return out;
}
/* A family as one position. Tiers are researched in order, so where you stand in a line is one
   tier and a level in it: the tiers before it done, the ones after it untouched. position() reads
   that back from the saved tier levels: the furthest tier started (the first when none is), its
   level, whether any tier was read at all, and the levels done and in all. */
function position(family, levels) {
  var at = 0, known = false, total = 0;
  family.tiers.forEach(function (tech, i) { var lv = level(levels, tech.key); total += tech.max; if (lv !== null) known = true; if (lv) at = i; });
  var tech = family.tiers[at], lv = level(levels, tech.key) || 0;
  // A tier at its top with one after it stands at the start of the next.
  if (lv >= tech.max && at < family.tiers.length - 1) { at += 1; tech = family.tiers[at]; lv = 0; }
  var done = lv;
  for (var i = 0; i < at; i++) done += family.tiers[i].max;
  return { tier: at, tech: tech, level: lv, known: known, done: done, total: total, complete: done >= total };
}
// The saved levels for a position: every tier before it at its top, the tier itself at `at`, the rest 0.
function place(family, tier, at) {
  var out = {};
  family.tiers.forEach(function (tech, i) { out[tech.key] = i < tier ? tech.max : i === tier ? Math.max(0, Math.min(at, tech.max)) : 0; });
  return out;
}
var OWNER = {};
TREES.forEach(function (t) { families(t.id).forEach(function (f) { f.tiers.forEach(function (tech, i) { OWNER[tech.key] = { family: f, tier: i }; }); }); });
function familyOf(key) { return Object.hasOwn(OWNER, key) ? OWNER[key].family : null; }
/* A position with what it implies, a family at a time: every level up to it names researches that
   had to stand at some level first; each of those families is placed at least there (its earlier
   tiers done), and so on down. Returns the saved levels to write; nothing already further on is
   lowered. */
function placeWith(family, tier, at, levels) {
  var out = place(family, tier, at), queue = [];
  var needs = function (f, upto, lv) { f.tiers.forEach(function (tech, i) { var top = i < upto ? tech.max : i === upto ? lv : 0; for (var l = 0; l < top; l++) tech.levels[l].after.forEach(function (n) { queue.push(n); }); }); };
  needs(family, tier, at);
  while (queue.length) {
    var need = queue.pop(), owner = OWNER[need[0]], other = owner.family;
    if (other.tiers[0].key === family.tiers[0].key) continue;
    var have = position(other, Object.assign({}, levels, out));
    if (have.known && (have.tier > owner.tier || have.tier === owner.tier && have.level >= need[1])) continue;
    Object.assign(out, place(other, owner.tier, need[1]));
    needs(other, owner.tier, need[1]);
  }
  return out;
}
/* What a level implies: the game only lets a level start once its prerequisites are met, so
   reaching `at` on a research means every research its levels 1…at name stood at least at the
   level named, and so on down. Returns { key: level } for those, raised over what `levels` holds. */
function implied(key, at, levels) {
  var out = {}, queue = [[key, at]];
  while (queue.length) {
    var next = queue.pop(), tech = find(next[0]);
    for (var i = 0; i < Math.min(next[1], tech.max); i++) {
      tech.levels[i].after.forEach(function (need) {
        var have = Object.hasOwn(out, need[0]) ? out[need[0]] : level(levels, need[0]);
        if (have === null || have < need[1]) { out[need[0]] = need[1]; queue.push([need[0], need[1]]); }
      });
    }
  }
  return out;
}
// Building levels as one number: 1–30, 30-1…30-4 as 31–34, TG n as 30 + 5n, TGn-k as 30 + 5n + k.
function rank(label) {
  if (label === null || label === undefined) return null;
  var m = /^(\d+)$/.exec(label); if (m) return Number(m[1]);
  m = /^30-([1-4])$/.exec(label); if (m) return 30 + Number(m[1]);
  m = /^TG ?(\d+)(?:-([1-4]))?$/.exec(label); if (m) return 30 + 5 * Number(m[1]) + (m[2] ? Number(m[2]) : 0);
  return null;
}
function level(levels, key) { return levels && Object.hasOwn(levels, key) ? levels[key] : null; }
function valueAt(tech, at) { return at > 0 ? tech.levels[Math.min(at, tech.max) - 1].value : 0; }
function powerAt(tech, at) { return at > 0 ? tech.levels[Math.min(at, tech.max) - 1].power : 0; }
// Shown value: a percent stat is stored x100.
function shown(tech, value) { return tech.percent ? value / 100 : value; }
function seconds(base, speed) { return speed ? Math.floor(base / (1 + speed / 100)) : base; }
function blank() { return { cost: RESOURCES.map(function () { return 0; }), seconds: 0, levels: 0 }; }
function add(total, step) { step.cost.forEach(function (n, at) { total.cost[at] += n; }); total.seconds += step.seconds; total.levels++; return total; }
// The cost of raising one research from `from` to `to` (its top level when not given).
function climb(tech, from, to) {
  var total = blank(), top = to === undefined || to === null ? tech.max : Math.min(to, tech.max);
  for (var at = Math.max(0, from || 0); at < top; at++) add(total, tech.levels[at]);
  return total;
}
/* What holds back the level after `at`: { kind: 'building', building, level } when the Academy or
   War Academy is lower, { kind: 'tech', key, level } when another research is, or null. */
function blocker(tech, at, buildings, levels) {
  if (at >= tech.max) return null;
  var step = tech.levels[at], tree = TREES.find(function (t) { return t.id === tech.tree; }), have = buildings ? buildings[tree.building] : undefined;
  if (have !== undefined && have !== null && rank(have) !== null && rank(have) < rank(step.building)) return { kind: 'building', building: tree.building, level: step.building };
  for (var i = 0; i < step.after.length; i++) {
    var need = step.after[i], got = level(levels, need[0]);
    if (got !== null && got < need[1]) return { kind: 'tech', key: need[0], level: need[1] };
  }
  return null;
}
/* One tree from the levels recorded: levels done of all, researches unread, and what reaching the
   top of every research still costs (`speed` applied to the time). */
function tree(id, levels, speed) {
  var out = { id: id, done: 0, levels: 0, unread: [], remaining: blank(), power: 0 };
  inTree(id).forEach(function (tech) {
    var at = level(levels, tech.key);
    if (at === null) out.unread.push(tech.key);
    var now = Math.min(at || 0, tech.max);
    out.levels += tech.max; out.done += now; out.power += powerAt(tech, now);
    var rest = climb(tech, now);
    rest.cost.forEach(function (n, i) { out.remaining.cost[i] += n; });
    out.remaining.seconds += rest.seconds; out.remaining.levels += rest.levels;
  });
  out.remaining.time = seconds(out.remaining.seconds, speed);
  return out;
}
// Every stat your recorded research gives, summed by stat, in table order.
function stats(levels) {
  var out = [], index = {};
  TECHS.forEach(function (tech) {
    if (tech.unlock) return;
    var at = level(levels, tech.key), value = at ? valueAt(tech, at) : 0;
    if (!Object.hasOwn(index, tech.stat)) { index[tech.stat] = out.length; out.push({ stat: tech.stat, percent: tech.percent, value: 0, top: 0 }); }
    var row = out[index[tech.stat]]; row.value += value; row.top += valueAt(tech, tech.max);
  });
  return out.map(function (row) { return Object.assign(row, { value: row.percent ? row.value / 100 : row.value, top: row.percent ? row.top / 100 : row.top }); });
}

const api = { RESOURCES: RESOURCES, TREES: TREES, TECHS: TECHS, find: find, inTree: inTree, rows: rows, families: families, implied: implied, position: position, place: place, placeWith: placeWith, familyOf: familyOf, rank: rank, level: level, valueAt: valueAt, powerAt: powerAt, shown: shown, seconds: seconds, climb: climb, blocker: blocker, tree: tree, stats: stats };
export { RESOURCES, TREES, TECHS, find, inTree, rows, families, implied, position, place, placeWith, familyOf, rank, level, valueAt, powerAt, shown, seconds, climb, blocker, tree, stats };
export { api as default, api as 'module.exports' };
