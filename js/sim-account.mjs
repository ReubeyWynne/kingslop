/* sim-account.mjs — your side of a Battle Simulator fight, worked out from your save.
   An ES module with no DOM, like js/lead-engine.mjs: js/pages/simulator.mjs calls it
   when the reader asks for their own heroes and stats, and .dsh/sim-account-check.cjs
   requires it in Node.

   The save holds the account, not a fight: your Bonus Overview, hero roster (stars,
   skill levels, widgets), hero gear, Town Centre Truegold, pets and troops. A fight
   needs the twelve Bonus Details values with three heroes seated, so this module
   seats them the way js/lead-engine.mjs does for the lead finder:

     Bonus Details = overview + the seated hero's stat line, widget stat and gear
                     + the Town Centre's Truegold row, then the pet and city layers

   What counts depends on the fight (the in-game Mystic Trial rules, research notes of
   2026-10-31, and the Mystic reports in which the all-troops row is only the Truegold
   row):

     battle    everything: overview, heroes, gear, Truegold, pets, city buffs, joiners
     spire     everything but city buffs and joiners (Radiant Spire: your own troops)
     coliseum  heroes, hero gear and widgets only, with the Truegold row; the trial
               supplies Level 10 troops

   The widgets' role skills stay out of the stats: the sheet carries the widget level,
   and js/combat.mjs adds the skill in its own role.

   Which three heroes: every lineup of your strongest few heroes per troop type, each
   fought against the opponent on the sheet, best by wins and then by troops left.
   With no opponent yet, the strongest hero of each type by stat line. */
import E from './battle-engine.mjs';
import Combat from './combat.mjs';
import LeadEngine from './lead-engine.mjs';
import LeadAccount from './lead-account.mjs';

var TYPES = ['inf', 'cav', 'arc'];
var ROWS = 3;                 // the sheet's tier rows per troop type
var BATTLES = 40;             // battles per lineup: 64 lineups stay under a second
var PER_TYPE = 4;

var CONTEXTS = {
  battle: { overview: true, pets: true, city: true, joiners: true },
  spire: { overview: true, pets: true, city: false, joiners: false },
  coliseum: { overview: false, pets: false, city: false, joiners: false, tier: 10, tg: 0 }
};

function num(x) { x = +x; return isFinite(x) ? x : 0; }
function attempt(fn, fallback) { try { var v = fn(); return v === undefined || v === null ? fallback : v; } catch (cause) { return fallback; } }
function zeroOverview() {
  var row = { attack: 0, lethality: 0, defense: 0, health: 0 }, out = {};
  TYPES.forEach(function (t) { out[t] = row; });
  return out;
}

// counts per type, split the way `shares` says (shares need not sum to 1).
function splitTotal(total, shares) {
  var sum = shares[0] + shares[1] + shares[2];
  if (!(sum > 0)) shares = [1, 1, 1], sum = 3;
  var n = shares.map(function (s) { return Math.round(total * s / sum); });
  n[2] = Math.max(0, total - n[0] - n[1]);
  return n;
}

// Your troops for one type, best tier first, up to `want` of them over at most three rows.
// A type you have none of fields none.
function typeRows(troops, type, want) {
  var out = [], left = want;
  troops.filter(function (r) { return r.type === type && r.amount > 0; })
    .sort(function (a, b) { return b.tier - a.tier || b.tg - a.tg; })
    .forEach(function (r) {
      if (left <= 0 || out.length >= ROWS) return;
      var n = Math.min(left, r.amount);
      out.push({ n: n, tier: r.tier, tg: r.tg });
      left -= n;
    });
  return out;
}

// The march: per type its rows. The trial's own troops (fixed tier) take the counts as given;
// otherwise each type is filled from your saved troops, best tier first. A type with no saved
// troops keeps the count at the tier the sheet had (`fallback`, { inf: { tier, tg }, … }).
function march(ctx, saved, counts, fallback) {
  var rows = {};
  TYPES.forEach(function (type, t) {
    var keep = (fallback && fallback[type]) || { tier: 10, tg: 0 };
    rows[type] = ctx.tier ? [{ n: counts[t], tier: ctx.tier, tg: ctx.tg }]
      : typeRows(saved, type, counts[t]);
    if (!rows[type].length) rows[type] = [{ n: counts[t], tier: keep.tier, tg: keep.tg }];
  });
  return rows;
}

// The engine's side from a march and stats.
function engineSide(rows, stats, skills) {
  var side = { n: [], tier: [], tg: [], atk: stats.atk.slice(), let: stats.let.slice(), def: stats.def.slice(), hea: stats.hea.slice(), skills: skills };
  var mixed = false;
  TYPES.forEach(function (type, t) {
    var r = rows[type];
    side.n[t] = r.reduce(function (sum, x) { return sum + x.n; }, 0);
    side.tier[t] = r[0].tier; side.tg[t] = r[0].tg;
    if (r.length > 1) mixed = true;
  });
  if (mixed) side.mix = TYPES.map(function (type) { return rows[type]; });
  return side;
}

