/* mystic-plan.mjs — your best three squads for one Mystic Trial stage, from your save.
   An ES module with no DOM: the Battle Simulator bundles it and .dsh/mystic-plan-check.cjs
   requires it in Node.

   A stage comes from _data/mystic-stages.json (mined from the game client's climbtower
   tables; .dsh/build-mystic-stages.py): up to three enemy squads, each with its troops,
   its twelve Bonus Details values and its heroes. Your side comes from the save through
   js/sim-account.mjs, with the room's rules (the Coliseum counts heroes, hero gear and
   widgets on the trial's Level 10 troops; the Spire counts the whole build on your own
   troops, and your pets' enemy-down skills land on the enemy).

   The search, in three steps, each cheap enough for a phone:
     1. every lineup of your strongest heroes per troop type, fought one-against-one
        against each enemy squad at the room's starting ratio;
     2. the best three lineups that share no hero, strongest first;
     3. each chosen squad's troop mix swept on a 10% grid against the enemy squads,
     then the whole stage fought as a relay (js/mystic-relay.mjs) for the clear chance. */
import E from './battle-engine.mjs';
import Combat from './combat.mjs';
import LeadEngine from './lead-engine.mjs';
import SimAccount from './sim-account.mjs';
import Relay from './mystic-relay.mjs';

var BASE_SQUAD = 150000;     // every room's squad before the room's own capacity bonus
var DUEL = 24, MIX = 12, RUNS = 300;
var START = { coliseum: [50, 10, 40], spire: [50, 15, 35] };

function num(x) { x = +x; return isFinite(x) ? x : 0; }

// An enemy squad as the engine takes it. data maps hero keys to skills; pets are your
// pets' layer, whose enemy-down skills cut the enemy's stats (Spire only).
function enemySide(squad, data, pets) {
  var stats = { atk: squad.atk.slice(), let: squad.let.slice(), def: squad.def.slice(), hea: squad.hea.slice() };
  if (pets) stats = LeadEngine.layered(stats, { city: LeadEngine.blank(), pet: LeadEngine.blank() }, { city: LeadEngine.blank(), pet: pets });
  return {
    n: squad.n.slice(), tier: squad.tier.slice(), tg: squad.tg.slice(),
    atk: stats.atk, let: stats.let, def: stats.def, hea: stats.hea,
    skills: Combat.side(data, { role: 'solo', heroes: (squad.heroes || []).filter(function (h) { return data.heroSkills[h.key]; }) })
  };
}

function shared(a, b) {
  return a.some(function (x) { return x && b.some(function (y) { return y && y.key === x.key; }); });
}

// Your plan for one stage. opts: { stage, size } — size is your squad size (150,000 plus the
// room's capacity bonus); left out, the base 150,000.
function plan(store, data, opts) {
  var stage = opts.stage, kind = stage.room === 'spire' ? 'spire' : 'coliseum';
  var acc = SimAccount.account(store, data, kind);
  var size = Math.max(1, Math.floor(num(opts.size))) || BASE_SQUAD;
  var foes = stage.squads.map(function (s) { return enemySide(s, data, kind === 'spire' ? acc.pets : null); });
  var by = LeadEngine.candidates(acc.owned, data, 4), list = LeadEngine.lineups(by);
  if (!list.length) return null;
  var start = SimAccount.splitTotal(size, START[kind]);
  var seed = E.seedOf([stage.id, size]);

  function side(lineup, counts) {
    var rows = SimAccount.march(acc.ctx, acc.troops, counts);
    var skills = Combat.side(data, { role: 'solo', heroes: lineup.filter(Boolean).map(function (c) { return { key: c.key, levels: c.levels, widget: c.widget }; }) });
    return SimAccount.engineSide(rows, SimAccount.stats(acc, lineup, data), skills);
  }
  // Wins against each enemy squad, summed, then your troops left less theirs.
  function strength(you, battles, salt) {
    var win = 0, left = 0;
    foes.forEach(function (foe, k) {
      var r = E.run(you, foe, battles, seed + salt + k * 131);
      win += r.win; left += r.a[0] + r.a[1] + r.a[2] - (r.b[0] + r.b[1] + r.b[2]);
    });
    // Troops left on both sides break ties, so a squad that cannot win still picks the mix that
    // wears the enemy down most for the squads after it.
    return win + left / (size * foes.length * 1000);
  }

  // 1. Every lineup, at the starting ratio.
  var scored = list.map(function (lineup, i) { return { lineup: lineup, score: strength(side(lineup, start), DUEL, i * 7) }; });
  scored.sort(function (a, b) { return b.score - a.score; });
  // 2. The best three that share no hero. The game unlocks squads by stage, but you may
  //    always field as many as the enemy does.
  var want = Math.max(1, Math.min(3, stage.squads.length > 1 ? 3 : stage.yours || 3)), picked = [];
  scored.forEach(function (s) { if (picked.length < want && !picked.some(function (p) { return shared(p.lineup, s.lineup); })) picked.push(s); });
  // 3. Each squad's mix.
  var cells = E.grid({ step: 0.1, minInf: 0, maxInf: 1, minCav: 0, maxCav: 1, total: size }).cells;
  var squads = picked.map(function (p, q) {
    var best = null;
    cells.forEach(function (cell, c) {
      var counts = SimAccount.splitTotal(size, cell);
      var s = strength(side(p.lineup, counts), MIX, 1000 + q * 9973 + c * 17);
      if (!best || s > best.score) best = { counts: counts, score: s };
    });
    return { lineup: p.lineup, counts: best.counts, mix: best.counts.map(function (n) { return n / size; }), side: side(p.lineup, best.counts) };
  });
  var r = Relay.odds(squads.map(function (s) { return s.side; }), foes, RUNS, seed + 7);
  return { stage: stage, size: size, squads: squads, win: r.win, left: r.left, runs: r.runs, missing: acc.missing };
}

