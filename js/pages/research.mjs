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

const NAMES = { bread: 'priority.item.bread', wood: 'priority.item.wood', stone: 'priority.item.stone', iron: 'priority.item.iron', gold: 'research.gold', 'truegold-dust': 'ks.available.item.truegold-dust', 'tempered-truegold': 'priority.item.tempered-truegold' };
const EN = { bread: 'Bread', wood: 'Wood', stone: 'Stone', iron: 'Iron', gold: 'Gold', 'truegold-dust': 'Truegold Dust', 'tempered-truegold': 'Tempered Truegold' };
const TREE_EN = { growth: 'Growth', economy: 'Economy', battle: 'Battle', branches: 'Branches', infantry: 'Infantry', cavalry: 'Cavalry', archer: 'Archers', advanced: 'Advanced' };
// The page's tabs: the Academy's three trees, and the War Academy's three troop branches side by side, then its advanced tree.
const VIEWS = { growth: ['growth'], economy: ['economy'], battle: ['battle'], branches: ['infantry', 'cavalry', 'archer'], advanced: ['advanced'] };
const EMPTY = { levels: {}, speed: null, buildings: {} };
function read() {
  const snapshot = Alpine.store('ledger').snapshot;
  if (!snapshot) return EMPTY;
  const research = snapshot.research || {};
  return { levels: research.levels || {}, speed: research.speed === undefined ? null : research.speed, buildings: (snapshot.buildings || {}).levels || {} };
}

Alpine.data('researchPage', () => ({
  ...words,
  tree: 'battle', scope: 'tree', view: 'mine', picking: null, seal: null, filled: 0,
  get mine() { Alpine.store('ledger').v; return read(); },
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

  // ── The answer ────────────────────────────────────────────────────────
  get answer() {
    const ids = this.scope === 'tree' ? VIEWS[this.tree] : R.TREES.filter(t => t.building === this.scope).map(t => t.id);
    const sum = { done: 0, levels: 0, unread: 0, seconds: 0, cost: R.RESOURCES.map(() => 0) };
    ids.forEach(id => {
      const t = R.tree(id, this.mine.levels, this.mine.speed);
      sum.done += t.done; sum.levels += t.levels; sum.unread += t.unread.length; sum.seconds += t.remaining.time;
      t.remaining.cost.forEach((n, at) => { sum.cost[at] += n; });
    });
    const finished = sum.done >= sum.levels;
    return {
      line: this.say('progress', '{done} of {levels} levels researched', { done: this.fmt(sum.done), levels: this.fmt(sum.levels) }),
      share: sum.levels ? Math.round(sum.done / sum.levels * 1000) / 10 : 0,
      time: finished ? '—' : this.duration(sum.seconds) + (this.mine.speed === null ? ' ' + this.say('baseTime', '(base, no speed entered)') : ''),
      costs: finished ? [] : this.costs(sum, true),
      unread: sum.unread ? this.say('unread', '{n} researches not entered yet are counted from level 0.', { n: this.fmt(sum.unread) }) : ''
    };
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
