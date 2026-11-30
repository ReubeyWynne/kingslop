/* Generate _data/kvk_stat_values.json: what +1% of each troop stat is worth in each kind of fight.

   node .dsh/kvk-stat-values.mjs [battles per cell, default 3000]

   - The PvP fights (rally lead, garrison lead, home defence) run through the same path as the
     Simulator page: the leader's three heroes with skills and widget, four joiner first skills,
     and round-by-round battles. Each side's troop mix is the best one a 10% sweep finds,
     alternating twice between the two sides, so the values never depend on a report's mix.
   - A stat's value is the change in (own survivors − enemy survivors) as a share of the own army
     when the stat rises 20 points, averaged over seeds 7, 11 and 13 and reported per point.
   - Bear Trap uses the engine's exact Bear model: the army split evenly over the Bear rallies,
     1,000 infantry in each, and no rally above the 100,000 cap. Its value is % more damage.
   - The reference account is one Bear-lead player on day 184 of a server (T10, TG4). The page
     scales each fight so its best stat is 10, so it uses the shape of each row, not its size. */
import fs from 'node:fs';
import E from '../js/battle-engine.mjs';
import CS from '../js/combat.mjs';

const ROOT = new URL('../', import.meta.url);
const DATA = JSON.parse(fs.readFileSync(new URL('_data/combat.json', ROOT), 'utf8'));
const BATTLES = Math.max(100, Number(process.argv[2]) || 3000);
const SEEDS = [7, 11, 13];
const KEYS = ['atk', 'let', 'def', 'hea'];
const OV = { atk: [221, 158.6, 183.5], let: [205.6, 185.2, 245.1], def: [203.8, 159.6, 184.5], hea: [206.8, 167.7, 245.8] };
const ARMY = { inf: 249121, cav: 220607, arc: 444376 };
const RALLIES = 7, TOKEN = 1000, CAP = 100000, STEP = 20;
const hero = (key, levels, widget) => ({ key, levels, widget });
const LINEUP = {
  rally: { role: 'rally', heroes: [hero('amadeus', [4, 4, 4], 6), hero('petra', [5, 5, 5], 8), hero('marlin', [5, 5, 5], 10)],
    joiners: [{ key: 'chenko', level: 5 }, { key: 'chenko', level: 5 }, { key: 'amane', level: 5 }, { key: 'amane', level: 5 }] },
  garrison: { role: 'defender', heroes: [hero('zoe', [5, 5, 5], 4), hero('hilde', [4, 4, 4], 5), hero('saul', [5, 5, 5], 1)],
    joiners: [{ key: 'gordon', level: 5 }, { key: 'howard', level: 5 }, { key: 'fahd', level: 5 }, { key: 'quinn', level: 5 }] },
  home: { role: 'defender', heroes: [hero('zoe', [5, 5, 5], 4), hero('hilde', [4, 4, 4], 5), hero('saul', [5, 5, 5], 1)], joiners: [] }
};
let battles = 0;

function side(lineup, n, bump) {
  const s = { n, tier: [10, 10, 10], tg: [4, 4, 4], atk: [...OV.atk], let: [...OV.let], def: [...OV.def], hea: [...OV.hea], skills: CS.side(DATA, lineup) };
  if (bump) s[bump.k][bump.t] += bump.d;
  return s;
}
const split = (total, f) => { const i = Math.round(total * f[0]), c = Math.round(total * f[1]); return [i, c, Math.max(0, total - i - c)]; };
const sum = (a) => a[0] + a[1] + a[2];
const round = (n, d = 3) => Number(n.toFixed(d));

