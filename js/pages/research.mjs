/* The Research page: pick a tree, see its research families as rows of tiers, tap a tier for its
   level sheet (what it gives, your level, the next level's cost, time and needs), and read what
   the tree, the Academy or the War Academy still takes at your research speed.
   research/index.html binds to it with x-data="researchPage" on <main>.

   Levels and the research speed are the shared save's `research` section (PLAYER-LEDGER.md); the
   Academy and War Academy levels are its buildings.levels, set on Building requirements or the
   Town Centre. The sums are js/research-plan.mjs. */
import { Alpine, words } from '../alpine.mjs';
import R from '../research-plan.mjs';

const NAMES = { bread: 'priority.item.bread', wood: 'priority.item.wood', stone: 'priority.item.stone', iron: 'priority.item.iron', gold: 'research.gold', 'truegold-dust': 'ks.available.item.truegold-dust', 'tempered-truegold': 'priority.item.tempered-truegold' };
const EN = { bread: 'Bread', wood: 'Wood', stone: 'Stone', iron: 'Iron', gold: 'Gold', 'truegold-dust': 'Truegold Dust', 'tempered-truegold': 'Tempered Truegold' };
const TREE_EN = { growth: 'Growth', economy: 'Economy', battle: 'Battle', infantry: 'Infantry', cavalry: 'Cavalry', archer: 'Archers', advanced: 'Advanced' };
const EMPTY = { levels: {}, speed: null, buildings: {} };
// The tiers that make a family, by the key of its first tier.
const FAMILY = {};
R.TREES.forEach(tree => R.families(tree.id).forEach(family => { FAMILY[family.tiers[0].key] = family; }));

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
  treeCount(id) { const t = R.tree(id, this.mine.levels, null); return this.fmt(t.done) + '/' + this.fmt(t.levels); },
  state(key) {
    const tech = R.find(key), lv = R.level(this.mine.levels, key);
    if (lv === null) return 'unread';
    if (lv >= tech.max) return 'done';
    if (R.blocker(tech, lv, this.mine.buildings, this.mine.levels)) return 'blocked';
    return lv ? 'open' : 'none';
  },
  tierLevel(key) { const tech = R.find(key), lv = R.level(this.mine.levels, key); return lv === null ? '?' : lv >= tech.max ? '✓' : this.fmt(lv) + ' / ' + this.fmt(tech.max); },
  tierLabel(key) { const tech = R.find(key), lv = R.level(this.mine.levels, key); return tech.name + ': ' + (lv === null ? '?' : this.fmt(lv)) + ' / ' + this.fmt(tech.max); },
  // What a family gives now, all its tiers together.
  familyNow(first) {
    const family = FAMILY[first];
    if (family.unlock) { const lv = R.level(this.mine.levels, first); return lv ? this.say('unlocked', 'Unlocked') : ''; }
    let total = 0, any = false;
    family.tiers.forEach(tech => { const lv = R.level(this.mine.levels, tech.key); if (lv) { any = true; total += R.valueAt(tech, lv); } });
    return any ? this.value(family.tiers[0], total) : '';
  },

  // ── The answer ────────────────────────────────────────────────────────
  get answer() {
    const ids = this.scope === 'tree' ? [this.tree] : R.TREES.filter(t => t.building === this.scope).map(t => t.id);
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
  open(key) { this.picking = key; this.filled = 0; },
  get filledNote() { return this.filled ? this.say('filled', 'Also filled in {n} researches it needs, at the least level each needs.', { n: this.fmt(this.filled) }) : ''; },
  get sheet() {
    const key = this.picking;
    if (!key) return null;
    const tech = R.find(key), lv = R.level(this.mine.levels, key), at = lv || 0, many = tech.max > 20;
    const grid = (many ? [0, tech.max] : Array.from({ length: tech.max + 1 }, (_, n) => n)).map(n => ({ value: n, text: n === tech.max && many ? this.say('max', 'Max') : this.fmt(n), pressed: String(lv === n) }));
    const out = {
      key, name: tech.name, stat: tech.stat, icon: '../img/research/' + tech.icon + '.webp', max: tech.max, level: lv === null ? '' : lv, many, grid,
      now: tech.unlock ? '' : (lv ? this.value(tech, R.valueAt(tech, lv)) + ' · ' : '') + this.say('top', 'top {n}', { n: this.value(tech, R.valueAt(tech, tech.max)) }),
      next: at < tech.max, blocked: false, nextTitle: '', nextLine: '', costs: []
    };
    if (out.next) {
      const step = tech.levels[at], block = R.blocker(tech, at, this.mine.buildings, this.mine.levels), parts = [this.duration(R.seconds(step.seconds, this.mine.speed))];
      if (!tech.unlock) parts.unshift(this.value(tech, step.value));
      if (block && block.kind === 'building') parts.push(this.say('needsBuilding', 'needs {building} {level}', { building: this.t('town.building.' + block.building, block.building), level: block.level }));
      else if (block) parts.push(this.say('needsTech', 'needs {name} level {level}', { name: R.find(block.key).name, level: this.fmt(block.level) }));
      Object.assign(out, { blocked: Boolean(block), nextTitle: this.say('nextLevel', 'Level {n}', { n: this.fmt(at + 1) }), nextLine: parts.join(' · '), costs: this.costs(R.climb(tech, at, at + 1), false) });
    }
    return out;
  },

  // ── Writes ────────────────────────────────────────────────────────────
  choose(value) {
    const store = Alpine.store('ledger').store, key = this.picking;
    if (!store || !key) return;
    const raw = String(value).trim(), tech = R.find(key);
    const n = raw === '' ? null : Math.max(0, Math.min(tech.max, Math.round(Number(raw))));
    if (n !== null && !Number.isFinite(n)) return;
    // The game only starts a level once its prerequisites are met, so those are filled in too, at the least they need.
    const extra = n ? R.implied(key, n, this.mine.levels) : {};
    try { store.setResearch(Object.assign(extra, { [key]: n })); this.filled = Object.keys(extra).length - (Object.hasOwn(extra, key) ? 1 : 0); this.seal = 'saved'; } catch (cause) { this.seal = 'failed'; }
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
