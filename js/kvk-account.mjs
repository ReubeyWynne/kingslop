/* The KvK planner's reading of an account: how each troop type is built, which roles the save
   points to, what +1% of each stat is worth for those roles, what more archers add to Bear Trap,
   and what to hold or stop feeding.

   - Stat values come from _data/kvk_stat_values.json (.dsh/kvk-stat-values.mjs): the battle
     simulator's change in outcome per +1% in Bear Trap, a rally you lead, a garrison you lead and
     home defence. Each fight is scaled so its best stat is 10, then the fights are mixed by role.
     Joining a rally adds nothing to a stat's value, because a rally fights with its leader's stats.
   - Bear Trap splits the whole army evenly over the Bear rallies, each with a token of infantry and
     none above the rally cap. Damage grows with the square root of each troop type's count, so
     extra archers fill each rally's spare room, then push cavalry out.
   - Roles come from the save with the evidence for each, and the player can change them. */
import { confirmed, troopKey } from '../packages/kingshot/ledger/schema.mjs';
import heroData from '../_data/heroes.json' with { type: 'json' };
import { STAR_STEPS } from './hero-spend.mjs';
import sims from '../_data/kvk_stat_values.json' with { type: 'json' };

var TYPES = ['inf', 'cav', 'arc'];
var STATS = ['atk', 'let', 'def', 'hea'];
var OVERVIEW = { atk: 'attack', let: 'lethality', def: 'defense', hea: 'health' };
var FIGHTS = ['bear', 'rally', 'garrison', 'city'];
var ROLES = ['bear', 'rally', 'garrison', 'joiner'];
var FOCUS = ['bear', 'save', 'pvp'];
var SPENDING = ['less', 'same', 'more'];
var RALLIES = sims.reference.rallies, TOKEN = sims.reference.token, CAP = sims.reference.cap;
// The Hero Roulette (research/kvk/hero-roulette.md): 8,000 points a spin on two scoring days,
// at most 150 spins a day, 1,500 gems a spin or 13,500 for ten, chests up to 120 spins.
var ROULETTE = { points: 8000, daily: 150, days: 2, single: 1500, ten: 13500, chests: [5, 15, 35, 70, 120] };
var SPINS = { less: 0, same: 120, more: ROULETTE.daily * ROULETTE.days };
var GEAR = ['helm', 'gloves', 'chest', 'boots'];

// Each fight's values scaled so its best stat is 10; a stat that lowers the outcome counts as 0.
var SCALED = {};
FIGHTS.forEach(function (fight) {
  var values = sims[fight].values, top = Math.max.apply(null, Object.keys(values).map(function (k) { return values[k]; }));
  SCALED[fight] = {};
  Object.keys(values).forEach(function (k) { SCALED[fight][k] = top > 0 ? Math.max(0, values[k]) / top * 10 : 0; });
});

function mean(list) { return list.length ? list.reduce(function (a, b) { return a + b; }, 0) / list.length : null; }
function level(record) { return record && typeof record.level === 'number' ? record.level : null; }
function tgOf(value) { var m = /^TG ?(\d+)/.exec(value || ''); return m ? Number(m[1]) : 0; }

// Troops owned per type, from the troop counts in the save (any tier and Truegold level).
function army(snapshot) {
  var out = { inf: null, cav: null, arc: null };
  Object.keys(snapshot.inventory || {}).forEach(function (key) {
    var at = troopKey(key), amount = confirmed(snapshot, key);
    if (at && amount !== null) out[at.type] = (out[at.type] || 0) + amount;
  });
  return out;
}

/* How each troop type is built: troops, hero gear (red pieces and the mean level), governor
   charms and governor gear (mean levels). A part never recorded is null. */