function fight(me, foe, attacking, count, seed) {
  const r = attacking ? E.run(me, foe, count, seed) : E.run(foe, me, count, seed);
  battles += r.battles;
  return { own: attacking ? r.a : r.b, enemy: attacking ? r.b : r.a, win: attacking ? r.win : 1 - r.win };
}
function sweep(mine, total, foe, attacking, seed) {
  let best = null;
  for (const cell of E.grid({ step: 0.1 }).cells) {
    const f = cell.map((v) => v / 10), r = fight(side(mine, split(total, f)), foe, attacking, 150, seed);
    const score = r.win * 10 + (sum(r.own) - sum(r.enemy)) / total;
    if (!best || score > best.score) best = { f, score };
  }
  return best.f;
}
function optimise(mine, myTotal, theirs, theirTotal, attacking) {
  let mix = [0.5, 0.2, 0.3], foeMix = [0.6, 0.2, 0.2];
  for (let pass = 0; pass < 2; pass++) {
    mix = sweep(mine, myTotal, side(theirs, split(theirTotal, foeMix)), attacking, 11 + pass);
    foeMix = sweep(theirs, theirTotal, side(mine, split(myTotal, mix)), !attacking, 23 + pass);
  }
  return { mix, foeMix };
}
function pvp(mine, myTotal, theirs, theirTotal, attacking) {
  const { mix, foeMix } = optimise(mine, myTotal, theirs, theirTotal, attacking);
  const foe = side(theirs, split(theirTotal, foeMix)), n = split(myTotal, mix);
  const measure = (bump) => {
    let margin = 0, win = 0;
    for (const seed of SEEDS) {
      const r = fight(side(mine, n, bump), foe, attacking, BATTLES, seed);
      margin += (sum(r.own) - sum(r.enemy)) / myTotal / SEEDS.length;
      win += r.win / SEEDS.length;
    }
    return { margin, win };
  };
  const base = measure(null), values = {};
  for (const k of KEYS) for (let t = 0; t < 3; t++) values[k + t] = round(100 * (measure({ k, t, d: STEP }).margin - base.margin) / STEP);
  return { mix: mix.map((v) => round(v, 2)), foeMix: foeMix.map((v) => round(v, 2)), win: round(base.win), values };
}

const mean = (r) => (typeof r === 'number' ? r : r.mean);
function bear() {
  const n = [TOKEN, Math.round(ARMY.cav / RALLIES), Math.round(ARMY.arc / RALLIES)];
  const at = (bump) => mean(E.bearExpect(side(LINEUP.rally, n, bump)));
  const base = at(null), values = {};
  for (const k of KEYS) for (let t = 0; t < 3; t++) values[k + t] = round(100 * (at({ k, t, d: STEP }) / base - 1) / STEP);
  const byType = E.bearExpect(side(LINEUP.rally, n)).byType;
  const total = byType ? byType.reduce((a, b) => a + b, 0) : 0;
  return { perRally: n, damage: Math.round(base), values, shares: total ? byType.map((v) => round(v / total, 4)) : null };
}

const fights = {
  rally: pvp(LINEUP.rally, 1e6, LINEUP.garrison, 1e6, true),
  garrison: pvp(LINEUP.garrison, 1e6, LINEUP.rally, 1e6, false),
  city: pvp(LINEUP.home, sum([ARMY.inf, ARMY.cav, ARMY.arc]), LINEUP.rally, 1e6, false)
};
const out = {
  _note: 'Generated by .dsh/kvk-stat-values.mjs. Value of +1% per troop (0 infantry, 1 cavalry, 2 archers) and stat. PvP: change in (own − enemy survivors) as % of own army. bear: % more Bear damage.',
  reference: { tier: 10, tg: 4, overview: OV, army: ARMY, rallies: RALLIES, token: TOKEN, cap: CAP },
  battles, battlesPerCell: BATTLES * SEEDS.length,
  bear: bear(), ...fights
};
// One compact line per key keeps the generated diff readable.
fs.writeFileSync(new URL('_data/kvk_stat_values.json', ROOT), '{\n' + Object.entries(out).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}\n');
console.log(`kvk stat values: ${battles} battles`);
