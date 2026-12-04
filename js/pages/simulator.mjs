/* The Battle Simulator (battle-simulator/). battle-simulator/index.html binds to it with
   x-data="simulator" on the console.

   One report read once, four fights answered from it:
   - Bear ratio: the lead's ideal troop mix (MATHS.md §4–5).
   - Bear march: your own march's split measured against that ratio.
   - Mystic Trial: the stage from its report, fought by the battle engine
     (js/battle-engine.mjs), plus a sweep of every mix of your march.
   - Battle: any two sides you can type, fought the same way.

   The sheet is `f`, every field's text keyed by its input's id, kept on this device under
   bh:sim:v1 as it always has been. Heroes join the fights (Mystic Trial and Battle): each side
   picks three leads and up to four joiners, and js/combat.mjs turns their skills into the
   engine's effects. Only skills are added — a hero's stats and gear are already in the
   report's Bonus Details. The bear modes stay hero-less: an ALL-TROOP skill cancels out of a
   bear split (SIM-PROPOSAL.md §10).

   The shared tabs select a mode, the troop roster edits the player save, and imports
   update this sheet's local draft. */
import { Alpine, words } from '../alpine.mjs';
import E from '../battle-engine.mjs';
import Combat from '../combat.mjs';
import SimAccount from '../sim-account.mjs';
import MysticPlan from '../mystic-plan.mjs';
import { DRAFT_KEY, DRAFT_CHANGE, STARTER_COUNT, readDraft, writeDraft } from '../simulator-draft.mjs';
import { isGuest, slotKey } from '../save-slots.mjs';

const lang = () => Alpine.store('i18n').v;
const ledger = () => globalThis.PlayerLedger.current();

// ── The three troop types, in troop-table order, and the report's four stat columns ──
const TYPES = [
  { key: 'inf', nameKey: 'sim.calc.inf', fallback: 'Infantry' },
  { key: 'cav', nameKey: 'sim.calc.cav', fallback: 'Cavalry' },
  { key: 'arc', nameKey: 'sim.calc.arc', fallback: 'Archery' }
];
const STATS = [
  { key: 'atk', save: 'attack', nameKey: 'sim.calc.atk', fallback: 'Attack %' },
  { key: 'let', save: 'lethality', nameKey: 'sim.calc.let', fallback: 'Lethality %' },
  { key: 'def', save: 'defense', nameKey: 'sim.load.def', fallback: 'Defense %' },
  { key: 'hea', save: 'health', nameKey: 'sim.load.hea', fallback: 'Health %' }
];
const MARCH = { n: ['sim.dmg.thCount', 'troops'], tier: ['sim.dmg.thTier', 'tier'], tg: ['sim.dmg.thTg', 'TG'] };
const SIDES = ['sim-', 'sim-foe-'];
// A march can field several tiers of one troop type, as the game's march screen does: each
// type has up to three tier rows. Row 1 keeps the original ids (sim-n-inf, sim-tier-inf,
// sim-tg-inf); rows 2 and 3 add their number (sim-n2-inf …). sim-rows-inf counts the rows shown.
const SLOTS = ['', '2', '3'];

const MODES = ['bear-ratio', 'bear-damage', 'mystic', 'battle'];
const DEFAULT_MODE = 'bear-ratio';
// Old links: the PvE bench became the battle mode, which fights beasts too.
const ALIASES = { pve: 'battle' };
// Which blocks each mode shows. ratio and bear-march carry the one line that differs between
// the two bear modes.
const GROUPS = {
  'bear-ratio': ['bear', 'ratio'],
  'bear-damage': ['bear', 'march', 'bear-march'],
  'mystic': ['fight', 'march', 'mystic'],
  'battle': ['fight', 'march', 'battle']
};

const roomName = room => words.t('sim.mystic.r.' + room.key, room.name);

// ── The bear weights (MATHS.md §2) ──
// The published weights at the table's reference row, T6/TG0 — exactly where ⅓ / 1 / 4.4⁄3
// comes from. Tier enters as ONE shared scale for the whole march, taken from the infantry
// series (attack 1 : 3 : 4, MATHS.md §6.2), so a uniform tier cancels exactly and the march
// panel can never disagree with the ratio panel; only a mixed-tier march moves the optimum.
const WEIGHTS = [1 / 3, 1, 4.4 / 3];
const REF_TIER = 6, REF_TG = 0;
const tierScale = (tier, tg) => E.baseAtk(0, tier, tg) / E.baseAtk(0, REF_TIER, REF_TG);
// The archers' second ×1.1 vs the all-infantry bear, from T7+ / TG3+ (MATHS.md §2); the flat
// ×1.1 is already inside WEIGHTS[2].
const typeWeight = (i, tier, tg) => WEIGHTS[i] * tierScale(tier, tg) * (i === 2 && E.hasSecondSkill(tier, tg) ? 1.1 : 1);
// The same weight for a type fielding several tiers: the engine's blend of the rows (taken on
// the infantry series, like tierScale), with the second skill from the best row.
const rowsWeight = (i, rows) => {
  if (rows.length === 1) return typeWeight(i, rows[0].tier, rows[0].tg);
  const b = E.blend(0, rows);
  return WEIGHTS[i] * b.atk / E.baseAtk(0, REF_TIER, REF_TG) * (i === 2 && b.s2 ? 1.1 : 1);
};

// ── Numbers ──
const locale = () => (globalThis.I18N && I18N.locale) || 'en-GB';
// A fixed-precision number in the active locale's digits.
function numFmt(x, digits = 0) {
  lang();
  try { return x.toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits }); }
  catch (e) { return x.toFixed(digits); }
}
const pct = x => numFmt(x, 1) + '%';
const pct0 = x => numFmt(Math.round(x)) + '%';
// "50 / 15 / 35" — a mix in infantry / cavalry / archer order, always LTR.
const mixText = f => f.map(x => numFmt(Math.round(x * 1000) / 10, x * 1000 % 10 ? 1 : 0)).join(' / ');
const total = n => n[0] + n[1] + n[2];
const escape = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const t = (key, fallback, vars) => words.t(key, fallback, vars);
const rowsTotal = rows => rows.reduce((sum, row) => sum + row.n, 0);
const mixHtml = f => '<span class="mix">' + mixText(f) + '</span>';
const EMPTY_FIGHT = ['sim.fight.empty', 'Give both sides some troops — the fight needs two armies.'];

const sumSquares = weights => weights.reduce((acc, weight) => acc + weight * weight, 0);
const idealShare = (weight, sum) => sum > 0 ? weight * weight / sum : 0;

function splitCounts(total, inf, cav) {
  const ni = Math.round(inf), nc = Math.round(cav);
  return [ni, nc, Math.max(0, total - ni - nc)];
}

