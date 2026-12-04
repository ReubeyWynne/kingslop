/* report-stats.mjs — the report stats widget: your projected battle report for every troop
   type, the buffs and debuffs around it, and a calculator's plan laid over it.
   js/pages/report-stats-launch.mjs loads this on demand and calls mountReportStats on the
   dock and on any inline mount; both run the same component, reportStats.

   The figures come from js/report-stats-engine.mjs. The choices (role, view, seated heroes,
   buffs, the opponent's debuffs) are the lead finder's shared record (LeadAccount.prefs),
   so every instance and the lead finder move together. */
import { Alpine, words } from '../alpine.mjs';
import E from '../report-stats-engine.mjs';
import A from '../lead-account.mjs';
import L from '../lead-engine.mjs';
import I from '../lead-inputs.mjs';

let DATA = null, registered = false;
const TYPES = ['inf', 'cav', 'arc'], STATS = ['atk', 'let', 'def', 'hea'];
const CITY = ['attack', 'lethality', 'defense', 'health'];
// The inputs a report is worked out from, where they are filled in.
const INPUTS = ['heroes', 'overview', 'gear', 'town', 'pets'];

const normalise = v => A.prefs({ getItem: () => JSON.stringify(v || {}) });
const locale = () => (globalThis.I18N && globalThis.I18N.locale) || 'en-GB';
function pct(v, signed) {
  const n = Math.round(v * 10) / 10;
  const text = new Intl.NumberFormat(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: signed ? 'exceptZero' : 'auto' }).format(n);
  return (n > 0 && !signed ? '+' : '') + text.replace('-', '−') + '%';
}
// A pet ladder as the choices a select offers: one row per ten levels.
const ladder = pet => (pet ? pet.values.map((value, i) => ({ value, level: (i + 1) * 10 })) : []);

