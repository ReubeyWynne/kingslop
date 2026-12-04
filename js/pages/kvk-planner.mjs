/* The KvK planner page: the save read as an account (how each troop is built, the roles it
   points to), what +1% of each stat is worth for those roles, what to hold and what to stop
   feeding, the moves ranked by what they build for good, and the points they score.
   kvk-planner/index.html binds to it with x-data="kvkPlanner" on <main>. The account reading is
   js/kvk-account.mjs, points are the Town Centre's (js/town-centre-engine.mjs) and the routes
   are js/kvk-plan.mjs. The player's choices live in preferences.kvk.plan. */
import { Alpine, words } from '../alpine.mjs';
import K from '../kvk-plan.mjs';
import { confirmed } from '../../packages/kingshot/ledger/schema.mjs';
import A from '../kvk-account.mjs';
import Town from '../town-centre-engine.mjs';
import rules from '../event-rules.mjs';
import HeroPoints from '../hero-points.mjs';
import MasterPoints from '../master-points.mjs';

const EN = {
  'event.prep': 'KvK prep', 'event.sg': 'Strongest Governor', opens: 'day 1 on {date}', today: 'on now',
  dayLabel: 'Day {n}', none: 'Nothing in your save scores in this event yet.', missing: 'Missing from your save ({n})',
  'Troop.inf': 'Infantry', 'Troop.cav': 'Cavalry', 'Troop.arc': 'Archers', 'troop.inf': 'infantry', 'troop.cav': 'cavalry', 'troop.arc': 'archers',
  'stat.atk': 'Attack', 'stat.let': 'Lethality', 'stat.def': 'Defence', 'stat.hea': 'Health',
  'cell.tg': 'Town Centre', 'cell.troops': 'Troops', 'cell.gems': 'Gems', 'cell.shards': 'Mythic General Shards',
  'build.aria': 'How each troop type is built', 'col.troops': 'Troops', 'col.gear': 'Hero gear', 'col.charms': 'Charms', 'col.governor': 'Gov. gear',
  'build.red': '{n} red', 'build.level': 'Lv {n}', unknown: '?',
  'role.bear': 'Bear lead', 'role.rally': 'Rally lead', 'role.garrison': 'Garrison lead', 'role.joiner': 'Joiner', fromSave: 'save',
  'focus.bear': 'More Bear', 'focus.save': 'As my save reads', 'focus.pvp': 'Towards PvP',
  'spending.less': 'Less', 'spending.same': 'The same', 'spending.more': 'More',
  'verdict.one': 'Your save reads as a {a}.', 'verdict.two': 'Your save reads as a {a} who also plays {b}.', 'verdict.none': 'Record your Bonus Overview and charms to read your roles.',
  'ev.arcLead': 'Archer attack and lethality are {n}% ahead of your other troops.', 'ev.infHold': 'Infantry defence and health lead every attack pair.',
  'ev.even': 'Attack and lethality are even across your troops.', 'ev.arcCharms': 'Archer charms average level {arc}, against {rest} on the rest.', 'ev.tg': 'Town Centre TG {n}: Truegold is what a joiner brings.',
  'ev.joinerAlways': 'Everyone joins rallies, so joining is always on.',
  'heat.aria': 'What +1% of each stat is worth, out of 10', 'fight.bear': 'Bear Trap', 'fight.rally': 'Rally lead', 'fight.garrison': 'Garrison', 'fight.city': 'Home defence', mixPart: '{name} {n}%',
  'bear.title': 'More archers for Bear Trap', 'bear.cellRoom': 'Room for more archers in {n} rallies', 'bear.cellAdd': 'Bear damage with {n} more archers', 'bear.cellAttack': 'Bear damage with +1% archer attack', 'bear.gain': '+{n}%',
  'bear.per': 'Each rally: {inf} infantry, {cav} cavalry and {arc} archers, {total} of the 100,000 cap.', 'bear.unknown': 'Import a capture or record your troops in the simulator to see your rallies.',
  'hold.shards': 'Mythic General Shards', 'hold.shardsWhy': 'For {heroes} in Gen {gen}. Never on Hero Roulette heroes.', 'hold.shardsFig': '{cost} of {have}',
  'hold.truegold': 'Truegold', 'hold.truegoldWhy': 'For TG {n}, which joiners bring to every rally.',
  'hold.gems': 'Gems past the roulette', 'hold.gemsWhy': 'After {n} spins, gems only buy points.',
  'over.governor': '{Troop} governor gear', 'over.governorWhy': 'For your roles, {best} stats are worth {n}× as much. Level {best} gear next.', 'Kind.inf': 'Infantry', 'Kind.cav': 'Cavalry', 'Kind.arc': 'Archer', 'kind.inf': 'infantry', 'kind.cav': 'cavalry', 'kind.arc': 'archer',
  'over.gear': 'Red {troop} hero gear', 'over.gearWhy': 'Your {best} gear is not all red yet, and {best} stats are worth {n}× as much.',
  'move.troops': 'Train troops', 'move.research': 'Research', 'move.buildings': 'Buildings and Truegold', 'move.heroes': 'Hero stars and widgets', 'move.gear': 'Hero gear',
  'move.governor': 'Governor gear and charms', 'move.masters': 'Masters', 'move.pets': 'Pets', 'move.general': 'General speedups', 'move.healing': 'Healing', 'move.other': 'Other items',
  'move.roulette': 'Hero Roulette', 'move.rouletteDetail': '{spins} spins, {gems} gems, {chests} of 5 chests',
  'move.arcBear': 'archers add {n}% Bear damage',
  'gain.troops': '{n} T{tier} troops', 'gain.building': '{name} {from} → {to}', 'gain.stars': '{name} {from} → {to}', 'gain.widget': '{name} widget {from} → {to}',
  'gain.gear': '{n} enhancement steps', 'gain.governor': '+{n}% {troop} {stats}', 'gain.class': '{name}: {class}', 'gain.study': '{name} Special Research {from} → {to}',
  'gain.skills': '{name}: {n} skill levels', 'gain.rolls': '{n} rolls of {mark}', 'keep.research': 'levels on the Research plan', 'keep.general': 'levels of whatever you speed up',
  'keep.healing': 'nothing new', 'keep.other': '—', 'stat.attack': 'attack', 'stat.lethality': 'lethality', 'stat.defense': 'defence', 'stat.health': 'health',
  'mark.advanced-taming-mark': 'Advanced Taming Marks', 'mark.common-taming-mark': 'Common Taming Marks',
  'wheel.spins': 'spins that score', 'wheel.points': 'points', 'wheel.gems': 'of {n} gems', 'wheel.chests': 'chests',
  onDay: 'on day {n}', onDays: 'on days {n}', speedup: '{kind} speedups', saved: 'Saved', saveFailed: 'Could not save', and: ' and '
};
// Each route's share of the day bars takes one shade of the signal colour.
const SHADE = { buildings: 100, troops: 82, heroes: 66, gear: 54, governor: 44, research: 36, pets: 30, masters: 26, roulette: 72, general: 20, healing: 14, other: 12 };
// How each move builds the account, out of 10, from the stat values: what a route raises.
function moveScore(id, grid, roles, bear) {
  const best = Math.max(...A.TYPES.map(t => A.typeValue(grid, t)));
  const all = (stats) => A.TYPES.reduce((a, t) => a + stats.reduce((x, s) => x + grid[t + '-' + s], 0) / stats.length, 0) / 3;
  if (id === 'troops') return roles.includes('bear') && bear ? 9 : 4;
  if (id === 'buildings') return roles.includes('joiner') ? 8 : 5;
  if (id === 'heroes') return roles.includes('bear') || roles.includes('rally') || roles.includes('garrison') ? 7 : 5;
  if (id === 'gear' || id === 'governor') return best;
  if (id === 'pets') return all(['let', 'hea']);
  if (id === 'research') return all(A.STATS);
  if (id === 'masters') return 5;
  if (id === 'roulette') return 3;
  return id === 'general' ? 3 : 1;
}
const store = () => Alpine.store('ledger').store;
let cached = { key: null, value: null };

