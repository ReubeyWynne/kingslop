/* The Research page: pick a tree, see it the way the game draws it (a row of nodes at a time, each
   research tier its own node with its own level), tap a node for its level sheet (what it gives,
   your level, the next level's cost, time and needs), and read what the tree, the Academy or the
   War Academy still takes at your research speed. Runs of rows you have finished fold into one line.
   research/index.html binds to it with x-data="researchPage" on <main>.

   Levels and the research speed are the shared save's `research` section (PLAYER-LEDGER.md); the
   Academy and War Academy levels are its buildings.levels, set on Building requirements or the
   Town Centre. The sums are js/research-plan.mjs. */
import { Alpine, words } from '../alpine.mjs';
import R from '../research-plan.mjs';
import Spend from '../research-spend.mjs';
import Gear from '../hero-gear-engine.mjs';

const NAMES = { bread: 'priority.item.bread', wood: 'priority.item.wood', stone: 'priority.item.stone', iron: 'priority.item.iron', gold: 'research.gold', 'truegold-dust': 'ks.available.item.truegold-dust', 'tempered-truegold': 'priority.item.tempered-truegold' };
const EN = { bread: 'Bread', wood: 'Wood', stone: 'Stone', iron: 'Iron', gold: 'Gold', 'truegold-dust': 'Truegold Dust', 'tempered-truegold': 'Tempered Truegold' };
const TREE_EN = { growth: 'Growth', economy: 'Economy', battle: 'Battle', branches: 'Branches', infantry: 'Infantry', cavalry: 'Cavalry', archer: 'Archers', advanced: 'Advanced' };
// The page's tabs: the Academy's three trees, and the War Academy's three troop branches side by side, then its advanced tree.
const VIEWS = { growth: ['growth'], economy: ['economy'], battle: ['battle'], branches: ['infantry', 'cavalry', 'archer'], advanced: ['advanced'] };
const EMPTY = { levels: {}, speed: null, buildings: {} };
// The last spend plan, by what it was worked out from: the getter is read many times a render.
let planned = { key: null, value: null };
// What one step of the plan adds, as the game words the stat.
const S_GIVES = (page, tech, s) => page.value(tech, R.valueAt(tech, s.to) - R.valueAt(tech, s.from)) + ' ' + tech.stat;
function read() {
  const snapshot = Alpine.store('ledger').snapshot;
  if (!snapshot) return EMPTY;
  const research = snapshot.research || {};
  return { levels: research.levels || {}, speed: research.speed === undefined ? null : research.speed, buildings: (snapshot.buildings || {}).levels || {} };
}