// What the save gives this fight. kind: 'battle' | 'spire' | 'coliseum'; job is the lead
// finder's ('rally' or 'garrison') for the joiners it saved.
function account(store, data, kind, job) {
  var ctx = CONTEXTS[kind] || CONTEXTS.battle;
  var roster = LeadAccount.roster(store), combat = LeadAccount.combat(store), owned = {};
  // Only heroes whose skills the engine knows can be seated: the sheet names them.
  Object.keys(roster).forEach(function (key) { if (data.heroSkills && data.heroSkills[key]) owned[key] = roster[key]; });
  var gen = LeadAccount.generation(owned, data);
  var ov = ctx.overview ? LeadAccount.overview(combat.overview, gen, data) : { rows: zeroOverview(), missing: [] };
  var prefs = attempt(function () { return LeadAccount.prefs(); }, { joiners: {} });
  var city = ctx.city ? LeadEngine.cityLayer(LeadAccount.city(prefs)) : LeadEngine.blank();
  var pets = ctx.pets && prefs.usePets !== false ? LeadAccount.pets(store, data, true) : LeadEngine.blank();
  return {
    ctx: ctx, gen: gen, owned: owned, overview: ov.rows, missing: ov.missing,
    gear: LeadAccount.gear(store), town: LeadAccount.town(store), city: city, pets: pets,
    joiners: ctx.joiners && job ? LeadAccount.joiners(prefs, job, gen, data) : [],
    troops: combat.troops || []
  };
}

// The Bonus Details with this lineup seated, as the sheet's four rows of three.
function stats(acc, lineup, data) {
  var p = LeadEngine.panel(acc.overview, lineup, data, acc.gear, acc.town);
  p = LeadEngine.layered(p, { city: acc.city, pet: acc.pets }, { city: LeadEngine.blank(), pet: LeadEngine.blank() });
  var round = function (a) { return a.map(function (v) { return Math.round(v * 10) / 10; }); };
  return { atk: round(p.atk), let: round(p.let), def: round(p.def), hea: round(p.hea) };
}

function skillsOf(lineup, role, data, joiners) {
  return Combat.side(data, {
    role: role,
    heroes: lineup.filter(Boolean).map(function (c) { return { key: c.key, levels: c.levels, widget: c.widget }; }),
    joiners: joiners
  });
}

function hasTroops(side) { return side && num(side.n[0]) + num(side.n[1]) + num(side.n[2]) > 0; }

// The answer: { lineup, stats, rows, joiners, win, battles, tried, missing, byFight }.
// opts: { kind, role, job, total, shares, foe, fallback } — foe is the engine side the sheet holds for
// the opponent, total and shares the march size and the split to try lineups at.
function pick(store, data, opts) {
  var acc = account(store, data, opts.kind, opts.job);
  var role = opts.role || 'solo';
  var shares = opts.shares || [1, 1, 1];
  var saved = acc.troops.reduce(function (sum, r) { return sum + (r.amount > 0 ? r.amount : 0); }, 0);
  var total = Math.max(0, Math.floor(num(opts.total))) || (acc.ctx.tier ? 0 : saved);
  var rows = march(acc.ctx, acc.troops, splitTotal(total, shares), opts.fallback);
  var by = LeadEngine.candidates(acc.owned, data, PER_TYPE);
  var list = LeadEngine.lineups(by);
  var joiners = role === 'solo' ? [] : acc.joiners;
  var best = null, fought = opts.foe && hasTroops(opts.foe) && total > 0;
  if (!list.length) return null;
  if (fought) {
    var seed = E.seedOf([opts.foe, total, opts.kind]);
    list.forEach(function (lineup) {
      var s = stats(acc, lineup, data), side = engineSide(rows, s, skillsOf(lineup, role, data, joiners));
      var r = E.run(side, opts.foe, BATTLES, seed);
      var left = (r.a[0] + r.a[1] + r.a[2]) / Math.max(1, r.startA[0] + r.startA[1] + r.startA[2]);
      var foeLeft = (r.b[0] + r.b[1] + r.b[2]) / Math.max(1, r.startB[0] + r.startB[1] + r.startB[2]);
      var edge = left - foeLeft;
      if (!best || r.win > best.win || (r.win === best.win && edge > best.edge)) best = { lineup: lineup, stats: s, win: r.win, edge: edge, battles: r.battles };
    });
  } else {
    var top = [by.inf[0], by.cav[0], by.arc[0]];
    best = { lineup: top, stats: stats(acc, top, data), win: null, battles: 0 };
  }
  return {
    lineup: best.lineup, stats: best.stats, rows: rows, joiners: joiners,
    win: best.win, battles: best.battles, tried: fought ? list.length : 0,
    missing: acc.missing, byFight: !!fought
  };
}

const api = { CONTEXTS: CONTEXTS, account: account, stats: stats, march: march, splitTotal: splitTotal, typeRows: typeRows, engineSide: engineSide, pick: pick };
export { CONTEXTS, account, stats, march, splitTotal, typeRows, engineSide, pick };
export { api as default, api as 'module.exports' };