function build(snapshot) {
  var troops = army(snapshot), pieces = (snapshot.heroGear && snapshot.heroGear.pieces) || {};
  var gov = (snapshot.governorGear && snapshot.governorGear.pieces) || {}, charms = (snapshot.governorCharms && snapshot.governorCharms.slots) || {};
  var out = {};
  TYPES.forEach(function (t) {
    var gear = GEAR.map(function (slot) { return pieces[t + '-' + slot]; }).filter(Boolean);
    var charmLevels = Object.keys(charms).filter(function (k) { return k.indexOf(t + '-') === 0; }).map(function (k) { return level(charms[k]); }).filter(function (n) { return n !== null; });
    var govLevels = [1, 2].map(function (n) { return level(gov[t + '-' + n]); }).filter(function (n) { return n !== null; });
    out[t] = {
      troops: troops[t],
      red: gear.length ? gear.filter(function (p) { return p.quality === 'red'; }).length : null,
      gear: gear.length ? mean(gear.map(function (p) { return p.level || 0; })) : null,
      charms: mean(charmLevels), governor: mean(govLevels)
    };
  });
  return out;
}

/* Roles the save points to, each with its evidence. Bear lead: archer attack and lethality lead
   the other troops by 8% or more, or archer charms sit a level or more above the rest. Garrison
   lead: infantry defence and health lead every attack pair. Rally lead: attack and lethality
   are even across troops. Everyone joins rallies, so joiner is always on. */
function infer(snapshot) {
  var ov = snapshot.combat && snapshot.combat.overview, built = build(snapshot), roles = [], evidence = [];
  if (ov && TYPES.every(function (t) { return ov[t]; })) {
    var hit = {}, hold = ov.inf.defense + ov.inf.health;
    TYPES.forEach(function (t) { hit[t] = ov[t].attack + ov[t].lethality; });
    var other = Math.max(hit.inf, hit.cav), lead = hit.arc / other;
    if (lead >= 1.08) { roles.push('bear'); evidence.push({ id: 'arcLead', n: Math.round((lead - 1) * 100) }); }
    if (hold >= Math.max(hit.inf, hit.cav, hit.arc)) { roles.push('garrison'); evidence.push({ id: 'infHold' }); }
    if (Math.min(hit.inf, hit.cav, hit.arc) / Math.max(hit.inf, hit.cav, hit.arc) >= 0.92 && roles.indexOf('bear') === -1) { roles.push('rally'); evidence.push({ id: 'even' }); }
  }
  var charm = { inf: built.inf.charms, cav: built.cav.charms, arc: built.arc.charms };
  if (charm.arc !== null && charm.inf !== null && charm.cav !== null && charm.arc >= Math.max(charm.inf, charm.cav) + 1) {
    if (roles.indexOf('bear') === -1) roles.push('bear');
    evidence.push({ id: 'arcCharms', arc: charm.arc, rest: Math.max(charm.inf, charm.cav) });
  }
  roles.push('joiner');
  var tg = tgOf(snapshot.buildings && snapshot.buildings.levels && snapshot.buildings.levels['town-center']);
  if (tg) evidence.push({ id: 'tg', n: tg });
  return { roles: ROLES.filter(function (r) { return roles.indexOf(r) !== -1; }), evidence: evidence };
}

/* How much each fight counts: each led role counts fully, home defence a little for everyone.
   Focus moves weight between Bear and PvP; spending less leans on the cheaper Bear gains. */
function mix(roles, focus, spending) {
  var has = function (r) { return roles.indexOf(r) !== -1; };
  var w = { bear: has('bear') ? 1 : 0, rally: has('rally') ? 1 : 0, garrison: has('garrison') ? 1 : 0, city: 0.35 };
  if (focus === 'bear') { w.bear *= 1.6; w.city *= 0.6; }
  if (focus === 'pvp') { w.bear *= 0.5; w.city *= 1.8; w.rally *= 1.4; w.garrison *= 1.4; }
  var pvp = { less: 0.7, same: 1, more: 1.3 }[spending] || 1;
  w.rally *= pvp; w.garrison *= pvp; w.city *= pvp;
  var total = FIGHTS.reduce(function (a, f) { return a + w[f]; }, 0) || 1;
  FIGHTS.forEach(function (f) { w[f] /= total; });
  return w;
}

