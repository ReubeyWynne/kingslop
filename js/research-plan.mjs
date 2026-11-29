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
/* The page's tabs as the game draws the trees: rows from the top, each a list of { key, col } in
   columns 1-3. A research line's tiers (Tooling Up I, II, ...) are separate nodes in separate rows,
   and progress on their own: the game opens Tooling Up VI while V is still climbing. */
var VIEWS = data.views;
var SPOT = {};
VIEWS.forEach(function (view) { view.rows.forEach(function (cells, row) { cells.forEach(function (cell) { SPOT[cell.key] = { view: view.id, row: row, col: cell.col }; }); }); });
function spot(key) { return Object.hasOwn(SPOT, key) ? SPOT[key] : null; }
/* Every research drawn above `key` on its tab: the rows over it, all three columns on an Academy
   tree, its own troop's tree on the War Academy's branches. */
function above(key) {
  var at = spot(key), tech = find(key), view = VIEWS.find(function (v) { return v.id === at.view; }), out = [];
  for (var r = 0; r < at.row; r++) view.rows[r].forEach(function (cell) { if (at.view !== 'branches' || find(cell.key).tree === tech.tree) out.push(cell.key); });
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

const api = { RESOURCES: RESOURCES, TREES: TREES, TECHS: TECHS, VIEWS: VIEWS, find: find, inTree: inTree, rows: rows, spot: spot, above: above, implied: implied, rank: rank, level: level, valueAt: valueAt, powerAt: powerAt, shown: shown, seconds: seconds, climb: climb, blocker: blocker, tree: tree, stats: stats };
export { RESOURCES, TREES, TECHS, VIEWS, find, inTree, rows, spot, above, implied, rank, level, valueAt, powerAt, shown, seconds, climb, blocker, tree, stats };
export { api as default, api as 'module.exports' };