/* The report stats widget shows the account after the prep these routes spend: governor gains
   as flat percentages, hero stars and widgets, the hero gear the hammers and mithril buy, and a
   Town Centre raised by the Truegold plan (js/report-stats-engine.mjs). */
const GOV_STATS = { gear: ['atk', 'def'], charms: ['let', 'hea'] };
function publishPrep(routes, best, label) {
  const bus = globalThis.ReportStats;
  if (!bus) return;
  const additive = {}, heroes = {}, overrides = {};
  routes.forEach(route => route.gains.forEach(g => {
    if (g.kind === 'governor') GOV_STATS[g.part].forEach(s => { (additive[g.troop] ||= {})[s] = (additive[g.troop][s] || 0) + g.percent; });
    else if (g.kind === 'stars') (heroes[g.id] ||= {}).stars = g.to;
    else if (g.kind === 'widget') (heroes[g.id] ||= {}).widget = g.to;
    else if (g.kind === 'building' && g.id === 'town-center') overrides.town = g.to;
    else if (g.kind === 'gear' && best.gear && best.gear.plan && best.gear.plan.pieces) overrides.gear = best.gear.plan.pieces;
  }));
  if (Object.keys(heroes).length) overrides.heroes = heroes;
  if (Object.keys(additive).length || Object.keys(overrides).length) bus.publish({ source: 'kvk-planner', label, additive, overviewAdditive: additive, overrides });
  else bus.clear('kvk-planner');
}