// The value of +1% on each troop and stat for a mix, scaled so the best cell is 10.
function values(weights) {
  var raw = {}, top = 0;
  TYPES.forEach(function (t, i) {
    STATS.forEach(function (s) {
      var v = FIGHTS.reduce(function (a, f) { return a + weights[f] * SCALED[f][s + i]; }, 0);
      raw[t + '-' + s] = v; top = Math.max(top, v);
    });
  });
  Object.keys(raw).forEach(function (k) { raw[k] = top > 0 ? raw[k] / top * 10 : 0; });
  return raw;
}
function typeValue(grid, t) { return mean(STATS.map(function (s) { return grid[t + '-' + s]; })); }

/* Bear Trap with more archers: each rally holds army ÷ rallies of archers and cavalry plus the
   token infantry, up to the cap. Returns the % more damage for `extra` archers, from the
   simulated damage shares and the square-root law. */
function bear(troops, rallies) {
  rallies = Math.max(1, Math.round(rallies || RALLIES));
  if (!troops || !troops.arc || troops.cav === null) return null;
  var a0 = troops.arc / rallies, c0 = (troops.cav || 0) / rallies, shares = sims.bear.shares;
  var size = function (arc, cav) { var a = Math.min(arc, CAP - TOKEN), c = Math.max(0, Math.min(cav, CAP - TOKEN - a)); return [a, c]; };
  var base = size(a0, c0);
  function gain(extra) {
    var next = size(a0 + extra / rallies, c0);
    return 100 * (shares[2] * (Math.sqrt(next[0] / base[0]) - 1) + (base[1] ? shares[1] * (Math.sqrt(next[1] / base[1]) - 1) : 0));
  }
  var room = Math.max(0, (CAP - TOKEN - base[0] - base[1]) * rallies);
  return { rallies: rallies, perRally: { inf: TOKEN, cav: Math.round(base[1]), arc: Math.round(base[0]) }, room: Math.round(room), gain: gain, attack: sims.bear.values.atk2 };
}

// Spins a gem balance buys, ten at a time first, and what `spins` cost after the free ones.
function rouletteCost(spins, free) { var paid = Math.max(0, spins - (free || 0)); return Math.floor(paid / 10) * ROULETTE.ten + (paid % 10) * ROULETTE.single; }
function roulette(snapshot, spending) {
  var gems = confirmed(snapshot, 'gems'), chips = confirmed(snapshot, 'lucky-chip') || 0, free = chips + ROULETTE.days;
  var want = Math.max(free, SPINS[spending] === undefined ? SPINS.same : SPINS[spending]), spins = want;
  if (gems !== null) { while (spins > free && rouletteCost(spins, free) > gems) spins -= 1; }
  var chests = ROULETTE.chests.filter(function (n) { return spins >= n; }).length;
  return { gems: gems, chips: chips, free: free, spins: spins, cost: rouletteCost(spins, free), points: spins * ROULETTE.points, chests: chests,
    days: [Math.min(ROULETTE.daily, Math.ceil(spins / 2)), spins - Math.min(ROULETTE.daily, Math.ceil(spins / 2))] };
}

/* What to hold for later and what to stop feeding.
   - Mythic General Shards wait for the next generation, never a Hero Roulette hero: its infantry
     hero when no recent infantry hero is maxed, its cavalry hero for Bear leads or players with a
     maxed infantry hero, both for garrison leads or a PvP focus.
   - Truegold waits for the next Truegold level while the Town Centre is below TG 10.
   - Gems past the roulette's last chest only buy points.
   - Governor gear and red hero gear on a troop type worth well under the best one. */
