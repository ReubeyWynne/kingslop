/* report-stats-launch.mjs — the report stats dock's trigger, and the bus a calculator
   publishes its plan on. It runs on every page and carries no combat data: the widget's
   controller, engine and data load (js/report-stats.bundle.js) the first time the dock
   opens or a page holds an inline mount ([data-report-stats-inline]).

   A calculator page calls window.ReportStats.publish(plan) with its active plan (see
   js/report-stats-engine.mjs for the shape) and window.ReportStats.clear(source) when the
   plan goes. Nothing here imports the widget, so publishing costs a page nothing. */
import { Alpine } from '../alpine.mjs';
import { slotStorage } from '../save-slots.mjs';

const PREFS = 'ks.lead-finder.v1';
// The screen import dock and this one share the corner of a phone's screen.
const NARROW = '(max-width: 720px)';

// Whether the opponent's debuffs are set: the trigger carries a mark for them while the
// dock is shut. Read straight from storage, so the mark costs no engine.
function debuffed() {
  try {
    const p = JSON.parse(slotStorage().getItem(PREFS) || '{}') || {};
    const inc = p.incoming || {}, city = inc.city || {}, pets = inc.pets || {};
    return p.role !== 'bear' && p.role !== undefined && [city.attack, city.defense, pets.lethality, pets.health].some(v => Number(v) > 0);
  } catch { return false; }
}

Alpine.store('reportStats', {
  v: 0, expanded: false, plan: null, variant: null, include: true, debuffed: debuffed(), applicable: false,
  // A plan is on show: the trigger wears a mark.
  get planned() { return Boolean(this.plan) && this.include; }
});
const state = Alpine.store('reportStats');
let applyTo = null;

globalThis.ReportStats = {
  publish(plan) {
    if (!plan || typeof plan !== 'object') return;
    const same = state.plan && state.plan.source === plan.source;
    state.plan = plan;
    const ids = (plan.variants || []).map(v => v.id);
    if (!same || !ids.includes(state.variant)) state.variant = ids[0] || null;
  },
  clear(source) {
    if (!state.plan || (source && state.plan.source !== source)) return;
    state.plan = null; state.variant = null;
  },
  // An inline mount that a page renders later (inside an x-if) asks for the widget here.
  mount(el) { mountInline(el); },
  // A page that can take the projected stats (the Battle Simulator's own side) offers them a
  // home: the widget then shows "Apply to your side" and hands them over here.
  onApply(fn) { applyTo = typeof fn === 'function' ? fn : null; state.applicable = Boolean(applyTo); },
  apply(payload) { if (applyTo) applyTo(payload); }
};
globalThis.addEventListener('report-stats:prefs-change', () => { state.debuffed = debuffed(); });

const dock = document.getElementById('report-stats-dock');
let loading = null;
const mountedInline = new WeakSet();
// The widget's module, loaded once for the dock and every inline mount.
function load(el) {
  loading ||= import(new URL(el.dataset.reportStatsModule, document.baseURI).href).then(async mod => {
    if (!window.Alpine) await new Promise(resolve => document.addEventListener('alpine:initialized', resolve, { once: true }));
    return mod;
  }).catch(error => {
    loading = null;
    console.warn('[report-stats]', error?.message || error);
  });
  return loading;
}

if (dock) {
  const heading = dock.querySelector('#report-stats-title');
  const launch = document.getElementById('stats-launch');
  let mounted = false, opener = null;

  function show(trigger) {
    if (state.expanded) return;
    opener = trigger || launch;
    if (globalThis.matchMedia?.(NARROW).matches && Alpine.store('importInbox')?.expanded) document.querySelector('[data-screen-import="close"]')?.click();
    state.expanded = true;
    dock.dataset.open = 'true';
    dock.hidden = false;
    heading?.focus({ preventScroll: true });
    if (!mounted) void load(dock).then(mod => {
      if (!mod || mounted) return;
      mounted = true;
      mod.mountReportStats(dock, mod.DATA);
    });
  }
  function close() {
    if (!state.expanded) return;
    state.expanded = false;
    dock.dataset.open = 'false';
    dock.hidden = true;
    opener?.focus({ preventScroll: true });
  }

  // Captured, so a link in the contents page or sheet opens the dock instead of navigating.
  document.addEventListener('click', event => {
    const trigger = event.target.closest?.('[data-report-stats]');
    if (!trigger) return;
    event.preventDefault();
    const action = trigger.dataset.reportStats, menu = trigger.closest('#ledger, #page-contents');
    if (menu?.id === 'ledger') document.getElementById('ledger-btn')?.click();
    if (menu?.id === 'page-contents') menu.querySelector('.contents-close')?.click();
    if (action === 'close' || (action === 'toggle' && state.expanded)) close();
    else show(menu ? launch : trigger);
  }, true);
  dock.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    close();
  });
  // The masthead keeps its whole width: where the trigger would cut it short (a long brand
  // on a narrow phone), the trigger steps aside and the contents sheet's link opens the dock.
  const brand = document.querySelector('.topbar .brand');
  function fit() {
    if (!launch || !brand) return;
    launch.hidden = false;
    if (brand.scrollWidth > brand.clientWidth + 1) launch.hidden = true;
  }
  fit();
  globalThis.addEventListener('resize', fit);
  document.addEventListener('i18n:change', () => requestAnimationFrame(fit));
  document.fonts?.ready.then(fit);

  // Opening the import dock on a phone closes this one.
  Alpine.effect(() => {
    const inbox = Alpine.store('importInbox');
    if (inbox?.expanded && state.expanded && globalThis.matchMedia?.(NARROW).matches) close();
  });
}

// Inline mounts: the same widget in the page's own flow.
function mountInline(el) {
  if (!el || !el.hasAttribute('data-report-stats-inline') || mountedInline.has(el)) return;
  mountedInline.add(el);
  void load(el).then(mod => { if (mod && el.isConnected) mod.mountReportStats(el, mod.DATA); });
}
for (const el of document.querySelectorAll('[data-report-stats-inline]')) mountInline(el);