Alpine.data('kvkPlanner', () => ({
  ...words,
  event: 'prep', seal: null,
  say(key, values) { return this.t('kvkp.' + key, EN[key], values); },
  get ready() { return Alpine.store('ledger').ready; },
  get writable() { return Boolean(store()); },
  pressed(event) { return String(this.event === event); },
  when(event) {
    const now = Date.now(), at = rules.opens(event, 1, now), last = rules.days(event).length, start = rules.opens(event, last, now) - (last - 1) * rules.DAY_MS;
    if (start <= now && now < start + last * rules.DAY_MS && start < at) return this.say('today');
    return this.say('opens', { date: this.date(new Date(at)) });
  },
  get view() {
    const snapshot = Alpine.store('ledger').snapshot;
    const key = [Alpine.store('ledger').v, Alpine.store('i18n').v, this.event].join('|');
    if (cached.key !== key) cached = { key, value: snapshot ? this.work(snapshot) : this.empty() };
    return cached.value;
  },
  empty() {
    return { cells: [], build: [], buildCols: [], verdict: '', evidence: [], roles: [], focus: [], spending: [], heat: [], statNames: [], mix: [], bear: null, rallies: A.RALLIES, bearNote: '',
      hold: [], over: [], moves: [], none: this.say('none'), total: '—', days: [], routeKey: [], wheel: null, lines: [], missing: [], missingTitle: '' };
  },
  plan(snapshot) { return (snapshot.preferences && snapshot.preferences.kvk && snapshot.preferences.kvk.plan) || {}; },
  work(snapshot) {
    const saved = this.plan(snapshot), read = A.infer(snapshot);
    const roles = saved.roles || read.roles, focus = saved.focus || 'save', spending = saved.spending || 'same', rallies = saved.rallies || A.RALLIES;
    const weights = A.mix(roles, focus, spending), grid = A.values(weights), troops = A.army(snapshot), bear = A.bear(troops, rallies);
    const best = Town.forLedger(store() || globalThis.PlayerLedger.current()).best(this.event), event = this.event;
    const wheel = A.roulette(snapshot, spending);
    const routes = K.keep(snapshot, best, event);
    publishPrep(routes, best, this.say('title'));
    const missing = best.unknown.map(id => this.missingName(id)).filter((name, at, list) => list.indexOf(name) === at);
    return Object.assign({
      ...this.account(snapshot, read, roles, focus, spending, troops),
      ...this.valuesView(grid, weights, bear, rallies),
      ...this.aheadView(A.holds(snapshot, roles, focus, grid, spending)),
      moves: this.moves(routes, wheel, grid, roles, bear),
      none: this.say('none'),
      lines: best.lines.map((line, at) => ({ key: at, name: this.item(line), day: this.fmt(line.day), points: this.fmt(line.points) })),
      missing, missingTitle: this.say('missing', { n: this.fmt(missing.length) })
    }, this.pointsView(best, routes, wheel, event));
  },

  // ── Your account ──────────────────────────────────────────────────────
  account(snapshot, read, roles, focus, spending, troops) {
    const built = A.build(snapshot), tg = snapshot.buildings && snapshot.buildings.levels && snapshot.buildings.levels['town-center'];
    const total = A.TYPES.every(t => troops[t] === null) ? null : A.TYPES.reduce((a, t) => a + (troops[t] || 0), 0);
    const gems = confirmed(snapshot, 'gems'), shards = confirmed(snapshot, 'mythic-hero-shard');
    const cells = [
      tg && { id: 'tg', label: this.say('cell.tg'), value: tg },
      total !== null && { id: 'troops', label: this.say('cell.troops'), value: this.compact(total) },
      gems !== null && { id: 'gems', label: this.say('cell.gems'), value: this.fmt(gems) },
      shards !== null && { id: 'shards', label: this.say('cell.shards'), value: this.fmt(shards) }
    ].filter(Boolean);
    const most = Math.max(1, ...A.TYPES.map(t => built[t].troops || 0));
    const pips = (n, of, red) => Array.from({ length: of }, (_, at) => ({ at, on: n !== null && at < Math.round(n), red: red !== undefined && at < red }));
    const level = n => n === null ? this.say('unknown') : this.say('build.level', { n: this.num(Math.round(n * 10) / 10) });
    const build = A.TYPES.map(t => {
      const b = built[t];
      return { troop: t, name: this.say('Troop.' + t), cells: [
        { id: 'troops', pips: pips(b.troops === null ? null : b.troops / most * 5, 5), text: b.troops === null ? this.say('unknown') : this.compact(b.troops), title: b.troops === null ? '' : this.fmt(b.troops) },
        { id: 'gear', pips: pips(b.red === null ? null : 4, 4, b.red || 0), text: b.red === null ? this.say('unknown') : this.say('build.red', { n: this.fmt(b.red) }), title: level(b.gear) },
        { id: 'charms', pips: pips(b.charms === null ? null : b.charms / 16 * 6, 6), text: level(b.charms), title: '' },
        { id: 'governor', pips: pips(b.governor === null ? null : b.governor / 30 * 5, 5), text: level(b.governor), title: '' }
      ] };
    });
    const led = read.roles.filter(r => r !== 'joiner').map(r => this.say('role.' + r).toLowerCase());
    const verdict = !read.evidence.some(e => e.id !== 'tg') ? this.say('verdict.none') : led.length ? this.say('verdict.two', { a: led.join(this.say('and')), b: this.say('role.joiner').toLowerCase() }) : this.say('verdict.one', { a: this.say('role.joiner').toLowerCase() });
    const evidence = read.evidence.map(e => this.say('ev.' + e.id, { n: this.fmt(e.n), arc: this.num(Math.round(e.arc * 10) / 10), rest: this.num(Math.round(e.rest * 10) / 10) })).concat(this.say('ev.joinerAlways'));
    return {
      cells, build, buildCols: ['troops', 'gear', 'charms', 'governor'].map(id => ({ id, name: this.say('col.' + id) })), verdict, evidence,
      roles: A.ROLES.map(id => ({ id, name: this.say('role.' + id), on: roles.includes(id), read: read.roles.includes(id) })),
      focus: A.FOCUS.map(id => ({ id, name: this.say('focus.' + id), on: id === focus })),
      spending: A.SPENDING.map(id => ({ id, name: this.say('spending.' + id), on: id === spending }))
    };
  },
  toggleRole(id) {
    const snapshot = Alpine.store('ledger').snapshot, saved = this.plan(snapshot), read = A.infer(snapshot).roles;
    const now = (saved.roles || read).slice(), at = now.indexOf(id);
    if (at === -1) now.push(id); else now.splice(at, 1);
    const roles = A.ROLES.filter(r => now.includes(r));
    this.write(() => store().setKvkPlan({ roles: roles.length === read.length && roles.every(r => read.includes(r)) ? null : roles }));
  },
  choose(field, id) { this.write(() => store().setKvkPlan({ [field]: (field === 'focus' && id === 'save') || (field === 'spending' && id === 'same') ? null : id })); },
  setRallies(input) {
    const n = Number(input.value);
    if (!Number.isInteger(n) || n < 1 || n > 20) { input.value = this.view.rallies; return; }
    this.write(() => store().setKvkPlan({ rallies: n === A.RALLIES ? null : n }));
  },

  // ── What +1% is worth ─────────────────────────────────────────────────
  valuesView(grid, weights, bear, rallies) {
    const top = Math.max(...Object.values(grid));
    const heat = A.TYPES.map(t => ({ troop: t, name: this.say('Troop.' + t), cells: A.STATS.map(s => {
      const v = grid[t + '-' + s];
      return { stat: s, value: this.num(Math.round(v * 10) / 10), top: v === top, dark: v >= 6, style: '--share: ' + (v / 10).toFixed(3) };
    }) }));
    const mix = A.FIGHTS.filter(f => weights[f] > 0.005).map(f => ({ id: f, label: this.say('mixPart', { name: this.say('fight.' + f), n: this.fmt(weights[f] * 100) }), style: 'flex: ' + weights[f].toFixed(3) + '; --shade: ' + { bear: 100, rally: 70, garrison: 50, city: 28 }[f] + '%' }));
    let bearView = null, bearNote = this.say('bear.unknown');
    if (bear) {
      const gain = n => this.say('bear.gain', { n: this.num(Math.round(bear.gain(n) * 10) / 10) });
      bearView = { cells: [
        { id: 'room', label: this.say('bear.cellRoom', { n: this.fmt(bear.rallies) }), value: this.compact(bear.room) },
        bear.room > 0 && { id: 'fill', label: this.say('bear.cellAdd', { n: this.compact(bear.room) }), value: gain(bear.room) },
        { id: 'add', label: this.say('bear.cellAdd', { n: this.compact(50000) }), value: gain(50000) },
        { id: 'attack', label: this.say('bear.cellAttack'), value: this.say('bear.gain', { n: this.num(bear.attack) }) }
      ].filter(Boolean) };
      const p = bear.perRally;
      bearNote = this.say('bear.per', { inf: this.fmt(p.inf), cav: this.fmt(p.cav), arc: this.fmt(p.arc), total: this.fmt(p.inf + p.cav + p.arc) });
    }
    return { heat, statNames: A.STATS.map(id => ({ id, name: this.say('stat.' + id) })), mix, bear: bearView, rallies, bearNote };
  },

  // ── Hold and stop ─────────────────────────────────────────────────────
  aheadView(list) {
    const heroName = key => { const h = (globalThis.HeroData && globalThis.HeroData.heroes || []).find(x => x.key === key); return h ? h.name : key.charAt(0).toUpperCase() + key.slice(1); };
    const hold = list.filter(h => h.kind === 'hold').map(h => {
      if (h.id === 'shards') return { id: h.id, name: this.say('hold.shards'), figure: this.say('hold.shardsFig', { cost: this.fmt(Math.min(h.cost, h.have)), have: this.fmt(h.have) }), why: this.say('hold.shardsWhy', { heroes: h.heroes.map(heroName).join(this.say('and')), gen: this.fmt(h.generation) }) };
      if (h.id === 'truegold') return { id: h.id, name: this.say('hold.truegold'), figure: this.fmt(h.have), why: this.say('hold.truegoldWhy', { n: this.fmt(h.next) }) };
      return { id: h.id, name: this.say('hold.gems'), figure: this.fmt(h.have), why: this.say('hold.gemsWhy', { n: this.fmt(h.spins) }) };
    });
    const over = list.filter(h => h.kind === 'over').map(h => {
      const args = { Troop: this.say('Kind.' + h.troop), troop: this.say('kind.' + h.troop), Best: this.say('Kind.' + h.best), best: this.say('kind.' + h.best), n: this.num(Math.round(h.ratio * 10) / 10) };
      if (h.id === 'governor') return { id: h.id + h.troop, name: this.say('over.governor', args), figure: this.say('build.level', { n: this.num(h.level) }), why: this.say('over.governorWhy', args) };
      return { id: h.id + h.troop, name: this.say('over.gear', args), figure: this.say('build.red', { n: this.fmt(h.red) }), why: this.say('over.gearWhy', args) };
    });
    return { hold, over };
  },

  // ── The plan ──────────────────────────────────────────────────────────
  moves(routes, wheel, grid, roles, bear) {
    const list = routes.filter(r => r.points > 0).map(r => {
      let detail = [this.days(r.days), this.keepText(r)].filter(Boolean).join(' · ');
      if (r.id === 'troops' && bear && roles.includes('bear')) {
        const trained = r.gains.filter(g => g.kind === 'troops').reduce((a, g) => a + g.n, 0);
        if (trained) detail += ' · ' + this.say('move.arcBear', { n: this.num(Math.round(bear.gain(trained) * 10) / 10) });
      }
      return { id: r.id, name: this.say('move.' + r.id), score: moveScore(r.id, grid, roles, bear), raw: r.points, points: this.fmt(r.points), detail };
    });
    if (wheel.spins) list.push({ id: 'roulette', name: this.say('move.roulette'), score: moveScore('roulette', grid, roles, bear) + (wheel.chests < 5 ? 0 : 0), raw: wheel.points, points: this.fmt(wheel.points),
      detail: [this.days([2, 3]), this.say('move.rouletteDetail', { spins: this.fmt(wheel.spins), gems: this.fmt(wheel.cost), chests: this.fmt(wheel.chests) })].join(' · ') });
    return list.sort((a, b) => b.score - a.score || b.raw - a.raw);
  },

  // ── Points ────────────────────────────────────────────────────────────
  // Each line counts once, on its own day, so the day bars add up to the total.
  pointsView(best, routes, wheel, event) {
    const routeOf = new Map();
    routes.forEach(r => r.lines.forEach(line => routeOf.set(line, r.id)));
    const count = rules.days(event).length, days = Array.from({ length: count }, (_, at) => ({ day: at + 1, total: 0, parts: new Map() }));
    best.lines.forEach(line => {
      const d = days[line.day - 1], id = routeOf.get(line) || 'other';
      if (!d) return;
      d.total += line.points; d.parts.set(id, (d.parts.get(id) || 0) + line.points);
    });
    wheel.days.forEach((spins, at) => { const d = days[at + 1]; if (d && spins) { d.total += spins * A.ROULETTE.points; d.parts.set('roulette', (d.parts.get('roulette') || 0) + spins * A.ROULETTE.points); } });
    const top = Math.max(1, ...days.map(d => d.total)), used = new Set();
    const name = id => id === 'roulette' ? this.say('move.roulette') : this.say('move.' + id);
    const view = days.map(d => ({ day: d.day, label: this.say('dayLabel', { n: this.fmt(d.day) }), total: this.fmt(d.total),
      parts: [...d.parts].map(([id, points]) => { used.add(id); return { id, title: name(id) + ' ' + this.fmt(points), style: 'width: ' + (points / top * 100).toFixed(2) + '%; --shade: ' + (SHADE[id] || 12) + '%' }; }) }));
    const total = best.total + wheel.points;
    return {
      total: this.fmt(total), partial: !best.complete, days: view,
      routeKey: [...used].map(id => ({ id, label: name(id), style: '--shade: ' + (SHADE[id] || 12) + '%' })),
      wheel: wheel.spins ? [
        { id: 'spins', label: this.say('wheel.spins'), value: this.fmt(wheel.spins) },
        { id: 'points', label: this.say('wheel.points'), value: this.fmt(wheel.points) },
        { id: 'gems', label: this.say('wheel.gems', { n: wheel.gems === null ? '?' : this.fmt(wheel.gems) }), value: this.fmt(wheel.cost) },
        { id: 'chests', label: this.say('wheel.chests'), value: this.fmt(wheel.chests) + '/5' }
      ] : null
    };
  },

  // ── Names ─────────────────────────────────────────────────────────────
  item(line) {
    if (line.kind === 'troops') return this.t('town.troopLine.' + line.training, { batch: 'T{tier} troops, pre-trained', training: 'T{tier} troops, training speedups', general: 'T{tier} troops, general speedups' }[line.training], { tier: line.tier });
    if (line.kind === 'governor') return line.id === 'governor-gear' ? this.t('town.govGear', 'Governor gear score') : this.t('town.govCharms', 'Governor charm score');
    if (/^speedup-/.test(line.id)) return this.speedup(line.id);
    return this.itemName(line.id);
  },
  speedup(id) { const kind = id.slice(8); return this.say('speedup', { kind: this.t('town.speedup.' + kind, kind.charAt(0).toUpperCase() + kind.slice(1)) }); },
  itemName(id) {
    const item = (globalThis.EventRuleData && globalThis.EventRuleData.items || []).find(entry => entry.id === id);
    if (item) return this.t(item.key, item.label);
    if (Object.hasOwn(EN, 'mark.' + id)) return this.say('mark.' + id);
    return id;
  },
  missingName(id) {
    if (/^speedup-/.test(id)) return this.speedup(id);
    if (id === 'governor-gear') return this.t('town.missingGovGear', 'Governor gear levels and materials');
    if (id === 'governor-charms') return this.t('town.missingGovCharms', 'Governor charm levels and materials');
    const building = globalThis.BuildingSpend && globalThis.BuildingSpend.missing(id);
    if (building && building.kind === 'building') return this.t('town.buildingNamed', '{building} level', { building: this.t('town.building.' + building.building.id, building.building.name) });
    const troop = globalThis.TroopSpend && globalThis.TroopSpend.missing(id);
    if (troop) return troop.tier === null ? this.t('town.' + troop.kind, troop.kind) : this.t(troop.kind === 'rate' ? 'town.troopRate' : 'town.troopCost', troop.kind === 'rate' ? 'T{tier} troop points for this event' : 'T{tier} training costs (not verified yet)', { tier: troop.tier });
    const hero = globalThis.HeroSpend && globalThis.HeroSpend.missing(id);
    if (hero) return HeroPoints.missing(globalThis.BH, hero);
    const master = globalThis.MasterSpend && globalThis.MasterSpend.missing(id);
    if (master) return MasterPoints.missing(globalThis.BH, master);
    if (id === 'hero-gear-xp') return this.t('gear.xpTotal', 'XP total');
    if (id === 'spare-mythic-gear') return this.t('gear.mythic', 'Spare mythic gear');
    if (id === 'hero-gear-pieces') return this.t('town.heroGearPieces', 'your hero gear');
    return this.itemName(id);
  },
  stars(index) { const s = Math.floor(index / 6), tier = index % 6; return this.fmt(s) + '★' + (tier ? ' ' + this.fmt(tier) + '/6' : ''); },
  // A figure with up to two decimals, in the reader's locale (fmt rounds to whole numbers).
  num(n) { this.fmt(0); try { return new Intl.NumberFormat((globalThis.I18N && I18N.locale) || undefined, { maximumFractionDigits: 2 }).format(n); } catch (e) { return String(n); } },
  compact(n) { try { return new Intl.NumberFormat((globalThis.I18N && I18N.locale) || undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n); } catch (e) { return this.fmt(n); } },
  days(list) { return list.length ? this.say(list.length > 1 ? 'onDays' : 'onDay', { n: list.map(n => this.fmt(n)).join(this.say('and')) }) : ''; },
  keepText(route) {
    if (route.id === 'research') return this.say('keep.research');
    if (route.id === 'general' || route.id === 'healing' || route.id === 'other') return this.say('keep.' + route.id);
    const out = route.gains.map(g => {
      if (g.kind === 'troops') return this.say('gain.troops', { n: this.fmt(g.n), tier: g.tier });
      if (g.kind === 'building') return this.say('gain.building', { name: this.t('town.building.' + g.id, g.name), from: g.from, to: g.to });
      if (g.kind === 'stars') return this.say('gain.stars', { name: g.name, from: this.stars(g.from), to: this.stars(g.to) });
      if (g.kind === 'widget') return this.say('gain.widget', { name: g.name, from: this.fmt(g.from), to: this.fmt(g.to) });
      if (g.kind === 'gear') return this.say('gain.gear', { n: this.fmt(g.steps) });
      if (g.kind === 'governor') return this.say('gain.governor', { n: this.num(g.percent), troop: this.say('troop.' + g.troop), stats: g.stats.map(s => this.say('stat.' + s)).join(this.say('and')) });
      if (g.kind === 'class') return this.say('gain.class', { name: g.name, class: g.className });
      if (g.kind === 'study') return this.say('gain.study', { name: g.name, from: this.fmt(g.from), to: this.fmt(g.to) });
      if (g.kind === 'skills') return this.say('gain.skills', { name: g.name, n: this.fmt(g.levels) });
      if (g.kind === 'rolls') return this.say('gain.rolls', { n: this.fmt(g.n), mark: this.say('mark.' + g.id) });
      return '';
    }).filter(Boolean);
    return out.length ? out.join(' · ') : '';
  },
  write(fn) {
    if (!store()) return;
    try { fn(); this.seal = 'saved'; } catch (error) { this.seal = 'failed'; }
  },
  get sealState() { return this.seal || 'unsaved'; },
  get sealText() { return this.seal === 'failed' ? this.say('saveFailed') : this.seal === 'saved' ? this.say('saved') : ''; }
}));
