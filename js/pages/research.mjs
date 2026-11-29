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
const TREE_EN = { growth: 'Growth', economy: 'Economy', battle: 'Battle', branches: 'Branches', infantry: 'Infantry', cavalry: 'Cavalry', archer: 'Archers', advanced: 'Advanced' };
// The page's tabs: the Academy's three trees, and the War Academy's three troop branches side by side, then its advanced tree.
const VIEWS = { growth: ['growth'], economy: ['economy'], battle: ['battle'], branches: ['infantry', 'cavalry', 'archer'], advanced: ['advanced'] };
const EMPTY = { levels: {}, speed: null, buildings: {} };
// The tiers that make a family, by the key of its first tier.
const FAMILY = {};
R.TREES.forEach(tree => R.families(tree.id).forEach(family => { FAMILY[family.tiers[0].key] = R.familyOf(family.tiers[0].key); }));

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
  // Over a tree with lines not set yet, one line saying how.
  hint(view) { return VIEWS[view].some(id => R.inTree(id).some(t => R.level(this.mine.levels, t.key) === null)) ? this.say('setWhere', 'Set where you are') : ''; },
  treeCount(view) { let done = 0, all = 0; VIEWS[view].forEach(id => { const t = R.tree(id, this.mine.levels, null); done += t.done; all += t.levels; }); return this.fmt(done) + '/' + this.fmt(all); },
  // A cell's badge, as the game marks a node: where you stand in the line, or MAX.
  badge(first) {
    const at = R.position(FAMILY[first], this.mine.levels);
    if (!at.known) return '?';
    if (at.complete) return this.say('max', 'Max');
    const tier = this.numeral(at.tech), lv = this.fmt(at.level) + '/' + this.fmt(at.tech.max);
    return tier ? tier + ' ' + lv : lv;
  },
  // A research line as one position: its tier numeral (I…VII) when it has tiers, and where you stand.
  numeral(tech) { const family = R.familyOf(tech.key); return family.tiers.length > 1 ? tech.name.slice(family.family.length).trim() : ''; },
  famState(first) {
    const family = FAMILY[first], at = R.position(family, this.mine.levels);
    if (!at.known) return 'unread';
    if (at.complete) return 'done';
    return R.blocker(at.tech, at.level, this.mine.buildings, this.mine.levels) ? 'blocked' : at.done ? 'open' : 'none';
  },
  posText(first) {
    const family = FAMILY[first], at = R.position(family, this.mine.levels);
    if (!at.known) return '· ?';
    if (at.complete) return '· ✓';
    const tier = this.numeral(at.tech), lv = this.fmt(at.level) + '/' + this.fmt(at.tech.max);
    return '· ' + (tier ? tier + ' ' + lv : lv);
  },
  share(first) { const at = R.position(FAMILY[first], this.mine.levels); return at.known ? Math.round(at.done / at.total * 1000) / 10 : 0; },
  rowLabel(first) { const family = FAMILY[first]; return family.family + ': ' + this.posText(first); },
  // The row's right-hand note: the next level's time at your speed, what holds it back, or a prompt.
  nextText(first) {
    const family = FAMILY[first], at = R.position(family, this.mine.levels);
    if (!at.known || at.complete) return '';
    const tech = at.tech, block = R.blocker(tech, at.level, this.mine.buildings, this.mine.levels);
    if (block && block.kind === 'building') return this.say('needsBuilding', 'needs {building} {level}', { building: this.t('town.building.' + block.building, block.building), level: block.level });
    if (block) return this.say('needsTech', 'needs {name} level {level}', { name: R.find(block.key).name, level: this.fmt(block.level) });
    return this.say('next', 'Next: {step}', { step: this.duration(R.seconds(tech.levels[at.level].seconds, this.mine.speed)) });
  },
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
  // Opens on a family at its position; the tier row picks which tier the level grid sets.
  open(first) { this.picking = first; this.filled = 0; this.sheetTier = R.position(FAMILY[first], this.mine.levels).tier; },
  sheetTier: 0,
  get filledNote() { return this.filled ? this.say('filled', 'Also filled in {n} researches it needs, at the least level each needs.', { n: this.fmt(this.filled) }) : ''; },
  get sheet() {
    const first = this.picking;
    if (!first) return null;
    const family = FAMILY[first], at = R.position(family, this.mine.levels), tier = Math.min(this.sheetTier, family.tiers.length - 1), tech = family.tiers[tier];
    // Your level in the chosen tier, read from your position: earlier tiers done, later ones 0.
    const lv = !at.known ? null : tier < at.tier ? tech.max : tier > at.tier ? 0 : at.level, many = tech.max > 20;
    const grid = (many ? [0, tech.max] : Array.from({ length: tech.max + 1 }, (_, n) => n)).map(n => ({ value: n, text: n === tech.max && many ? this.say('max', 'Max') : this.fmt(n), pressed: String(lv === n) }));
    const tiers = family.tiers.map((t, i) => ({ i, text: this.numeral(t), pressed: String(i === tier), state: !at.known ? 'unread' : i < at.tier || (i === at.tier && at.complete) ? 'done' : i === at.tier ? 'here' : 'ahead' }));
    let total = 0;
    family.tiers.forEach(t => { const v = R.level(this.mine.levels, t.key); if (v) total += R.valueAt(t, v); });
    const top = family.tiers.reduce((n, t) => n + R.valueAt(t, t.max), 0);
    const out = {
      name: family.family, stat: family.stat, icon: '../img/research/' + family.icon + '.webp', tiers, max: tech.max, level: lv === null ? '' : lv, many, grid,
      now: family.unlock ? '' : (total ? this.value(tech, total) + ' · ' : '') + this.say('top', 'top {n}', { n: this.value(tech, top) }),
      next: at.known && !at.complete, blocked: false, nextTitle: '', nextLine: '', costs: []
    };
    if (out.next) {
      const t = at.tech, step = t.levels[at.level], block = R.blocker(t, at.level, this.mine.buildings, this.mine.levels), parts = [this.duration(R.seconds(step.seconds, this.mine.speed))];
      if (!t.unlock) parts.unshift(this.value(t, step.value - (at.level ? t.levels[at.level - 1].value : 0)));
      if (block && block.kind === 'building') parts.push(this.say('needsBuilding', 'needs {building} {level}', { building: this.t('town.building.' + block.building, block.building), level: block.level }));
      else if (block) parts.push(this.say('needsTech', 'needs {name} level {level}', { name: R.find(block.key).name, level: this.fmt(block.level) }));
      const name = this.numeral(t), step1 = this.say('nextLevel', 'Level {n}', { n: this.fmt(at.level + 1) });
      Object.assign(out, { blocked: Boolean(block), nextTitle: this.say('next', 'Next: {step}', { step: name ? name + ' ' + step1 : step1 }), nextLine: parts.join(' · '), costs: this.costs(R.climb(t, at.level, at.level + 1), false) });
    }
    return out;
  },

  // ── Writes ────────────────────────────────────────────────────────────
  // A level in the chosen tier places the whole line (earlier tiers done, later ones 0) and the
  // other lines the game needed first, at the least each needed. Not sure forgets this line.
  choose(value) {
    const store = Alpine.store('ledger').store, first = this.picking;
    if (!store || !first) return;
    const family = FAMILY[first], tier = Math.min(this.sheetTier, family.tiers.length - 1), raw = String(value).trim();
    let write;
    if (raw === '') { write = {}; family.tiers.forEach(t => { write[t.key] = null; }); this.filled = 0; }
    else {
      const n = Math.max(0, Math.min(family.tiers[tier].max, Math.round(Number(raw))));
      if (!Number.isFinite(n)) return;
      write = R.placeWith(family, tier, n, this.mine.levels);
      this.filled = new Set(Object.keys(write).map(k => R.familyOf(k)).filter(f => f !== family)).size;
    }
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