// ── The sheet: every field's starting text, and what a saved sheet may put back ──
function writeRow(fields, prefix, key, slot, n = '', tier = 10, tg = 0) {
  const suffix = slot + '-' + key;
  fields[prefix + 'n' + suffix] = String(n);
  fields[prefix + 'tier' + suffix] = String(tier);
  fields[prefix + 'tg' + suffix] = String(tg);
}
function blankSheet() {
  const f = {};
  SIDES.forEach(p => {
    TYPES.forEach(ty => {
      for (const slot of SLOTS) writeRow(f, p, ty.key, slot, slot ? '' : STARTER_COUNT);
      f[p + 'rows-' + ty.key] = '1';
      STATS.forEach(s => { f[p + s.key + '-' + ty.key] = p === 'sim-foe-' ? '200' : s.key === 'atk' || s.key === 'def' ? '250' : '163'; });
      f[p + 'hero-' + ty.key] = ''; f[p + 'hero-lv-' + ty.key] = '5'; f[p + 'hero-gear-' + ty.key] = '0'; f[p + 'hero-sk-' + ty.key] = '';
    });
    for (let i = 1; i <= Combat.MAX_JOINERS; i++) { f[p + 'join-' + i] = ''; f[p + 'join-lv-' + i] = '5'; }
  });
  return Object.assign(f, { 'sim-ms-stage': '', 'sim-ms-size-coliseum': '150000', 'sim-ms-size-spire': '150000', 'sim-fight-role': 'solo', 'sim-sw-step': '0.05', 'sim-sw-battles': '50', 'sim-sw-mininf': '0', 'sim-sw-maxinf': '100', 'sim-sw-mincav': '0', 'sim-sw-maxcav': '100' });
}
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
const heroKeys = () => [''].concat(Object.keys((globalThis.CombatData && CombatData.heroSkills) || {}));
// A select takes back only one of its own options; a typed box takes any text.
const CHOICES = [
  [/^sim-(foe-)?tier\d?-/, () => range(1, 11)], [/^sim-(foe-)?tg\d?-/, () => range(0, 8)],
  [/^sim-(foe-)?rows-/, () => range(1, SLOTS.length)],
  [/-lv-/, () => range(1, 5)], [/-gear-/, () => range(0, 10)],
  [/^sim-(foe-)?(hero|join)-/, heroKeys],
  [/^sim-fight-role$/, () => ['solo', 'rally', 'defender']],
  [/^sim-sw-step$/, () => ['0.1', '0.05', '0.025', '0.02']],
  [/^sim-sw-battles$/, () => BATTLE_CHOICES]
];
// A lead's three skill levels as the save has them ("5,5,4"), set only by "Use my heroes".
const SKILLS = /^[0-5],[0-5],[0-5]$/;
function allowed(id, v) {
  if (/-sk-/.test(id)) return v === '' || SKILLS.test(v);
  if (/^sim-ms-/.test(id)) return typeof v === 'string' && v.length <= 12;
  const rule = CHOICES.find(c => c[0].test(id));
  return !rule || rule[1]().includes(v);
}

// ── The fight roles ──
// In a field fight both sides march alone; in a rally one side rallies and the other holds a
// garrison. Joiners only count in those two, and exclusive gear only in its own role.
const FOE_ROLE = { solo: 'solo', rally: 'defender', defender: 'rally' };

// ── The sweep ──
const FIGHT_BATTLES = 200;   // the fight as typed: a few milliseconds, so it keeps up with typing
const SWEEP_CAP = 100000;    // battles per sweep, mixes × battles
const BATTLE_CHOICES = ['20', '50', '100', '250'];
const fits = (cells, battles) => !cells || cells * battles <= SWEEP_CAP;
const NO_ROWS = Object.fromEntries(['inf', 'cav', 'arc', 'sum'].map(k => [k, { you: '', left: '', foe: '', foeLeft: '' }]));

// The triangle: barycentric, infantry top, cavalry bottom-left, archers bottom-right. One
// square rule cell per mix, the signal's opacity carrying the win chance.
const TRI = { inf: [160, 22], cav: [26, 254], arc: [294, 254] };
const triPoint = f => [f[0] * TRI.inf[0] + f[1] * TRI.cav[0] + f[2] * TRI.arc[0], f[0] * TRI.inf[1] + f[1] * TRI.cav[1] + f[2] * TRI.arc[1]];
const svg = (tag, attrs, text) => '<' + tag + Object.keys(attrs).map(k => ' ' + k + '="' + escape(attrs[k]) + '"').join('') + '>' + (text != null ? escape(text) : '') + '</' + tag + '>';

function readMode() {
  let m = (location.search.match(/[?&]mode=([^&]+)/) || [])[1];
  m = m ? decodeURIComponent(m) : '';
  m = ALIASES[m] || m;
  return MODES.includes(m) ? m : DEFAULT_MODE;
}
// ?mode=… opens a fight, and every other param (?lang=…) survives a switch.
function modeUrl(m) {
  const keep = location.search.replace(/^\?/, '').split('&').filter(kv => kv && !/^mode=/.test(kv));
  keep.push('mode=' + m);
  return location.pathname + '?' + keep.join('&') + location.hash;
}