// ── The stage table (js/mystic-stages.json) ──
// stages: id → [label, [[monsterId, [heroId…]] per squad]]; monsters: troops [tier, TG, count]
// per type and the sixteen stat keys 10101–10116 in % (per type attack, defence, lethality,
// health, then the all-troops row, which adds to every type); heroes: key, stars, skill levels
// in slot order, widget level.
var ROOMS = { 1: 'coliseum', 6: 'spire' };
function roomOf(id) { return ROOMS[Math.floor(id / 10000)] || null; }
// "29-5" for stage 10285: ten stages to a chapter.
function label(id) { var n = id % 10000, chapter = Math.ceil(n / 10); return n ? chapter + '-' + (n - (chapter - 1) * 10) : ''; }
// The stage id for a typed label in a room ("29-5" in the Coliseum → 10285).
function idOf(room, text) {
  var m = /^\s*(\d{1,3})\s*[-–.]\s*(\d{1,2})\s*$/.exec(String(text || '')), base = room === 'spire' ? 60000 : room === 'coliseum' ? 10000 : 0;
  if (!m || !base || +m[2] < 1 || +m[2] > 10 || +m[1] < 1) return null;
  return base + (+m[1] - 1) * 10 + +m[2];
}
function stageOf(table, id) {
  var row = table && table.stages && table.stages[String(id)];
  if (!row || !roomOf(id)) return null;
  var squads = row[1].map(function (team) {
    var m = table.monsters[String(team[0])];
    if (!m) return null;
    var st = m.stats, all = function (k) { return num(st[12 + k]); };
    var pick = function (k) { return [0, 1, 2].map(function (t) { return num(st[t * 4 + k]) + all(k); }); };
    return {
      n: m.troops.map(function (r) { return r[2]; }), tier: m.troops.map(function (r) { return r[0]; }), tg: m.troops.map(function (r) { return r[1]; }),
      atk: pick(0), def: pick(1), let: pick(2), hea: pick(3),
      heroes: (team[1] || []).map(function (h) {
        var hero = table.heroes[String(h)];
        // A skill the table leaves out is not learned yet: level 0, never js/combat.mjs's default 5.
        return hero && hero.key ? { key: hero.key, levels: [0, 1, 2].map(function (i) { return num((hero.skills || [])[i]); }), widget: hero.widget || 0 } : null;
      }).filter(Boolean)
    };
  }).filter(Boolean);
  return squads.length ? { id: id, label: row[0], room: roomOf(id), squads: squads } : null;
}

const api = { BASE_SQUAD: BASE_SQUAD, enemySide: enemySide, plan: plan, stageOf: stageOf, roomOf: roomOf, label: label, idOf: idOf };
export { BASE_SQUAD, enemySide, plan, stageOf, roomOf, label, idOf };
export { api as default, api as 'module.exports' };