Alpine.data('researchPage', () => ({
  ...words,
  tree: 'battle', scope: 'reach', target: null, view: 'mine', picking: null, seal: null, filled: 0,
  get mine() { Alpine.store('ledger').v; return read(); },
  // The report stats widget shows what the spend guide's research would add to your report.
  init() { this.$watch('spend', () => this.publishPlan()); this.publishPlan(); },
  publishPlan() {
    const bus = globalThis.ReportStats, gains = this.spend.raw;
    if (!bus) return;
    if (gains && Object.keys(gains).length) bus.publish({ source: 'research', label: this.say('title', 'Research') + ' · ' + this.say('reach', 'Your reach'), researchGains: gains });
    else bus.clear('research');
  },
  get ready() { return Alpine.store('ledger').ready; },
  get writable() { return Boolean(Alpine.store('ledger').store); },
  say(key, fallback, values) { return this.t('research.' + key, fallback, values); },

  // The page's three tab rows: the phone's halves, the tree and the answer's scope.
  pick(detail) {
    if (!detail) return;
    if (detail.binding === 'view') this.view = detail.value;
    else if (detail.binding === 'tree') this.tree = detail.value;
    else if (detail.binding === 'scope') this.scope = detail.value;
  },
  treeName(id) { return this.say('tree.' + id, TREE_EN[id]); },

  // ── Words ─────────────────────────────────────────────────────────────
  duration(s) {
    const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), parts = [];
    if (d) parts.push(this.t('reqs.days', '{n}d', { n: this.fmt(d) }));
    if (h) parts.push(this.t('reqs.hours', '{n}h', { n: this.fmt(h) }));
    if (m && !d) parts.push(this.t('reqs.minutes', '{n}m', { n: this.fmt(m) }));
    if (!parts.length) parts.push(this.t('reqs.seconds', '{n}s', { n: this.fmt(s % 60) }));
    return parts.join(' ');
  },
  item(r) { return this.t(NAMES[r], EN[r]); },
  amount(n) { this.fmt(0); return globalThis.BH.compact(n); },
  // Percent stats keep their two decimals (31.75%), as the game shows them; plain figures are whole.
  figure(n, percent) { this.fmt(0); if (!percent) return this.fmt(n); const locale = (globalThis.I18N && globalThis.I18N.locale) || 'en-GB'; return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n) + '%'; },
  value(tech, raw) { return '+' + this.figure(R.shown(tech, raw), tech.percent); },
  held(id) { const snapshot = Alpine.store('ledger').snapshot; if (!snapshot) return null; try { return globalThis.PlayerLedger.confirmed(snapshot, id); } catch (ignored) { return null; } },
  // A bill: one tile per resource with a cost, what you hold under it, short in the signal colour.
  costs(total, withHave) {
    const out = [];
    R.RESOURCES.forEach((r, at) => {
      const n = total.cost[at];
      if (!n) return;
      const have = withHave ? this.held(r) : null, short = have !== null && have < n;
      out.push({ r, art: '../img/items/' + r + '.webp', amount: this.amount(n), name: this.item(r), short: have === null ? null : String(short),
        title: this.fmt(n) + ' ' + this.item(r) + (have !== null ? ' · ' + this.t('reqs.haveTitle', 'you have {n}', { n: this.fmt(have) }) : ''),
        have: have === null ? '' : this.t(short ? 'reqs.haveShort' : 'reqs.haveEnough', short ? 'have {n}' : 'have {n} ✓', { n: this.amount(have) }) });
    });
    return out;
  },

  // ── The trees ─────────────────────────────────────────────────────────
  // Over a tree with researches not set yet, one line saying how.
  hint(view) { return VIEWS[view].some(id => R.inTree(id).some(t => R.level(this.mine.levels, t.key) === null)) ? this.say('setWhere', 'Set where you are') : ''; },
  treeCount(view) { let done = 0, all = 0; VIEWS[view].forEach(id => { const t = R.tree(id, this.mine.levels, null); done += t.done; all += t.levels; }); return this.fmt(done) + '/' + this.fmt(all); },
  at(key) { return R.level(this.mine.levels, key); },
  // A node's badge, as the game marks it: your level of its top, MAX, or ? when not entered.
  badge(key) {
    const lv = this.at(key), tech = R.find(key);
    if (lv === null) return '?';
    if (lv >= tech.max) return this.say('max', 'Max');
    return this.fmt(lv) + '/' + this.fmt(tech.max);
  },
  state(key) {
    const lv = this.at(key), tech = R.find(key);
    if (lv === null) return 'unread';
    if (lv >= tech.max) return 'done';
    return R.blocker(tech, lv, this.mine.buildings, this.mine.levels) ? 'blocked' : lv ? 'open' : 'none';
  },
  share(key) { const tech = R.find(key), lv = this.at(key) || 0; return Math.round(Math.min(lv, tech.max) / tech.max * 1000) / 10; },
  label(key) { return R.find(key).name + ': ' + this.badge(key); },
  // The node's note: the next level's time at your speed, what holds it back, or nothing.
  nextText(key) {
    const tech = R.find(key), lv = this.at(key);
    if (lv === null || lv >= tech.max) return '';
    const block = R.blocker(tech, lv, this.mine.buildings, this.mine.levels);
    if (block && block.kind === 'building') return this.say('needsBuilding', 'needs {building} {level}', { building: this.t('town.building.' + block.building, block.building), level: block.level });
    if (block) return this.say('needsTech', 'needs {name} level {level}', { name: R.find(block.key).name, level: this.fmt(block.level) });
    return this.say('next', 'Next: {step}', { step: this.duration(R.seconds(tech.levels[lv].seconds, this.mine.speed)) });
  },

  /* Folding: two or more finished rows together (every node at its top) fold into one line, so a
     tree opens where you are. The line unfolds them, and folds them again. */
  unfolded: {},
  get runs() {
    const levels = this.mine.levels, out = {};
    R.VIEWS.forEach(view => {
      const done = view.rows.map(cells => cells.every(c => { const lv = R.level(levels, c.key); return lv !== null && lv >= R.find(c.key).max; }));
      const runs = [];
      done.forEach((d, i) => { if (!d) return; const last = runs[runs.length - 1]; if (last && last.end === i - 1) last.end = i; else runs.push({ start: i, end: i }); });
      out[view.id] = runs.filter(r => r.end > r.start);
    });
    return out;
  },
  run(view, row) { return this.runs[view].find(r => row >= r.start && row <= r.end) || null; },
  foldAt(view, row) { const r = this.run(view, row); return Boolean(r && r.start === row); },
  hidden(view, row) { const r = this.run(view, row); return Boolean(r && !this.unfolded[view + ':' + r.start]); },
  fold(view, row) { const id = view + ':' + row; this.unfolded = { ...this.unfolded, [id]: !this.unfolded[id] }; },
  foldOpen(view, row) { return String(Boolean(this.unfolded[view + ':' + row])); },
  foldText(view, row) {
    const r = this.run(view, row);
    if (!r) return '';
    const n = this.fmt(r.end - r.start + 1);
    return this.unfolded[view + ':' + r.start] ? this.say('foldHide', 'Hide {n} finished rows', { n }) : this.say('foldShow', '{n} finished rows', { n });
  },

  // ── The plan ──────────────────────────────────────────────────────────
  /* The plan half opens on what your bag reaches (the spend guide). A goal (the tree on show, the
     Academy, the War Academy, or one research to its top, set from its sheet) shows what it still
     takes and what your speedups and bag leave short. */
  get goalName() { return this.target ? R.find(this.target).name : ''; },
  planTo(key) { this.target = key; this.scope = 'goal'; this.view = 'answer'; this.picking = null; },
  clearGoal() { this.target = null; if (this.scope === 'goal') this.scope = 'reach'; },
  get answer() {
    const sum = { done: 0, levels: 0, unread: 0, seconds: 0, cost: R.RESOURCES.map(() => 0) }, mine = this.mine;
    let waits = {}, steps = [];
    if (this.scope === 'goal' && this.target) {
      const tech = R.find(this.target), g = Spend.goal(this.target, tech.max, mine.levels, mine.buildings, mine.speed);
      sum.levels = g.levels; sum.seconds = g.seconds; sum.cost = g.cost; waits = g.waits; steps = g.steps;
      sum.unread = g.steps.filter(s => R.level(mine.levels, s.key) === null).length;
    } else if (this.scope !== 'reach') {
      const ids = this.scope === 'tree' ? VIEWS[this.tree] : R.TREES.filter(t => t.building === this.scope).map(t => t.id);
      ids.forEach(id => {
        const t = R.tree(id, mine.levels, mine.speed);
        sum.done += t.done; sum.levels += t.levels; sum.unread += t.unread.length; sum.seconds += t.remaining.time;
        t.remaining.cost.forEach((n, at) => { sum.cost[at] += n; });
      });
    }
    const goal = this.scope === 'goal', finished = goal ? !sum.levels : sum.done >= sum.levels;
    const out = {
      line: goal ? (finished ? this.say('goalDone', 'Already researched.') : this.say('goalLine', '{n} levels to go, across {count} researches.', { n: this.fmt(sum.levels), count: this.fmt(steps.length) }))
        : this.say('progress', '{done} of {levels} levels researched', { done: this.fmt(sum.done), levels: this.fmt(sum.levels) }),
      share: goal ? 0 : sum.levels ? Math.round(sum.done / sum.levels * 1000) / 10 : 0,
      time: finished ? '—' : this.duration(sum.seconds) + (mine.speed === null ? ' ' + this.say('baseTime', '(base, no speed entered)') : ''),
      costs: finished ? [] : this.costs(sum, true),
      unread: sum.unread ? this.say('unread', '{n} researches not entered yet are counted from level 0.', { n: this.fmt(sum.unread) }) : '',
      waits: Object.keys(waits).map(b => this.say('needsBuilding', 'needs {building} {level}', { building: this.t('town.building.' + b, b), level: waits[b] })).join(' · '),
      speedups: '', short: [], shortLine: '', total: finished ? '—' : this.duration(sum.seconds)
    };
    if (finished) return out;
    // Speedups: research first, then general; what is left is real time, or more speedups.
    const need = Math.ceil(sum.seconds / 60), research = this.have['speedup-research'], general = this.have['speedup-general'];
    if (research === null || research === undefined) out.speedups = this.say('spend.noSpeedups', 'Record your research speedups on the Town Centre to plan with them.');
    else {
      const fromGeneral = Math.max(0, need - research), short = Math.max(0, fromGeneral - (general || 0)), d = m => this.duration(m * 60);
      out.speedups = !fromGeneral ? this.say('cover.research', 'Your research speedups cover it, with {left} to spare.', { left: d(research - need) })
        : !short ? this.say('cover.general', 'Your research speedups and {general} of your general ones cover it.', { general: d(fromGeneral) })
        : this.say('cover.short', 'Short by {short} of speedups, after every research and general speedup you hold.', { short: d(short) });
    }
    const c = Spend.cover(sum.cost, this.have);
    out.short = Object.keys(c.short).map(r => ({ r, art: '../img/items/' + r + '.webp', amount: this.amount(c.short[r]), name: this.item(r), title: this.fmt(c.short[r]) + ' ' + this.item(r) }));
    out.covered = !out.short.length && !c.unknown.length;
    const opened = [1, 2, 3].filter(lv => c.opened[lv]).map(lv => this.say('spend.chest', 'Lv.{lv} custom chests: {n}', { lv, n: this.fmt(c.opened[lv]) })).join(' · ');
    const unknown = c.unknown.length ? this.say('cover.unknown', 'Not recorded, so not checked: {items}.', { items: c.unknown.map(r => this.item(r)).join(', ') }) : '';
    out.shortLine = out.short.length ? this.say('cover.shortRes', 'Still short after your packs and chests:') : unknown ? unknown : this.say('cover.covered', 'Your resources, packs and chests cover it.') + (opened ? ' ' + opened : '');
    if (out.short.length && unknown) out.shortLine = unknown + ' ' + out.shortLine;
    return out;
  },
  get speedField() { const s = this.mine.speed; return s === null ? '' : s; },
  building(id) { const level = this.mine.buildings[id]; return level === undefined || level === null ? '?' : level; },
  get speedups() {
    const research = this.held('speedup-research'), general = this.held('speedup-general');
    if (research === null && general === null) return '';
    return this.say('speedups', 'Your research and general speedups: {time}.', { time: this.duration(((research || 0) + (general || 0)) * 60) });
  },
  get bonuses() {
    return R.stats(this.mine.levels).filter(row => row.value).map(row => ({ stat: row.stat, now: '+' + this.figure(row.value, row.percent), top: '+' + this.figure(row.top, row.percent) }));
  },
  /* ── The spend guide ───────────────────────────────────────────────────
     Your research speedups, and the general ones you choose to add, spent on the research that
     buys the most combat per minute (js/research-spend.mjs), with the KvK points it scores and
     what the same general minutes would score as troops. */
  general: 0, profile: null,
  get priority() {
    if (this.profile) return this.profile;
    const snapshot = Alpine.store('ledger').snapshot, prefs = snapshot && snapshot.preferences && snapshot.preferences.heroGear;
    return prefs && (prefs.profile === 'custom' || Gear.PROFILES[prefs.profile]) ? prefs.profile : 'bear';
  },
  get weights() {
    const snapshot = Alpine.store('ledger').snapshot, prefs = snapshot && snapshot.preferences && snapshot.preferences.heroGear;
    if (this.priority === 'custom') return prefs && prefs.weights ? prefs.weights : Gear.PROFILES.bear;
    return Gear.PROFILES[this.priority];
  },
  get have() {
    const snapshot = Alpine.store('ledger').snapshot, out = {};
    if (!snapshot) return out;
    Object.keys(snapshot.inventory || {}).forEach(id => { out[id] = globalThis.PlayerLedger.confirmed(snapshot, id); });
    return out;
  },
  get generalHeld() { return this.have['speedup-general'] || 0; },
  setGeneral(input) { const days = Number(String(input.value).replace(',', '.')); this.general = Number.isFinite(days) && days > 0 ? Math.min(Math.round(days * 1440), this.generalHeld) : 0; },
  get generalDays() { return this.general ? Math.round(this.general / 144) / 10 : ''; },
  get spend() {
    const key = [Alpine.store('ledger').v, this.general, this.priority, globalThis.I18N && globalThis.I18N.locale].join('|');
    if (planned.key !== key) planned = { key, value: this.workSpend() };
    return planned.value;
  },
  workSpend() {
    const snapshot = Alpine.store('ledger').snapshot, mine = this.mine, have = this.have;
    const researchMinutes = have['speedup-research'], minutes = (researchMinutes || 0) + this.general;
    const result = Spend.plan({ levels: mine.levels, buildings: mine.buildings, speed: mine.speed, minutes, have, overview: snapshot && snapshot.combat && snapshot.combat.overview, weights: this.weights });
    const kvk = Spend.kvk(result, this.general, snapshot);
    const minutesText = m => this.duration(m * 60);
    const steps = result.steps.map(s => {
      const tech = R.find(s.key);
      return { key: s.key, name: tech.name, icon: '../img/research/' + tech.icon + '.webp', levels: this.fmt(s.from) + ' → ' + this.fmt(s.to),
        gives: S_GIVES(this, tech, s), time: this.duration(s.seconds) };
    });
    const gains = Object.keys(result.gains).map(stat => ({ stat, text: '+' + this.figure(result.gains[stat].value, result.gains[stat].percent) }));
    const notes = [];
    if (researchMinutes === null || researchMinutes === undefined) notes.push(this.say('spend.noSpeedups', 'Record your research speedups on the Town Centre to plan with them.'));
    if (!result.overviewKnown) notes.push(this.say('spend.noOverview', 'Without your Bonus Overview every stat counts from 0%, so the plan ranks stats by the priority alone. Read it in from the Bonus Overview screen for the real trade-offs.'));
    if (result.unknown.length) notes.push(this.say('spend.unknown', 'Not recorded, so not limiting the plan: {items}.', { items: result.unknown.map(r => this.item(r)).join(', ') }));
    if (result.unread.length && result.unread.length === R.TECHS.length) notes.push(this.say('spend.noLevels', 'No research levels recorded: the plan starts every research from 0.'));
    const opened = [1, 2, 3].filter(lv => result.opened[lv]).map(lv => this.say('spend.chest', 'Lv.{lv} custom chests: {n}', { lv, n: this.fmt(result.opened[lv]) }));
    const rows = [{ label: this.say('kvk.research', 'Research, prep days 1 and 5'), value: this.fmt(Math.round(kvk.research)) }];
    if (kvk.troopRate !== null && this.general) rows.push({ label: this.say('kvk.troops', 'The general minutes you added, as T{tier} troops on day 4', { tier: kvk.troopTier }), value: this.fmt(Math.round(Math.min(this.general, result.minutes) * kvk.troopRate)) });
    if (kvk.forgone) rows.push({ label: this.say('kvk.forgone', 'Given up for stats that last'), value: '−' + this.fmt(Math.round(kvk.forgone)), loss: true });
    return {
      raw: result.gains, steps: steps.slice(0, 15), more: steps.length > 15 ? this.say('spend.more', 'and {n} more steps', { n: this.fmt(steps.length - 15) }) : '', gains, opened: opened.join(' · '), notes,
      total: !minutes ? '—' : this.say('spend.total', '{n} steps · {time}', { n: this.fmt(result.steps.length), time: minutesText(result.minutes) }),
      sub: !minutes ? this.say('spend.none', 'No speedups to plan with.') : this.say('spend.of', 'of {budget} of speedups', { budget: minutesText(minutes) }),
      cost: this.costs({ cost: result.cost }, true),
      kvk: rows,
      kvkNote: kvk.troopRate === null ? this.say('spend.troopsUnknown', 'Record your training speed and camp tiers on the Town Centre to compare with troops.')
        : this.say('kvk.rates', 'Research scores {rate} a minute and {dust} a Truegold Dust; T{tier} troops {troop} a general minute at {speed}% training speed with the KvK buff.', { rate: this.fmt(kvk.minuteRate), dust: this.fmt(kvk.dustRate), tier: kvk.troopTier, troop: this.fmt(Math.round(kvk.troopRate * 10) / 10), speed: this.fmt(kvk.trainingSpeed) })
    };
  },
  get bonusesEmpty() { return this.bonuses.length ? '' : this.say('bonusesEmpty', 'Enter your research levels to see what they give.'); },

  // ── The level sheet ───────────────────────────────────────────────────
  open(key) { this.picking = key; this.filled = 0; this.raised = 0; },
  raised: 0,
  get filledNote() {
    if (this.raised) return this.say('aboveDone', 'Set {n} researches above it to max.', { n: this.fmt(this.raised) });
    return this.filled ? this.say('filled', 'Also filled in {n} researches it needs, at the least level each needs.', { n: this.fmt(this.filled) }) : '';
  },
  get sheet() {
    const key = this.picking;
    if (!key) return null;
    const tech = R.find(key), lv = this.at(key), many = tech.max > 20;
    const grid = (many ? [0, tech.max] : Array.from({ length: tech.max + 1 }, (_, n) => n)).map(n => ({ value: n, text: n === tech.max && many ? this.say('max', 'Max') : this.fmt(n), pressed: String(lv === n) }));
    const above = R.above(key).filter(k => { const have = this.at(k); return have === null || have < R.find(k).max; });
    const out = {
      name: tech.name, stat: tech.stat, icon: '../img/research/' + tech.icon + '.webp', max: tech.max, level: lv === null ? '' : lv, many, grid,
      now: tech.unlock ? '' : (lv ? this.value(tech, R.valueAt(tech, lv)) + ' · ' : '') + this.say('top', 'top {n}', { n: this.value(tech, R.valueAt(tech, tech.max)) }),
      above: above.length, next: lv !== null && lv < tech.max, blocked: false, nextTitle: '', nextLine: '', costs: []
    };
    if (out.next) {
      const step = tech.levels[lv], block = R.blocker(tech, lv, this.mine.buildings, this.mine.levels), parts = [this.duration(R.seconds(step.seconds, this.mine.speed))];
      if (!tech.unlock) parts.unshift(this.value(tech, step.value - (lv ? tech.levels[lv - 1].value : 0)));
      if (block && block.kind === 'building') parts.push(this.say('needsBuilding', 'needs {building} {level}', { building: this.t('town.building.' + block.building, block.building), level: block.level }));
      else if (block) parts.push(this.say('needsTech', 'needs {name} level {level}', { name: R.find(block.key).name, level: this.fmt(block.level) }));
      Object.assign(out, { blocked: Boolean(block), nextTitle: this.say('next', 'Next: {step}', { step: this.say('nextLevel', 'Level {n}', { n: this.fmt(lv + 1) }) }), nextLine: parts.join(' · '), costs: this.costs(R.climb(tech, lv, lv + 1), false) });
    }
    return out;
  },

  // ── Writes ──────────────────────────────────────────────────────────────
  // A level for this node, and the researches the game needed first at the least each needed
  // (never lowering one). Not sure forgets this node.
  choose(value) {
    const store = Alpine.store('ledger').store, key = this.picking;
    if (!store || !key) return;
    const raw = String(value).trim();
    let write;
    if (raw === '') { write = { [key]: null }; this.filled = 0; }
    else {
      const n = Math.max(0, Math.min(R.find(key).max, Math.round(Number(raw))));
      if (!Number.isFinite(n)) return;
      const needs = R.implied(key, n, this.mine.levels);
      write = { ...needs, [key]: n };
      this.filled = Object.keys(needs).length;
    }
    this.raised = 0;
    try { store.setResearch(write); this.seal = 'saved'; } catch (cause) { this.seal = 'failed'; }
  },
  // Everything drawn above this node at its top: how most players stand in a tree, set in one tap.
  maxAbove() {
    const store = Alpine.store('ledger').store, key = this.picking;
    if (!store || !key) return;
    const write = {};
    R.above(key).forEach(k => { const top = R.find(k).max, have = this.at(k); if (have === null || have < top) write[k] = top; });
    const raised = Object.keys(write);
    raised.forEach(k => Object.assign(write, R.implied(k, write[k], { ...this.mine.levels, ...write })));
    this.raised = raised.length; this.filled = 0;
    try { store.setResearch(write); this.seal = 'saved'; } catch (cause) { this.seal = 'failed'; }
  },
  setSpeed(input) {
    const store = Alpine.store('ledger').store;
    if (!store) return;
    const raw = input.value.trim(), n = raw === '' ? null : Number(raw.replace(',', '.'));
    try {
      if (n !== null && !(Number.isFinite(n) && n >= 0 && n <= 100000)) throw new Error('range');
      store.setResearchSpeed(n); this.seal = 'saved';
    } catch (cause) { this.seal = 'failed'; }
  },
  get sealText() { return this.seal ? this.t(this.seal === 'saved' ? 'gear.saved' : 'gear.saveFailed', '') : ''; }
}));