var WHEEL = ['saul', 'zoe', 'petra', 'rosa', 'longfei', 'sophia', 'weewoo', 'diego', 'bayar'];
var HEROES = (heroData.heroes || heroData).filter(function (h) { return h.rarity === 'legendary'; });
function nextGeneration(snapshot) {
  var roster = (snapshot.heroes && snapshot.heroes.roster) || {};
  var owned = HEROES.filter(function (h) { var r = roster[h.key]; return r && r.stars; }).map(function (h) { return h.generation; });
  var gen = owned.length ? Math.max.apply(null, owned) + 1 : 1;
  return HEROES.filter(function (h) { return h.generation === gen && WHEEL.indexOf(h.key) === -1; });
}
function holds(snapshot, roles, focus, grid, spending) {
  var out = [], roster = (snapshot.heroes && snapshot.heroes.roster) || {};
  var shards = confirmed(snapshot, 'mythic-hero-shard');
  if (shards) {
    var next = nextGeneration(snapshot), maxedInf = HEROES.some(function (h) { return h.type === 'inf' && h.generation >= 2 && roster[h.key] && roster[h.key].stars >= 30; });
    var inf = next.find(function (h) { return h.type === 'inf'; }), cav = next.find(function (h) { return h.type === 'cav'; }), picks = [];
    var both = roles.indexOf('garrison') !== -1 || focus === 'pvp';
    if (inf && (both || !maxedInf)) picks.push(inf.key);
    if (cav && (both || maxedInf || roles.indexOf('bear') !== -1)) picks.push(cav.key);
    // Shards from the hero's current stars to 4★ (star index 24), the step the advice aims at.
    var cost = picks.reduce(function (a, key) { var from = (roster[key] && roster[key].stars) || 0; return a + STAR_STEPS.slice(from, 24).reduce(function (x, y) { return x + y; }, 0); }, 0);
    if (picks.length) out.push({ kind: 'hold', id: 'shards', have: shards, heroes: picks, generation: next[0].generation, cost: cost });
  }
  var truegold = confirmed(snapshot, 'truegold'), tg = tgOf(snapshot.buildings && snapshot.buildings.levels && snapshot.buildings.levels['town-center']);
  if (truegold && tg && tg < 10) out.push({ kind: 'hold', id: 'truegold', have: truegold, next: tg + 1 });
  var wheel = roulette(snapshot, spending);
  if (wheel.gems !== null && spending !== 'more' && wheel.gems > wheel.cost) out.push({ kind: 'hold', id: 'gems', have: wheel.gems - wheel.cost, spins: wheel.spins });
  if (grid) {
    var built = build(snapshot), best = TYPES.slice().sort(function (a, b) { return typeValue(grid, b) - typeValue(grid, a); })[0];
    TYPES.forEach(function (t) {
      if (t === best || typeValue(grid, t) > typeValue(grid, best) * 0.6) return;
      var ratio = typeValue(grid, best) / Math.max(0.1, typeValue(grid, t));
      if (built[t].governor !== null && built[best].governor !== null && built[t].governor > built[best].governor) out.push({ kind: 'over', id: 'governor', troop: t, best: best, level: built[t].governor, bestLevel: built[best].governor, ratio: ratio });
      if (built[t].red && built[best].red !== null && built[best].red < 4) out.push({ kind: 'over', id: 'gear', troop: t, best: best, red: built[t].red, bestRed: built[best].red, ratio: ratio });
    });
  }
  return out;
}

var api = { TYPES: TYPES, STATS: STATS, OVERVIEW: OVERVIEW, FIGHTS: FIGHTS, ROLES: ROLES, FOCUS: FOCUS, SPENDING: SPENDING, RALLIES: RALLIES, CAP: CAP, ROULETTE: ROULETTE,
  sims: sims, army: army, build: build, infer: infer, mix: mix, values: values, typeValue: typeValue, bear: bear, roulette: roulette, rouletteCost: rouletteCost, nextGeneration: nextGeneration, holds: holds };
export { TYPES, STATS, OVERVIEW, FIGHTS, ROLES, FOCUS, SPENDING, RALLIES, CAP, ROULETTE, sims, army, build, infer, mix, values, typeValue, bear, roulette, rouletteCost, nextGeneration, holds };
export { api as default, api as 'module.exports' };
