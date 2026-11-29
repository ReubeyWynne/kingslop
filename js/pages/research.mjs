/* The Research page: every Academy and War Academy research with your level, what it gives now,
   what the next level costs and needs, and what each tree still costs to finish at your research
   speed. research/index.html binds to it with x-data="researchPage" on <main>.

   Levels and the research speed are the shared save's `research` section (PLAYER-LEDGER.md);
   the Academy and War Academy levels are its buildings.levels, set on Building requirements or
   the Town Centre. The sums are js/research-plan.mjs. */
import { Alpine, words } from '../alpine.mjs';
import R from '../research-plan.mjs';

const ICONS = { bread: 'bread', wood: 'wood', stone: 'stone', iron: 'iron', gold: 'gold', 'truegold-dust': 'truegold-dust', 'tempered-truegold': 'tempered-truegold' };
const NAMES = { bread: 'priority.item.bread', wood: 'priority.item.wood', stone: 'priority.item.stone', iron: 'priority.item.iron', gold: 'research.gold', 'truegold-dust': 'ks.available.item.truegold-dust', 'tempered-truegold': 'priority.item.tempered-truegold' };
const EN = { bread: 'Bread', wood: 'Wood', stone: 'Stone', iron: 'Iron', gold: 'Gold', 'truegold-dust': 'Truegold Dust', 'tempered-truegold': 'Tempered Truegold' };
const EMPTY = { levels: {}, speed: null, buildings: {} };

function read() {
  const snapshot = Alpine.store('ledger').snapshot;
  if (!snapshot) return EMPTY;
  const research = snapshot.research || {};
  return { levels: research.levels || {}, speed: research.speed === undefined ? null : research.speed, buildings: (snapshot.buildings || {}).levels || {} };
}