function controller(mode) {
  const memo = { key: null, plan: null, value: null };
  return {
    ...words,
    mode,
    prefs: normalise(),

    init() {
      this.prefs = A.prefs();
      globalThis.addEventListener('report-stats:prefs-change', event => {
        if (event.detail !== this.prefs) this.prefs = normalise(event.detail);
      });
    },

    // The figures, worked out again only when an input changes. A getter rather than an
    // effect, so every binding reads the same figures in the same pass.
    get r() {
      const ledger = Alpine.store('ledger'), st = Alpine.store('reportStats');
      const key = JSON.stringify([this.prefs, ledger.v, st.include, st.variant]);
      if (memo.key !== key || memo.plan !== st.plan) {
        memo.key = key; memo.plan = st.plan;
        memo.value = E.project(this.account(), this.prefs, DATA, this.plan());
      }
      return memo.value;
    },

    account() {
      const ledger = Alpine.store('ledger');
      ledger.v;
      return ledger.store ? E.fromStore(ledger.store) : {};
    },
    plan() {
      const st = Alpine.store('reportStats');
      if (!st.plan || !st.include) return null;
      const variant = (st.plan.variants || []).find(v => v.id === st.variant), plan = variant ? { ...st.plan, ...variant } : st.plan;
      // Research publishes its spend guide's gains as the guide words them ('Infantry Lethality').
      if (plan.researchGains) { const add = E.fromResearchGains(plan.researchGains); return { ...plan, additive: add, overviewAdditive: add }; }
      // The Island publishes its draft's buff points and the saved buffs.
      if (plan.island) { const add = E.fromIslandDiff(plan.island.draft, plan.island.saved, plan.island.scale) || {}; return { ...plan, additive: add, overviewAdditive: add }; }
      return plan;
    },
    save() { A.writePrefs(this.prefs); },

    // ── What the header and context strip show ──
    get report() { return this.prefs.view !== 'overview'; },
    get title() { return this.report ? this.t('stats.title', 'Projected report') : this.t('leads.input.overview', 'Bonus Overview'); },
    setView(view) { this.prefs.view = view; this.save(); },
    setRole(role) { this.prefs.role = role; this.save(); },
    get bear() { return this.prefs.role === 'bear'; },

    // The three seats: who sits, and who else of that type you own.
    get seats() {
      const ledger = Alpine.store('ledger');
      ledger.v;
      const roster = ledger.store ? A.roster(ledger.store) : {}, shown = this.r ? this.r.shown.lineup : {};
      return TYPES.map(type => {
        const owned = Object.keys(roster).map(key => L.copyOf(key, roster[key], DATA)).filter(c => c && c.type === type)
          .sort((a, b) => L.statLine(b, DATA) + L.widgetStat(b, DATA) - L.statLine(a, DATA) - L.widgetStat(a, DATA));
        const seat = shown[type] || {};
        return {
          type, key: seat.key || '', auto: seat.auto !== false,
          img: seat.key ? (this.$root.dataset.depth || '') + 'img/heroes/' + seat.key + '.webp' : '',
          options: owned.map(c => ({ key: c.key, name: DATA.heroes[c.key].name }))
        };
      });
    },
    // Picking the strongest hero is the same as picking none: the seat follows the roster.
    setSeat(type, key) {
      const ledger = Alpine.store('ledger'), strongest = E.autoLineup(ledger.store ? A.roster(ledger.store) : {}, DATA)[type];
      this.prefs.lineup[type] = key && key !== strongest ? key : null;
      this.save();
    },

    // ── The plan a calculator published ──
    get planBar() {
      const st = Alpine.store('reportStats');
      return st.plan ? { label: st.plan.label || '', variants: st.plan.variants || [], variant: st.variant, include: st.include } : null;
    },
    pickVariant(id) { Alpine.store('reportStats').variant = id; },

    // ── The Battle Simulator takes the projection as its own side ──
    get applicable() { return Alpine.store('reportStats').applicable; },
    applyToSide() {
      const r = this.r && this.r.shown;
      if (!r) return;
      const round = v => Math.round(v * 10) / 10;
      globalThis.ReportStats.apply({
        role: r.role,
        stats: Object.fromEntries(STATS.map(s => [s, TYPES.map(t => round(r.sheet[t][s]))])),
        lineup: r.copies.map(c => c ? { key: c.key, widget: c.widget, levels: c.levels.slice() } : null)
      });
    },
    togglePlan() { const st = Alpine.store('reportStats'); st.include = !st.include; },

    // ── The grid ──
    get columns() {
      const r = this.r && this.r.shown;
      return STATS.map(stat => {
        const debuffed = this.report && r && r.debuffed[stat];
        const cancelled = debuffed && r.layers.city[stat] >= 0 && r.layers.pet[stat] >= 0;
        return { stat, label: this.t('stats.col.' + stat, stat), debuffed, tag: debuffed ? (cancelled ? this.t('stats.netZero', 'net 0%') : '↓' + pct(r.debuffs[stat], true)) : '', cancelled, dim: this.report && this.bear && (stat === 'def' || stat === 'hea') };
      });
    },
    get rows() {
      if (!this.r) return [];
      const shown = this.r.shown, grid = this.report ? shown.report : shown.overview;
      const delta = this.report ? this.r.delta.report : this.r.delta.overview, planned = Boolean(this.r.after);
      return TYPES.map(type => ({
        type, name: this.t('sim.calc.' + type, type), unknown: shown.missing.includes(type) ? '' : null,
        cells: STATS.map(stat => {
          const d = delta[type][stat], hit = this.report ? this.r.debuffDelta[type][stat] : 0;
          const kind = planned && Math.abs(d) >= 0.05 ? (d > 0 ? 'gain' : 'loss') : Math.abs(hit) >= 0.05 ? 'debuff' : '';
          return {
            stat, value: pct(grid[type][stat]), kind, raised: kind === 'gain',
            sub: kind === 'debuff' ? pct(hit, true) : kind ? pct(d, true) : '',
            debuffed: this.report && shown.debuffed[stat] ? 'true' : null,
            dim: this.report && this.bear && (stat === 'def' || stat === 'hea') ? '' : null
          };
        })
      }));
    },
    get estimated() { return this.r ? this.r.shown.unknown.length > 0 : false; },

    // ── The opponent's debuffs on you ──
    get incoming() {
      const r = this.r && this.r.shown;
      if (!this.report || !r || !r.incoming) return '';
      return STATS.filter(s => r.debuffed[s]).map(s => this.t('stats.col.' + s, s) + ' ' + pct(r.debuffs[s], true)).join(' · ');
    },
    clearIncoming() { this.prefs.incoming = { city: { attack: 0, defense: 0 }, pets: { lethality: 0, health: 0 } }; this.save(); },
    setIncoming(group, stat, value) { this.prefs.incoming[group][stat] = Number(value) || 0; this.save(); },
    get grizzly() { return ladder(DATA.pets.find(p => p.id === 'grizzly-bear')); },
    get moose() { return ladder(DATA.pets.find(p => p.id === 'moose')); },
    net(layer, stat) { return this.r ? this.t('stats.net', 'Net {pct}', { pct: pct(this.r.shown.layers[layer][stat], true) || '0%' }) : ''; },

    // ── Your buffs ──
    cityLevel(stat) { return Number(this.prefs.city && this.prefs.city[stat]) || 0; },
    setCity(stat, level) { this.prefs.city = { ...this.prefs.city, [stat]: level }; if (!level) delete this.prefs.city[stat]; this.save(); },
    cityAll(level) { const city = { ...this.prefs.city }; CITY.forEach(s => { if (level) city[s] = level; else delete city[s]; }); this.prefs.city = city; this.save(); },
    get petsOn() { return this.prefs.usePets !== false; },
    togglePets() { this.prefs.usePets = !this.petsOn; this.save(); },
    toggleOffice(office) { this.prefs.appointments[office] = !this.prefs.appointments[office]; this.save(); },
    setFieldCommander(pctValue) { this.prefs.appointments.fieldCommander = pctValue; this.save(); },
    toggleStrip() { this.prefs.appointmentsMode = this.prefs.appointmentsMode === 'strip' ? 'add' : 'strip'; this.save(); },
    setTurrets(n) { this.prefs.turrets = Number(n) || 0; this.save(); },
    get buffSummary() {
      const p = this.prefs, out = [];
      const levels = CITY.map(s => this.cityLevel(s)).filter(Boolean);
      if (levels.length) out.push(this.t('leads.city', 'City buffs') + ' +' + Math.max(...levels) + '%');
      if (this.petsOn) out.push(this.t('leads.pets', 'Pets'));
      if (p.turrets) out.push(this.t('stats.turrets', 'Turrets') + ' ' + p.turrets);
      if (p.appointments.king || p.appointments.marshal || p.appointments.fieldCommander) out.push(this.t('stats.appointments', 'Appointments'));
      return out.join(' · ');
    },

    // ── What the figures are worked out from ──
    get inputs() {
      const ledger = Alpine.store('ledger');
      ledger.v;
      if (!ledger.store) return [];
      const facts = I.gather(ledger.store, { usePets: this.petsOn });
      const result = I.assess(this.bear ? 'bear' : 'rally', facts, { townKnown: L.TOWN_TG });
      const depth = this.$root.dataset.depth || '', self = this.$root.dataset.self || '';
      // An input filled in on this page links in place; any other, to its page.
      return result.items.filter(item => INPUTS.includes(item.id)).map(item => {
        const at = I.WHERE[item.id];
        return { id: item.id, have: item.have, label: this.t('leads.input.' + item.id, item.id), href: at.page === self ? '#' + at.hash : depth + at.page + '/' + (at.hash ? '#' + at.hash : '') };
      });
    }
  };
}

export function mountReportStats(root, data) {
  DATA = DATA || data;
  if (!registered) { Alpine.data('reportStats', controller); registered = true; }
  Alpine.mutateDom(() => {
    Alpine.destroyTree(root);
    root.removeAttribute('x-ignore');
    Alpine.initTree(root);
  });
  // A mount the page rendered late (inside an x-if) missed the dictionary's first pass.
  globalThis.I18N?.onReady(() => globalThis.I18N.refresh(root));
}