Alpine.data('simulator', options => {
  // The leads' names by key, from the page (data-heroes="key:Name|…").
  const names = {};
  String(options.heroes || '').split('|').forEach(pair => { const at = pair.indexOf(':'); if (at > 0) names[pair.slice(0, at)] = pair.slice(at + 1); });
  // Mystic Trial rooms reset at 00:00 UTC, not the reader's midnight.
  const rooms = JSON.parse(options.rooms);
  const todayRooms = () => {
    const day = new Date().getUTCDay();
    return rooms.filter(room => room.days.includes(day));
  };
  // Outside Alpine's reactivity: the fight's memo, the last sweep and its worker. `rev` is
  // what bindings of the last sweep track.
  let fightMemo = { key: null, r: null }, roomMemo = { key: null, room: null };
  let lastSweep = null, worker = null, seq = 0, again = false, queueTimer = 0;
  let draft = {}, baseline, onDraft, onStorage;
  // The mined stage table, fetched once, and the last stage plan.
  let stageTable = null, lastPlan = null;

  return {
    f: blankSheet(),
    mode: readMode(), view: 'armies', room: null,
    dialog: null, troop: { you: 'inf', foe: 'inf' },
    jump: 0, reveal: 0, rev: 0,
    busy: false, run: null, note: null,
    sealed: null, ledgerNote: null, accountNote: null, planning: false, planRev: 0, planNote: null,

    init() {
      let saved, unavailable = false;
      try { saved = readDraft(); } catch (cause) { unavailable = true; }
      if (saved) {
        draft = saved;
        for (const [id, v] of Object.entries(saved)) {
          if (typeof v === 'string' && Object.hasOwn(this.f, id) && allowed(id, v)) this.f[id] = v;
        }
        if (typeof saved.room === 'string') this.room = saved.room || null;
      }
      baseline = { room: this.room || '', ...this.f };
      // On a first visit in a fight mode, the sheet starts from your save.
      if (!saved && !unavailable && this.shows('fight')) this.load();
      onDraft = () => this.refreshDraft();
      onStorage = event => { if (!isGuest() && event.key === slotKey(DRAFT_KEY)) onDraft(); };
      globalThis.addEventListener(DRAFT_CHANGE, onDraft);
      globalThis.addEventListener('storage', onStorage);
      // A selection the grid can't afford steps down to the largest one that fits.
      Alpine.effect(() => this.fitBattles());
      // The report stats widget can hand its projection to your side of the sheet.
      globalThis.ReportStats?.onApply(payload => this.applyReport(payload));
    },
    /* The widget's projection as your side: its Bonus Details (with buffs, without widget
       skills, which the fight adds from the widget level), the seated heroes and the role.
       Outside Battle the side fights solo, as useAccount leaves it. */
    applyReport({ role, stats, lineup }) {
      this.f['sim-fight-role'] = this.mode === 'battle' ? ({ rally: 'rally', garrison: 'defender' })[role] || 'solo' : 'solo';
      TYPES.forEach((ty, i) => {
        const c = lineup[i];
        this.f['sim-hero-' + ty.key] = c ? c.key : '';
        this.f['sim-hero-lv-' + ty.key] = String(c ? Math.max(1, ...c.levels) : 5);
        this.f['sim-hero-sk-' + ty.key] = c ? c.levels.join(',') : '';
        this.f['sim-hero-gear-' + ty.key] = String(c ? c.widget : 0);
        STATS.forEach(s => { this.f['sim-' + s.key + '-' + ty.key] = String(stats[s.key][i]); });
      });
      this.edited();
    },
    destroy() {
      globalThis.ReportStats?.onApply(null);
      clearTimeout(queueTimer);
      if (worker) worker.terminate();
      globalThis.removeEventListener(DRAFT_CHANGE, onDraft);
      globalThis.removeEventListener('storage', onStorage);
    },

    // ── Reading the sheet ──
    num(id) { const v = parseFloat(this.f[id]); return isFinite(v) ? v : 0; },
    pick(id, fallback) { const v = parseInt(this.f[id], 10); return isFinite(v) ? v : fallback; },
    bonus(id) { return Math.max(0, this.num(id)); },
    // The lead's A factor per type. A negative percentage is not a stat — floored at zero.
    leadA() {
      return TYPES.map(({ key }) => (1 + this.bonus('sim-atk-' + key) / 100) * (1 + this.bonus('sim-let-' + key) / 100));
    },
    // An empty sheet is not a lead with zeroes — it is no answer yet.
    anyStat() { return STATS.some(s => TYPES.some(ty => this.bonus('sim-' + s.key + '-' + ty.key) > 0)); },
    // A type's tier rows as shown: [{ n, tier, tg }], row 1 first.
    shown(prefix, key) { return Math.min(SLOTS.length, Math.max(1, this.pick(prefix + 'rows-' + key, 1))); },
    rows(prefix, key) {
      return SLOTS.slice(0, this.shown(prefix, key)).map(k => ({
        n: Math.max(0, Math.floor(this.num(prefix + 'n' + k + '-' + key))),
        tier: this.pick(prefix + 'tier' + k + '-' + key, 10), tg: this.pick(prefix + 'tg' + k + '-' + key, 0)
      }));
    },
    typeCount(prefix, key) { return rowsTotal(this.rows(prefix, key)); },
    // Another tier row for a type, or one taken away: the rows below it move up.
    addRow(prefix, key) {
      const k = this.shown(prefix, key);
      if (k >= SLOTS.length) return;
      const tier = this.pick(prefix + 'tier' + SLOTS[k - 1] + '-' + key, 10);
      writeRow(this.f, prefix, key, SLOTS[k], '', Math.max(1, tier - 1));
      this.f[prefix + 'rows-' + key] = String(k + 1);
      this.edited();
    },
    removeRow(prefix, key, at) {
      const k = this.shown(prefix, key);
      if (k <= 1) return;
      for (let i = at; i < k - 1; i++) {
        for (const field in MARCH) this.f[prefix + field + SLOTS[i] + '-' + key] = this.f[prefix + field + SLOTS[i + 1] + '-' + key];
      }
      writeRow(this.f, prefix, key, SLOTS[k - 1]);
      this.f[prefix + 'rows-' + key] = String(k - 1);
      this.edited();
    },
    // One side as the engine takes it. A type with several tier rows goes in as side.mix.
    side(prefix) {
      const side = { n: [], tier: [], tg: [], atk: [], let: [], def: [], hea: [] };
      let mixed = false;
      const mix = TYPES.map((ty, i) => {
        const rows = this.rows(prefix, ty.key);
        if (rows.length > 1) mixed = true;
        side.n[i] = rowsTotal(rows);
        side.tier[i] = rows[0].tier;
        side.tg[i] = rows[0].tg;
        STATS.forEach(s => { side[s.key][i] = this.bonus(prefix + s.key + '-' + ty.key); });
        return rows;
      });
      if (mixed) side.mix = mix;
      side.skills = globalThis.CombatData ? Combat.side(CombatData, this.lineup(prefix)) : [];
      return side;
    },
    role(prefix) {
      const mine = FOE_ROLE[this.f['sim-fight-role']] ? this.f['sim-fight-role'] : 'solo';
      return prefix === 'sim-foe-' ? FOE_ROLE[mine] : mine;
    },
    lineup(prefix) {
      const heroes = TYPES.filter(ty => this.f[prefix + 'hero-' + ty.key]).map(ty => ({
        key: this.f[prefix + 'hero-' + ty.key],
        levels: SKILLS.test(this.f[prefix + 'hero-sk-' + ty.key]) ? this.f[prefix + 'hero-sk-' + ty.key].split(',').map(Number)
          : [0, 1, 2].map(() => this.pick(prefix + 'hero-lv-' + ty.key, 5)),
        widget: this.pick(prefix + 'hero-gear-' + ty.key, 0)
      }));
      const joiners = [];
      for (let i = 1; i <= Combat.MAX_JOINERS; i++) if (this.f[prefix + 'join-' + i]) joiners.push({ key: this.f[prefix + 'join-' + i], level: this.pick(prefix + 'join-lv-' + i, 5) });
      return { role: this.role(prefix), heroes, joiners };
    },

    // ── Modes: the rail, the blocks each shows, the URL ──
    shows(group) { return GROUPS[this.mode].includes(group); },
    current(m) { return this.mode === m ? 'true' : null; },
    go(event, m) {
      // Leave modified clicks alone — those open a new tab.
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      this.mode = m;
      try { history.pushState({ mode: m }, '', modeUrl(m)); } catch (e) { /* file:// or a blocked history — the panel still switched */ }
    },
    popped() { this.mode = readMode(); },

    // ── The views, tabs and dialogs ──
    // A tab's state: the tabs widget moves focus and reports the pick as tabs:select.
    // group is 'view' (the phone's two halves) or a dialog's side, 'you' or 'foe'.
    tab(group, value) {
      const on = () => (group === 'view' ? this.view : this.troop[group]) === value;
      return { ':aria-selected'() { return String(on()); }, ':tabindex'() { return on() ? 0 : -1; } };
    },
    picked(detail) {
      if (detail.binding === 'view') this.view = detail.value;
    },
    pickTroop(side, detail) { if (detail.binding === 'troop') this.troop[side] = detail.value; },
    edit(id, side, troop) {
      if (troop) this.troop[side] = troop;
      this.dialog = id;
    },
    switchSide(fromSide, toSide) {
      this.troop[toSide] = this.troop[fromSide];
      this.dialog = 'sim-edit-' + toSide;
    },
    closeDialog(el) {
      if (this.dialog === el.id) this.dialog = null;
    },
    syncDialog(el) {
      if (this.dialog === el.id) {
        if (!el.open) el.showModal();
      } else if (el.open) el.close();
    },
    // A tap on the backdrop closes a dialog: the backdrop's clicks land on the dialog itself,
    // outside its box.
    closeOutside(event) {
      const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) this.dialog = null;
    },
    answer() { this.view = 'answer'; this.jump++; },

    // ── Quick army actions: apply a troop mix, swap both sides, clear a hero lineup ──
    applyMix(shares) {
      const sum = total(shares);
      if (!(sum > 0)) return;
      const cur = total(TYPES.map(({ key }) => this.typeCount('sim-', key)));
      const cap = cur > 0 ? cur : STARTER_COUNT * 3;
      const counts = splitCounts(cap, cap * shares[0] / sum, cap * shares[1] / sum);
      TYPES.forEach(({ key }, i) => {
        const tier = this.pick('sim-tier-' + key, 10), tg = this.pick('sim-tg-' + key, 0);
        writeRow(this.f, 'sim-', key, '', counts[i], tier, tg);
        for (const slot of SLOTS.slice(1)) writeRow(this.f, 'sim-', key, slot);
        this.f['sim-rows-' + key] = '1';
      });
      this.edited();
    },
    mixMatches(shares) {
      const sum = total(shares);
      const cur = TYPES.map(({ key }) => this.typeCount('sim-', key)), cap = total(cur);
      if (!(sum > 0) || !(cap > 0)) return false;
      return cur.every((n, i) => Math.abs(n / cap - shares[i] / sum) <= 0.015);
    },
    applyIdeal() {
      const A = this.leadA();
      const weights = TYPES.map(({ key }, i) => rowsWeight(i, this.rows('sim-', key)) * A[i]);
      const sum = sumSquares(weights);
      if (!(sum > 0)) return;
      this.applyMix(weights.map(w => idealShare(w, sum)));
    },
    get quickSplits() {
      if (this.mode === 'bear-damage') {
        const out = [
          { id: '5-15-80', label: '5 / 15 / 80', shares: [5, 15, 80] },
          { id: '10-10-80', label: '10 / 10 / 80', shares: [10, 10, 80] }
        ];
        if (this.ratio.ok) {
          const A = this.leadA();
          const weights = TYPES.map(({ key }, i) => rowsWeight(i, this.rows('sim-', key)) * A[i]);
          const sum = sumSquares(weights);
          if (sum > 0) out.push({ id: 'ideal', label: t('sim.army.ideal', 'Ideal'), shares: weights.map(w => idealShare(w, sum)) });
        }
        return out;
      }
      if (this.mode === 'mystic') {
        const room = this.activeRoom();
        if (room) {
          return [
            { id: 'start', label: room.start.join(' / '), shares: room.start },
            { id: 'alt', label: room.alt.join(' / '), shares: room.alt }
          ];
        }
      }
      return [
        { id: '50-20-30', label: '50 / 20 / 30', shares: [50, 20, 30] },
        { id: '60-20-20', label: '60 / 20 / 20', shares: [60, 20, 20] },
        { id: '50-15-35', label: '50 / 15 / 35', shares: [50, 15, 35] }
      ];
    },
    swapSides() {
      const swap = (a, b) => { const tmp = this.f[a]; this.f[a] = this.f[b]; this.f[b] = tmp; };
      TYPES.forEach(({ key }) => {
        for (const slot of SLOTS) {
          for (const field in MARCH) swap('sim-' + field + slot + '-' + key, 'sim-foe-' + field + slot + '-' + key);
        }
        swap('sim-rows-' + key, 'sim-foe-rows-' + key);
        STATS.forEach(s => swap('sim-' + s.key + '-' + key, 'sim-foe-' + s.key + '-' + key));
        swap('sim-hero-' + key, 'sim-foe-hero-' + key);
        swap('sim-hero-lv-' + key, 'sim-foe-hero-lv-' + key);
        swap('sim-hero-gear-' + key, 'sim-foe-hero-gear-' + key);
        swap('sim-hero-sk-' + key, 'sim-foe-hero-sk-' + key);
      });
      for (let i = 1; i <= Combat.MAX_JOINERS; i++) {
        swap('sim-join-' + i, 'sim-foe-join-' + i);
        swap('sim-join-lv-' + i, 'sim-foe-join-lv-' + i);
      }
      const role = this.f['sim-fight-role'];
      if (role === 'rally' || role === 'defender') this.f['sim-fight-role'] = FOE_ROLE[role];
      this.edited();
    },
    clearHeroes(prefix) {
      TYPES.forEach(({ key }) => {
        this.f[prefix + 'hero-' + key] = '';
        this.f[prefix + 'hero-lv-' + key] = '5';
        this.f[prefix + 'hero-gear-' + key] = '0';
        this.f[prefix + 'hero-sk-' + key] = '';
      });
      for (let i = 1; i <= Combat.MAX_JOINERS; i++) {
        this.f[prefix + 'join-' + i] = '';
        this.f[prefix + 'join-lv-' + i] = '5';
      }
      this.edited();
    },

    // ── The army tiles ──
    typeCountText(prefix, key) { const n = this.typeCount(prefix, key); return n > 0 ? words.fmt(n) : t('sim.army.none', 'none'); },
    stat(id) { lang(); return this.bonus(id).toLocaleString(locale(), { maximumFractionDigits: 1 }) + '%'; },
    tier(prefix, key) { return this.rows(prefix, key).map(r => 'T' + r.tier + ' · TG' + r.tg).join(' + '); },
    // A troop type the march leaves out reads dimmer on its tile.
    emptyType(prefix, key) { return this.typeCount(prefix, key) <= 0 ? '' : null; },
    // The composed accessible names: side, type and stat, in the active language.
    label(prefix, type, field) {
      const ty = TYPES.find(x => x.key === type), s = STATS.find(x => x.key === field), m = MARCH[field];
      const name = t(ty.nameKey, ty.fallback) + ' — ' + (s ? t(s.nameKey, s.fallback) : t(m[0], m[1]));
      return prefix === 'sim-foe-' ? t('sim.foe.title', 'The opponent') + ' — ' + name : name;
    },
    // The card's line: the leads by name, and how many joiners count.
    heroLine(prefix) {
      const { role, heroes, joiners } = this.lineup(prefix), shown = heroes.map(({ key }) => names[key] || key);
      if (role !== 'solo' && joiners.length) shown.push(t('sim.heroes.joined', '{n} joiners', { n: numFmt(joiners.length) }));
      return shown.join(' · ');
    },

    // ── The ratio (MATHS.md §4–5) ──
    // w = (A_inf/3, A_cav, 4.4·A_arc/3)      f_t ∝ w_t²      K = √(Σ w_t²)
    get ratio() {
      const A = this.leadA(), w = [A[0] / 3, A[1], (4.4 * A[2]) / 3];
      const sum = sumSquares(w), rows = {};
      TYPES.forEach(({ key }, i) => { rows[key] = { a: numFmt(A[i], 2) + '×', w: numFmt(w[i], 2), share: pct(idealShare(w[i], sum) * 100) }; });
      const ok = sum > 0 && this.anyStat();
      return {
        ok, rows,
        headline: !ok ? t('sim.calc.noStats', 'Fill in the lead’s <b>attack</b> and <b>lethality</b> above — the ratio comes from their stats.')
          : t('sim.calc.headline', 'With this lead, the ideal march is <b>{inf}</b> infantry, <b>{cav}</b> cavalry, <b>{arc}</b> archers.', { inf: rows.inf.share, cav: rows.cav.share, arc: rows.arc.share }),
        k: ok ? t('sim.calc.k', 'Leader strength K = <b>{k}</b>', { k: numFmt(Math.sqrt(sum), 2) }) : ''
      };
    },

    // ── The bear march (MATHS.md §1–3) ──
    // Damage per type is √N_t · base_t · A_t, so the best a march of N troops can do for a given
    // lead is √N · K_b with K_b = √(Σ (base_t·A_t)²) — and the ratio between the two is the
    // cosine between (base_t·A_t) and the square roots of your shares. 100% exactly at the
    // lead's optimum, at any march size, which is what lets the panel answer without a damage scale.
    get march() {
      const A = this.leadA(), n = [];
      const weights = TYPES.map(({ key }, i) => {
        const rows = this.rows('sim-', key);
        n[i] = rowsTotal(rows);
        return rowsWeight(i, rows) * A[i];
      });
      const sum = sumSquares(weights), share = weights.map(w => idealShare(w, sum)), count = total(n), K = Math.sqrt(sum);
      const ok = count > 0 && K > 0 && this.anyStat(), rows = {};
      const eff = ok ? weights.reduce((dot, w, i) => dot + w * Math.sqrt(n[i]), 0) / (Math.sqrt(count) * K) : 0;
      TYPES.forEach(({ key }, i) => { rows[key] = { n: numFmt(n[i]), yours: pct(count ? n[i] / count * 100 : 0), ideal: pct(share[i] * 100) }; });
      return {
        ok, rows,
        headline: ok ? t('sim.dmg.headline', 'Your split converts <b>{eff}</b> of what these troops could do for this lead.', { eff: pct(eff * 100) })
          : t('sim.dmg.noStats', 'Fill in the lead’s stats above and your troop counts — the split needs both.'),
        ideal: ok ? t('sim.dmg.ideal', 'Split the lead’s way, that same march is <b>≈{inf}</b> infantry, <b>≈{cav}</b> cavalry, <b>≈{arc}</b> archers.',
          { inf: numFmt(Math.round(count * share[0])), cav: numFmt(Math.round(count * share[1])), arc: numFmt(Math.round(count * share[2])) }) : ''
      };
    },
    get totalLine() {
      const n = TYPES.map(({ key }) => this.typeCount('sim-', key)), sum = total(n);
      return sum > 0 ? t('sim.march.total', 'March total <b>{n}</b> — {mix} as typed.', { n: numFmt(sum), mix: mixHtml(n.map(x => x / sum)) }) : '';
    },

    // ── The rooms (Mystic Trial) ──
    today(key) { return rooms.find(r => r.key === key).days.includes(new Date().getUTCDay()); },
    pressed(key) { return String(this.room === key); },
    toggleRoom(key) { this.room = this.room === key ? null : key; this.save(); },
    get todayLine() {
      const open = todayRooms().map(roomName);
      return open.length ? t('sim.mystic.todayLine', 'Open today: <b>{rooms}</b>.', { rooms: '<span class="room-slot">' + escape(open.join(' · ')) + '</span>' }) : '';
    },
    // The room a sweep compares against: the one tapped, else today's only room (Monday's
    // Coliseum, Sunday's Spire), else none.
    activeRoom() {
      if (this.room) return rooms.find(r => r.key === this.room) || null;
      const today = todayRooms();
      return today.length === 1 ? today[0] : null;
    },

    // ── The fight, as typed ──
    // Fought on every edit: a few hundred battles of a few dozen rounds is a few milliseconds.
    get fight() {
      const you = this.side('sim-'), foe = this.side('sim-foe-');
      if (!(total(you.n) > 0 && total(foe.n) > 0)) return { ready: false, headline: t(...EMPTY_FIGHT), rows: NO_ROWS };
      const key = JSON.stringify([you, foe]);
      if (fightMemo.key !== key) fightMemo = { key, r: E.run(you, foe, FIGHT_BATTLES, E.seedOf([you, foe])) };
      const r = fightMemo.r, vars = { win: pct0(r.win * 100), n: numFmt(r.battles), rounds: numFmt(Math.round(r.rounds)) };
      const headline = !r.random
        ? r.win ? t('sim.fight.sure', 'You <b>win</b> — every time, in <b>{rounds}</b> rounds. Nothing in this fight is chance.', vars)
          : t('sim.fight.never', 'You <b>lose</b> — every time, in <b>{rounds}</b> rounds. Nothing in this fight is chance.', vars)
        : t('sim.fight.odds', 'You win <b>{win}</b> of {n} battles, in about <b>{rounds}</b> rounds.', vars);
      const row = (you, youLeft, them, themLeft) => ({ you: numFmt(you), left: numFmt(Math.round(youLeft)), foe: numFmt(them), foeLeft: numFmt(Math.round(themLeft)) });
      const rows = {};
      TYPES.forEach((ty, i) => { rows[ty.key] = row(r.startA[i], r.a[i], r.startB[i], r.b[i]); });
      rows.sum = row(total(r.startA), total(r.a), total(r.startB), total(r.b));
      return { ready: true, headline, rows };
    },
    // The active fight's headline, copied onto the phone's "see the answer" button.
    get peek() { return this.mode === 'bear-ratio' ? this.ratio.headline : this.mode === 'bear-damage' ? this.march.headline : this.fight.headline; },

    // ── The sweep — every mix of your march ──
    frac(id, fallback) { const v = parseFloat(this.f[id]); return isFinite(v) ? Math.min(1, Math.max(0, v / 100)) : fallback; },
    gridOptions() {
      return {
        step: parseFloat(this.f['sim-sw-step']) || 0.05,
        minInf: this.frac('sim-sw-mininf', 0), maxInf: this.frac('sim-sw-maxinf', 1),
        minCav: this.frac('sim-sw-mincav', 0), maxCav: this.frac('sim-sw-maxcav', 1)
      };
    },
    sweepInput() {
      const you = this.side('sim-'), foe = this.side('sim-foe-');
      return { you, foe, opts: { ...this.gridOptions(), battles: this.sweepBattles, total: total(you.n) } };
    },
    // The mix is what the sweep varies, so only the total enters the key.
    sweepKey({ you, foe, opts }) { return JSON.stringify([{ ...you, n: [opts.total] }, foe, opts]); },
    get cells() { return E.grid(this.gridOptions()).cells.length; },
    get sweepBattles() { return this.pick('sim-sw-battles', 50) || 50; },
    // An option that would push the sweep past the cap is switched off.
    fits(battles) { return fits(this.cells, battles); },
    fitBattles() {
      const cells = this.cells;
      if (fits(cells, parseInt(this.f['sim-sw-battles'], 10))) return;
      for (let i = BATTLE_CHOICES.length - 1; i >= 0; i--) {
        if (!fits(cells, BATTLE_CHOICES[i])) continue;
        this.f['sim-sw-battles'] = BATTLE_CHOICES[i];
        this.save();
        break;
      }
    },
    get sweepSize() {
      const cells = this.cells;
      return cells ? t('sim.sweep.size', '{mixes} mixes × {battles} battles', { mixes: numFmt(cells), battles: numFmt(this.sweepBattles) }) : t('sim.sweep.none', 'no mix fits those limits');
    },
    get noteText() { return this.note ? t(...this.note) : ''; },
    ready({ foe, opts }, cells) { return opts.total > 0 && total(foe.n) > 0 && cells > 0; },
    // `fresh` is a reader's tap: it reports missing troops and brings the answer into view. A
    // re-run after an edit does neither.
    sweep(fresh) {
      if (this.busy) { again = true; return; }
      const input = this.sweepInput(), mixes = this.cells;
      if (!this.ready(input, mixes)) {
        if (fresh) this.note = EMPTY_FIGHT;
        return;
      }
      this.note = null;
      const { you, foe, opts: o } = input, key = this.sweepKey(input);
      o.seed = E.seedOf([you.tier, you.tg, you.mix || null, you.atk, you.let, you.def, you.hea, you.skills, foe, o.total]);
      this.busy = true;
      again = false;
      const started = performance.now(), planned = mixes * o.battles;
      const report = (phase, done, battles) => { this.run = { phase, done, of: mixes, battles, planned, ms: performance.now() - started }; };
      report('start', 0, 0);
      this.runSweep(you, foe, o, (done, of, battles) => report('progress', done, battles)).then(result => {
        lastSweep = { key, result, you, foe, opts: o };
        this.busy = false;
        this.rev++;
        report('done', result.cells.length, result.battles);
        if (fresh) this.reveal++;
      }, err => {
        if (globalThis.console && console.error) console.error('[sim-sweep]', (err && err.message) || err);
        report('fail', 0, 0);
        this.note = ['sim.sweep.fail', 'The sweep stopped before it finished. Try a coarser grid.'];
      }).then(() => {
        this.busy = false;
        if (again) this.queue();
      });
    },
    // The worker keeps a long sweep off the page's thread. If it cannot start (an old browser,
    // a blocked file:// worker), the same engine runs here.
    runSweep(you, foe, o, onProgress) {
      return new Promise((resolve, reject) => {
        const id = ++seq;
        const local = () => {
          try {
            const g = E.grid(o), cells = [];
            let battles = 0, c = 0;
            const batch = () => {
              try {
                const until = performance.now() + 25;
                while (c < g.cells.length && performance.now() < until) {
                  const cell = g.cells[c], f = cell.map(v => v / g.k);
                  const n = splitCounts(o.total, o.total * cell[0] / g.k, o.total * cell[1] / g.k);
                  const r = E.run(Object.assign({}, you, { n }), foe, o.battles, (o.seed || 1) + c * 7919);
                  cells.push({ cell, f, n, win: r.win, left: total(r.a), foe: total(r.b), rounds: r.rounds });
                  battles += r.battles;
                  c++;
                }
                onProgress(c, g.cells.length, battles);
                if (c < g.cells.length) setTimeout(batch, 0);
                else resolve({ k: g.k, total: o.total, cells, battles });
              } catch (err) { reject(err); }
            };
            batch();
          } catch (e) { reject(e); }
        };
        try { if (!worker) worker = new Worker(options.worker); }
        catch (e) { worker = null; setTimeout(local, 30); return; }
        worker.onmessage = e => {
          const m = e.data || {};
          if (m.id !== id) return;
          if (m.type === 'progress') onProgress(m.done, m.of, m.battles);
          else if (m.type === 'done') resolve(m.result);
          else if (m.type === 'error') reject(new Error(m.error));
        };
        worker.onerror = e => {
          if (e && e.preventDefault) e.preventDefault();
          try { worker.terminate(); } catch (err) { /* already gone */ }
          worker = null;
          setTimeout(local, 30);
        };
        worker.postMessage({ id, you, foe, opts: o });
      });
    },
    // Once a sweep has answered, an edit to either army re-runs it: the result follows the
    // sheet instead of going stale. Bear modes never sweep.
    queue() {
      clearTimeout(queueTimer);
      if (!lastSweep || !this.shows('fight')) return;
      const input = this.sweepInput();
      if (!this.ready(input, this.cells) || this.sweepKey(input) === lastSweep.key) return;
      if (this.busy) { again = true; return; }
      queueTimer = setTimeout(() => this.sweep(false), 700);
    },
    // The run meter: the bar's steps and the live line, then the totals.
    get meter() {
      const d = this.run;
      if (!d) return '';
      const seconds = Math.max(0.001, d.ms / 1000), rate = d.battles / seconds;
      if (d.phase === 'done') return t('sim.review.metrics', '{battles} battles · {rate}/s · {seconds}s', { battles: numFmt(d.battles), rate: numFmt(Math.round(rate)), seconds: numFmt(seconds, 1) });
      // Time left from the pace so far; blank until the first mix lands.
      const left = d.done > 0 ? seconds * (d.of - d.done) / d.done : NaN;
      return t('sim.run.live', '{battles} of {planned} battles · {rate}/s · about {left}s left', {
        battles: numFmt(d.battles), planned: numFmt(d.planned), rate: d.battles ? numFmt(Math.round(rate)) : '—', left: isFinite(left) ? numFmt(Math.ceil(left)) : '—'
      });
    },
    get runState() { return !this.run ? null : this.run.phase === 'done' || this.run.phase === 'fail' ? 'done' : 'running'; },
    get barMax() { return Math.max(1, (this.run && this.run.of) || 0); },
    get barValue() { return Math.min(this.barMax, (this.run && this.run.done) || 0); },
    get runHidden() { return !this.run || this.run.phase === 'fail'; },

    // The last sweep, dimmed while a re-run is under way or the sheet has moved on.
    get swept() { this.rev; return !!lastSweep; },
    get stale() { this.rev; return !!lastSweep && (this.busy || this.sweepKey(this.sweepInput()) !== lastSweep.key); },
    get best() { this.rev; return lastSweep ? E.best(lastSweep.result.cells) : null; },
    get bestLine() {
      const top = this.best;
      if (!top) return '';
      const vars = {
        mix: mixHtml(top.f), win: pct0(top.win * 100),
        inf: numFmt(top.n[0]), cav: numFmt(top.n[1]), arc: numFmt(top.n[2]), left: numFmt(Math.round(top.left))
      };
      return top.win > 0
        ? t('sim.sweep.best', 'Best mix <b>{mix}</b> — it wins <b>{win}</b> of the time: <b>{inf}</b> infantry, <b>{cav}</b> cavalry, <b>{arc}</b> archers, about {left} left standing.', vars)
        : t('sim.sweep.noWin', 'No mix wins yet. The closest is <b>{mix}</b> — the system the room checks needs upgrading before the stage falls.', vars);
    },
    // The room picked (or today's only room), fought at its own starting ratio on the same
    // total — the community line, tested.
    get roomFight() {
      this.rev;
      const room = this.activeRoom();
      if (!lastSweep || !room) return null;
      const key = room.key + '|' + lastSweep.key;
      if (roomMemo.key !== key) {
        const f = room.start.map(x => x / 100), { total, battles, seed } = lastSweep.opts;
        const n = splitCounts(total, total * f[0], total * f[1]);
        roomMemo = { key, room: { f, win: E.run({ ...lastSweep.you, n }, lastSweep.foe, battles, seed + 104729).win } };
      }
      return Object.assign({ name: roomName(room) }, roomMemo.room);
    },
    get roomLine() {
      const room = this.roomFight;
      return room ? t('sim.sweep.room', 'The <b>{room}</b> starting ratio, <b>{mix}</b>, wins <b>{win}</b> of the time on this stage.',
        { room: '<span class="room-slot">' + escape(room.name) + '</span>', mix: mixHtml(room.f), win: pct0(room.win * 100) }) : '';
    },
    get ranked() {
      this.rev;
      if (!lastSweep) return [];
      return lastSweep.result.cells.slice().sort((a, b) => b.win - a.win || b.left - a.left || a.foe - b.foe).slice(0, 5)
        .map((c, i) => ({ i, f: c.f, mix: mixText(c.f), win: pct0(c.win * 100), left: numFmt(Math.round(c.left)) }));
    },
    // Every mix on one ruled grid, as the triangle's markup.
    get triangle() {
      this.rev;
      if (!lastSweep) return '';
      const result = lastSweep.result, top = this.best, room = this.roomFight;
      const size = Math.max(3, (TRI.arc[0] - TRI.cav[0]) / result.k * 0.62);
      let out = svg('polygon', { class: 'tri-frame', points: [TRI.inf, TRI.cav, TRI.arc].map(p => p.join(',')).join(' ') });
      result.cells.forEach(c => {
        const p = triPoint(c.f);
        out += '<rect class="tri-cell" x="' + (p[0] - size / 2).toFixed(1) + '" y="' + (p[1] - size / 2).toFixed(1) + '" width="' + size.toFixed(1) + '" height="' + size.toFixed(1) +
          '" fill-opacity="' + (0.08 + 0.92 * c.win).toFixed(3) + '">' + svg('title', {}, mixText(c.f) + ' — ' + pct0(c.win * 100)) + '</rect>';
      });
      if (room) {
        const rp = triPoint(room.f);
        out += svg('circle', { class: 'tri-room', cx: rp[0].toFixed(1), cy: rp[1].toFixed(1), r: (size * 0.9).toFixed(1) });
      }
      if (top) {
        const bp = triPoint(top.f);
        out += svg('rect', { class: 'tri-best', x: (bp[0] - size).toFixed(1), y: (bp[1] - size).toFixed(1), width: (size * 2).toFixed(1), height: (size * 2).toFixed(1) });
        out += svg('text', { class: 'tri-fleuron', 'font-size': 14, x: (bp[0] + size * 1.3).toFixed(1), y: (bp[1] + 4).toFixed(1) }, '❧');
      }
      out += svg('text', { class: 'tri-label', 'font-size': 11, x: TRI.inf[0], y: TRI.inf[1] - 8, 'text-anchor': 'middle' }, t('sim.calc.inf', 'Infantry'));
      out += svg('text', { class: 'tri-label', 'font-size': 11, x: TRI.cav[0], y: TRI.cav[1] + 22, 'text-anchor': 'start' }, t('sim.calc.cav', 'Cavalry'));
      out += svg('text', { class: 'tri-label', 'font-size': 11, x: TRI.arc[0], y: TRI.arc[1] + 22, 'text-anchor': 'end' }, t('sim.calc.arc', 'Archery'));
      return out;
    },

    // ── Saving the sheet ──
    // A lead or skill level picked by hand drops the per-skill levels "Use my heroes" set.
    edited(event) {
      const id = event && event.target && event.target.id;
      if (id && /hero(-lv)?-(inf|cav|arc)$/.test(id)) this.f[id.replace(/hero(-lv)?-/, 'hero-sk-')] = '';
      this.save(); this.queue();
    },
    save() {
      const patch = {};
      for (const [id, value] of Object.entries(Alpine.raw(this.f))) {
        if (value !== baseline[id]) patch[id] = value;
      }
      if ((this.room || '') !== baseline.room) patch.room = this.room || '';
      if (!Object.keys(patch).length) return;
      try {
        writeDraft({ ...readDraft(), ...patch });
        Object.assign(baseline, patch);
        draft = { ...draft, ...patch };
      } catch (cause) { /* storage is unavailable */ }
    },
    put(id, value) { if (value !== undefined && value !== null) this.f[id] = String(value); },

    refreshDraft() {
      let next;
      try { next = readDraft() || {}; } catch (cause) { return; }
      let defaults;
      for (const id of Object.keys(this.f)) {
        if (next[id] === draft[id]) continue;
        const value = next[id];
        this.f[id] = baseline[id] = typeof value === 'string' && allowed(id, value) ? value : (defaults ||= blankSheet())[id];
      }
      if (next.room !== draft.room) {
        baseline.room = typeof next.room === 'string' ? next.room : '';
        this.room = baseline.room || null;
      }
      draft = next;
      this.queue();
    },

    // ── Your player save (PLAYER-LEDGER.md) ──
    // Only the fight modes show it: a bear report's left column is the rally lead's, not yours.
    get combat() { Alpine.store('ledger').v; try { return ledger().combat(); } catch (e) { return null; } },
    get saveStatus() {
      const data = this.combat;
      if (!data) return '';
      const types = Object.keys(data.stats).length, troops = data.troops.reduce((sum, row) => sum + row.amount, 0);
      // Four states, four keys: neither, stats only, troops only, both.
      const key = types && troops ? 'sim.ledger.has' : types ? 'sim.ledger.hasStats' : troops ? 'sim.ledger.hasTroops' : 'sim.ledger.empty';
      let text = t(key, '', { types: words.fmt(types), troops: words.fmt(troops) });
      if (this.ledgerNote) text += ' ' + t('sim.ledger.' + this.ledgerNote, '');
      return text;
    },
    get nothingSaved() { const data = this.combat; return !data || (!Object.keys(data.stats).length && !data.troops.some(row => row.amount)); },
    get sealText() { return this.sealed === null ? '' : this.sealed === 'saved' ? t('sim.ledger.saved', 'Saved') : t('sim.ledger.notSaved', 'Not saved'); },
    // Your stats per type, and your troops per type as tier rows, best tier first (up to three,
    // the march's rows). Returns whether the save had anything.
    load() {
      const data = this.combat;
      if (!data) return false;
      let any = false;
      TYPES.forEach(ty => {
        const row = data.stats[ty.key];
        if (row) { any = true; STATS.forEach(s => this.put('sim-' + s.key + '-' + ty.key, row[s.save])); }
        const own = data.troops.filter(r => r.type === ty.key && r.amount > 0)
          .sort((a, b) => (b.tier - a.tier) || (b.tg - a.tg)).slice(0, SLOTS.length);
        if (!own.length) return;
        any = true;
        own.forEach((r, i) => writeRow(this.f, 'sim-', ty.key, SLOTS[i], r.amount, r.tier, r.tg));
        this.put('sim-rows-' + ty.key, own.length);
      });
      if (any) this.edited();
      return any;
    },
    loadMine() { if (this.load()) this.ledgerNote = 'loaded'; },
    // Your stats (when any are entered), and each march row as the troops you have at that tier.
    store() {
      let bag = {}, entered = false;
      const troops = [];
      TYPES.forEach(ty => STATS.forEach(s => {
        const v = Math.round(this.bonus('sim-' + s.key + '-' + ty.key) * 100) / 100;
        if (v > 0) entered = true;
        (bag[ty.key] = bag[ty.key] || {})[s.save] = v;
      }));
      // Two rows of the same tier and TG are one stock in the save.
      TYPES.forEach(ty => this.rows('sim-', ty.key).forEach(r => {
        if (!(r.n > 0)) return;
        const same = troops.find(x => x.type === ty.key && x.tier === r.tier && x.tg === r.tg);
        if (same) same.amount += r.n; else troops.push({ type: ty.key, tier: r.tier, tg: r.tg, amount: r.n });
      }));
      if (!entered) bag = {};
      if (!troops.length && !entered) return false;
      ledger().setCombat({ stats: bag, troops }, 'manual');
      return true;
    },
    saveMine() {
      let ok = false;
      try { ok = this.store(); } catch (e) { ok = false; }
      this.ledgerNote = ok ? null : 'failed';
      this.sealed = ok ? 'saved' : 'failed';
    },

    // ── Your heroes and stats, worked out from the save (js/sim-account.mjs) ──
    // Which fight the save is read for: any battle, or the two rooms that take your heroes.
    accountKind() {
      if (this.mode === 'battle') return 'battle';
      const room = this.mode === 'mystic' ? this.activeRoom() : null;
      return room && (room.key === 'coliseum' || room.key === 'spire') ? room.key : null;
    },
    get ownsHeroes() {
      Alpine.store('ledger').v;
      try { return Object.keys(ledger().heroes().roster).length > 0; } catch (e) { return false; }
    },
    get accountOn() { return this.ownsHeroes && !!this.accountKind(); },
    get accountLine() {
      if (this.mode === 'mystic' && !this.accountKind()) return t('sim.account.noRoom', 'Pick the <b>Coliseum</b> or the <b>Radiant Spire</b>: only those rooms take your heroes.');
      if (!this.ownsHeroes) return t('sim.account.noHeroes', 'Save your heroes on the Heroes page first.');
      if (!this.accountNote) return '';
      const [key, fallback, vars, missing] = this.accountNote;
      let line = t(key, fallback, vars);
      if (missing && missing.length) {
        const types = missing.map(k => { const ty = TYPES.find(x => x.key === k); return t(ty.nameKey, ty.fallback); }).join(', ');
        line += ' ' + t('sim.account.typical', 'No Bonus Overview is saved for {types}, so a typical one stands in.', { types: escape(types) });
      }
      return line;
    },
    // ── Your Mystic Trial stage (js/mystic-plan.mjs) ──
    get stageRoom() { const k = this.mode === 'mystic' ? this.accountKind() : null; return k === 'coliseum' || k === 'spire' ? k : null; },
    // The stage after your best cleared one, from a capture; the room's first stage without one.
    get nextStage() {
      const room = this.stageRoom;
      if (!room) return '';
      Alpine.store('ledger').v;
      let best = 0;
      try { best = ledger().mystic().stages[room] || 0; } catch (e) { best = 0; }
      return MysticPlan.label((best || (room === 'spire' ? 60000 : 10000)) + 1);
    },
    planStage() {
      const room = this.stageRoom, data = globalThis.LeadData;
      if (!room || !data || this.planning) return;
      const id = MysticPlan.idOf(room, this.f['sim-ms-stage'] || this.nextStage);
      const size = parseInt(this.f['sim-ms-size-' + room], 10) || MysticPlan.BASE_SQUAD;
      if (!id) { this.planNote = ['sim.stage.bad', 'Type the stage as it shows in the game, such as <b>29-5</b>.']; lastPlan = null; this.planRev++; return; }
      this.planning = true;
      this.planNote = null;
      const table = stageTable ? Promise.resolve(stageTable)
        : fetch(options.stages).then(r => { if (!r.ok) throw new Error('stages ' + r.status); return r.json(); }).then(t => (stageTable = t));
      table.then(t => new Promise(resolve => setTimeout(() => {
        const stage = MysticPlan.stageOf(t, id);
        if (!stage) { resolve({ missing: id }); return; }
        resolve({ plan: MysticPlan.plan(ledger(), data, { stage, size }) });
      }, 30))).then(out => {
        lastPlan = out.plan || null;
        if (out.missing) this.planNote = ['sim.stage.none', 'Stage <b>{stage}</b> isn’t in the table.', { stage: escape(MysticPlan.label(out.missing)) }];
        else if (!lastPlan) this.planNote = ['sim.account.noHeroes', 'Save your heroes on the Heroes page first.'];
      }, err => {
        if (globalThis.console && console.error) console.error('[sim-stage]', (err && err.message) || err);
        lastPlan = null;
        this.planNote = ['sim.stage.fail', 'The stage table didn’t load. Try again.'];
      }).then(() => { this.planning = false; this.planRev++; });
    },
    get stageLine() {
      this.planRev;
      if (this.planNote) return t(this.planNote[0], this.planNote[1], this.planNote[2]);
      if (!lastPlan) return '';
      return t('sim.stage.win', 'Stage <b>{stage}</b>: your best three squads clear it <b>{win}</b> of the time.',
        { stage: escape(lastPlan.stage.label), win: pct0(lastPlan.win * 100) });
    },
    get stageRows() {
      this.planRev;
      if (!lastPlan || this.planNote) return [];
      return lastPlan.squads.map((sq, i) => ({ i, heroes: sq.lineup.filter(Boolean).map(c => names[c.key] || c.key).join(' · '), mix: mixText(sq.mix) }));
    },
    useAccount() {
      const data = globalThis.LeadData, kind = this.accountKind();
      if (!data || !kind) return;
      if (kind !== 'battle') this.f['sim-fight-role'] = 'solo';
      const role = this.role('sim-'), job = role === 'rally' ? 'rally' : role === 'defender' ? 'garrison' : null;
      const room = rooms.find(r => r.key === kind);
      const typed = TYPES.map(ty => this.typeCount('sim-', ty.key));
      const shares = room ? room.start : total(typed) > 0 ? typed : [1, 1, 1];
      let r = null;
      try { r = SimAccount.pick(ledger(), data, { kind, role, job, total: total(typed), shares, foe: this.side('sim-foe-'),
        fallback: Object.fromEntries(TYPES.map(ty => [ty.key, this.rows('sim-', ty.key)[0]])) }); }
      catch (e) { if (globalThis.console && console.error) console.error('[sim-account]', (e && e.message) || e); }
      if (!r) { this.accountNote = ['sim.account.noHeroes', 'Save your heroes on the Heroes page first.']; return; }
      TYPES.forEach((ty, i) => {
        const c = r.lineup[i];
        this.f['sim-hero-' + ty.key] = c ? c.key : '';
        this.f['sim-hero-lv-' + ty.key] = String(c ? Math.max(1, ...c.levels) : 5);
        this.f['sim-hero-sk-' + ty.key] = c ? c.levels.join(',') : '';
        this.f['sim-hero-gear-' + ty.key] = String(c ? c.widget : 0);
        STATS.forEach(s => { this.f['sim-' + s.key + '-' + ty.key] = String(r.stats[s.key][i]); });
        const rows = r.rows[ty.key];
        SLOTS.forEach((k, at) => {
          const row = rows[at];
          this.f['sim-n' + k + '-' + ty.key] = row ? String(row.n) : at ? '' : '0';
          this.f['sim-tier' + k + '-' + ty.key] = String(row ? row.tier : 10);
          this.f['sim-tg' + k + '-' + ty.key] = String(row ? row.tg : 0);
        });
        this.f['sim-rows-' + ty.key] = String(rows.length);
      });
      if (role !== 'solo') {
        for (let i = 1; i <= Combat.MAX_JOINERS; i++) {
          const j = r.joiners[i - 1];
          this.f['sim-join-' + i] = j ? j.key : '';
          this.f['sim-join-lv-' + i] = String(j ? j.level : 5);
        }
      }
      const heroes = '<span class="room-slot">' + escape(r.lineup.filter(Boolean).map(c => names[c.key] || c.key).join(' · ')) + '</span>';
      this.accountNote = r.byFight
        ? ['sim.account.best', 'Your best lineup here is <b>{heroes}</b>. It wins <b>{win}</b> of {n} battles at this split.', { heroes, win: pct0(r.win * 100), n: numFmt(r.battles, 0) }]
        : ['sim.account.strongest', 'Your strongest heroes are seated: <b>{heroes}</b>. Give the opponent troops to pick by the fight.', { heroes }];
      // The types with no Bonus Overview saved: a typical one stood in.
      this.accountNote.push(r.missing);
      this.edited();
    }
  };
});