Alpine.data('researchPage', () => ({
  ...words,
  seal: null,
  get mine() { Alpine.store('ledger').v; return read(); },
  get writable() { return Boolean(Alpine.store('ledger').store); },
  say(key, fallback, values) { return this.t('research.' + key, fallback, values); },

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
  // Cost tiles for one bill: the short figure, the exact one in the title, what you hold marked when short.
  costs(total, withHave) {
    const out = [];
    R.RESOURCES.forEach((r, at) => {
      const n = total.cost[at];
      if (!n) return;
      const have = withHave ? this.held(r) : null, short = have !== null && have < n;
      out.push({ r, art: '../img/items/' + ICONS[r] + '.webp', amount: this.amount(n), name: this.item(r), short: have === null ? null : String(short),
        title: this.fmt(n) + ' ' + this.item(r) + (have !== null ? ' · ' + this.t('reqs.haveTitle', 'you have {n}', { n: this.fmt(have) }) : ''),
        have: have === null ? '' : this.t(short ? 'reqs.haveShort' : 'reqs.haveEnough', short ? 'have {n}' : 'have {n} ✓', { n: this.amount(have) }) });
    });
    return out;
  },
  held(id) { const snapshot = Alpine.store('ledger').snapshot; if (!snapshot) return null; try { return globalThis.PlayerLedger.confirmed(snapshot, id); } catch (ignored) { return null; } },

  // ── Your research ─────────────────────────────────────────────────────
  get speedField() { const s = this.mine.speed; return s === null ? '' : s; },
  building(id) { const level = this.mine.buildings[id]; return level === undefined || level === null ? '?' : level; },
  part(building) {
    const ids = R.TREES.filter(tree => tree.building === building).map(tree => tree.id), out = { done: 0, levels: 0, unread: 0, cost: R.RESOURCES.map(() => 0), seconds: 0 };
    ids.forEach(id => {
      const t = R.tree(id, this.mine.levels, this.mine.speed);
      out.done += t.done; out.levels += t.levels; out.unread += t.unread.length; out.seconds += t.remaining.time;
      t.remaining.cost.forEach((n, at) => { out.cost[at] += n; });
    });
    return out;
  },
  partCosts(building) { return this.costs(this.part(building), true); },
  partLine(building) {
    const p = this.part(building);
    if (p.done >= p.levels) return this.say('allDone', 'Every level researched.');
    return this.say('partLine', '{done} of {levels} levels researched · {time} of research left', { done: this.fmt(p.done), levels: this.fmt(p.levels), time: this.duration(p.seconds) });
  },
  partUnread(building) { const n = this.part(building).unread; return n ? this.say('unread', '{n} researches not entered yet are counted from level 0.', { n: this.fmt(n) }) : ''; },
  // Research and general speedups (minutes) against the time left in both buildings.
  get speedups() {
    const research = this.held('speedup-research'), general = this.held('speedup-general');
    if (research === null && general === null) return '';
    const minutes = (research || 0) + (general || 0);
    return this.say('speedups', 'Your research and general speedups: {time}.', { time: this.duration(minutes * 60) });
  },

  // ── One tree ──────────────────────────────────────────────────────────
  treeLine(id) {
    const t = R.tree(id, this.mine.levels, this.mine.speed);
    if (t.done >= t.levels) return this.say('allDone', 'Every level researched.');
    return this.say('treeLine', '{done} of {levels} levels · {time} left', { done: this.fmt(t.done), levels: this.fmt(t.levels), time: this.duration(t.remaining.time) });
  },
  treeCosts(id) { return this.costs(R.tree(id, this.mine.levels, this.mine.speed).remaining, true); },

  // ── One research ──────────────────────────────────────────────────────
  pick(key) { const lv = R.level(this.mine.levels, key); return lv === null ? '' : String(lv); },
  state(key) {
    const tech = R.find(key), lv = R.level(this.mine.levels, key);
    if (lv === null) return 'unread';
    if (lv >= tech.max) return 'done';
    return R.blocker(tech, lv, this.mine.buildings, this.mine.levels) ? 'blocked' : 'open';
  },
  now(key) {
    const tech = R.find(key), lv = R.level(this.mine.levels, key);
    if (tech.unlock) return lv ? this.say('unlocked', 'Unlocked') : '';
    return lv ? this.value(tech, R.valueAt(tech, lv)) + ' · ' + this.say('top', 'top {n}', { n: this.value(tech, R.valueAt(tech, tech.max)) }) : this.say('top', 'top {n}', { n: this.value(tech, R.valueAt(tech, tech.max)) });
  },
  next(key) {
    const tech = R.find(key), lv = R.level(this.mine.levels, key) || 0;
    if (lv >= tech.max) return this.say('maxed', 'Maxed');
    const step = tech.levels[lv], parts = [this.say('nextLevel', 'Level {n}', { n: this.fmt(lv + 1) })];
    parts.push(this.duration(R.seconds(step.seconds, this.mine.speed)));
    const block = R.blocker(tech, lv, this.mine.buildings, this.mine.levels);
    if (block && block.kind === 'building') parts.push(this.say('needsBuilding', 'needs {building} {level}', { building: this.t('town.building.' + block.building, block.building), level: block.level }));
    else if (block) parts.push(this.say('needsTech', 'needs {name} level {level}', { name: R.find(block.key).name, level: this.fmt(block.level) }));
    return parts.join(' · ');
  },
  nextCosts(key) {
    const tech = R.find(key), lv = R.level(this.mine.levels, key) || 0;
    return lv >= tech.max ? [] : this.costs(R.climb(tech, lv, lv + 1), false);
  },

  // ── What your research gives ─────────────────────────────────────────
  get bonuses() {
    return R.stats(this.mine.levels).filter(row => row.value).map(row => ({ stat: row.stat, now: '+' + this.figure(row.value, row.percent), top: '+' + this.figure(row.top, row.percent) }));
  },
  get bonusesEmpty() { return this.bonuses.length ? '' : this.say('bonusesEmpty', 'Enter your research levels to see what they give.'); },

  // ── Writes ────────────────────────────────────────────────────────────
  edit(input) {
    const store = Alpine.store('ledger').store;
    if (!store) return;
    const raw = input.value.trim();
    try {
      if (input.dataset.field === 'speed') {
        const n = raw === '' ? null : Number(raw.replace(',', '.'));
        if (n !== null && !(Number.isFinite(n) && n >= 0 && n <= 100000)) throw new Error('range');
        store.setResearchSpeed(n);
      } else {
        store.setResearch({ [input.dataset.tech]: raw === '' ? null : Number(raw) });
      }
      this.seal = 'saved';
    } catch (cause) { this.seal = 'failed'; }
  },
  get sealText() { return this.seal ? this.t(this.seal === 'saved' ? 'gear.saved' : 'gear.saveFailed', '') : ''; }
}));
