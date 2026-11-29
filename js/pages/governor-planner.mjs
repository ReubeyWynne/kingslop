/* The governor page's controllers. Arithmetic lives in governor-engine.mjs; levels, choices
   and materials live in the page's own sheet (js/governor-sheet.js says what a sheet holds),
   and the profile beside the answer (js/pages/governor-profile.mjs) edits them.

   govSheet, on the page's section: a guest sheet looks like a loose leaf, each material says
   whether it is counted, and a screenshot read by the import dock lands on the sheet.

   govPlanner, the answer: where each piece ends up and one bill, never a queue of single
   steps. "With what I have" spends the bag by the chosen troop profile; "cost to reach" prices
   up to twice the bag by the same troop profile, with each piece or charm the player has set
   a goal for held to it. */
import { Alpine, words } from '../alpine.mjs';
import Governor from '../governor-engine.mjs';
import { levels, viewer } from './governor-profile.mjs';

const EN = {
  'slot.hat': 'Hat', 'slot.amulet': 'Amulet', 'slot.armour': 'Armour', 'slot.trousers': 'Trousers', 'slot.ring': 'Ring', 'slot.staff': 'Staff',
  'profileNote.bear': 'Archers first: Bear Hunt runs every two days and pays back in hammers. Infantry keeps level with cavalry for Vikings, Alliance Championship and the rest.',
  'profileNote.custom': 'Your own weights: each troop\'s gains count that many times. A troop at 0 stays where it is.',
  'profileNote.score': 'The most governor score for the materials, for an event day.',
  billSpend: 'Spends', billReach: 'Needs', spendLeft: '{n} left', needShort: '{n} short', needEnough: 'enough', needSpare: '{n} spare',
  lookAhead: 'Look ahead', budget1: 'your bag', budget: '{n}× your bag', lasts: 'lasts {paid} of {of} upgrades',
  stays: 'stays', notSet: 'not set', scoreGain: '+{n} governor score', scoreNone: 'No published score for one of these levels.',
  kindGear: 'Gear', kindCharms: 'Charms',
  nothing: 'Nothing the materials can pay for yet. Count them, or set the level of each piece.',
  bagUnknown: 'Materials not counted count as none.',
  reached: 'Everything set is already there.', unverified: 'Includes a step only one table lists (◇).',
  pieceTroop: '{slot} · {troop}',
  gain: '+{n}%', gainLine: '{troop}: attack and defence +{gear}%, lethality and health +{charms}%',
  gainGear: '{troop}: attack and defence +{gear}%', gainCharms: '{troop}: lethality and health +{charms}%',
  chestKept: 'kept',
  applyGear: 'Mark gear applied', applyCharms: 'Mark charms applied', undoGear: 'Gear applied. Undo', undoCharms: 'Charms applied. Undo'
};
const TROOPS = { inf: 'Infantry', cav: 'Cavalry', arc: 'Archer' };
const CHEST_ID = Governor.data.chest.id;
const ORDER = ['cav-1', 'cav-2', 'inf-1', 'inf-2', 'arc-1', 'arc-2'];
function t(key, values) { return words.t((/^slot\./.test(key) ? 'gov.' : 'gov.answer.') + key, EN[key], values); }
const store = () => Alpine.store('ledger').store;
const snapshot = () => Alpine.store('ledger').snapshot;
const confirmed = (id, known) => globalThis.PlayerLedger.confirmed(known || snapshot(), id);

Alpine.data('govSheet', () => ({
  // Each material shows whether it's counted: an empty dotted slot, a solid 0, or the number.
  inkBag(form) {
    const known = snapshot();
    if (!known) return;
    form.querySelectorAll('input[data-bind^="inventory."]').forEach(input => {
      const amount = confirmed(input.dataset.bind.slice(10), known);
      if (amount === null) input.dataset.tally = 'blank'; else if (amount === 0) input.dataset.tally = 'zero'; else delete input.dataset.tally;
    });
  },
  /* The bag's status is a seal: solid once saved, hollow on a sheet that only "Save as mine"
     writes back, struck when saving fails. ledger-form writes its words; the seal follows them. */
  sealBag(seal, form) {
    const mark = () => { seal.dataset.state = seal.textContent && seal.textContent === globalThis.BH.tr(form.dataset.saveFailedKey, '') ? 'failed' : Alpine.store('ledger').guest ? 'unsaved' : 'saved'; };
    new MutationObserver(mark).observe(seal, { childList: true, characterData: true, subtree: true });
    mark();
  },
  /* A Governor Profile read by the import dock (js/import-adapters/governor.js) lands on the
     sheet: values keyed 'gov-cav-1' (gear) and 'gov-cav-1-2' (a charm). `before` gets what
     each held, so the dock can undo. */
  importSheet(detail) {
    const values = detail.values, before = detail.before, now = { gear: levels('gear'), charms: levels('charms') }, change = { gear: {}, charms: {} };
    Object.keys(values).forEach(key => {
      const m = /^gov-([a-z]+-\d)(?:-(\d))?$/.exec(key), value = values[key];
      if (!m) return;
      const kind = m[2] ? 'charms' : 'gear', id = m[2] ? m[1] + '-' + m[2] : m[1];
      before[key] = now[kind][id];
      change[kind][id] = value === null || value === '' ? null : Number(value);
    });
    ['gear', 'charms'].forEach(kind => { if (Object.keys(change[kind]).length) store().setGovernor(kind, change[kind]); });
  }
}));

Alpine.data('govPlanner', () => {
 // The answer worked out once per change of the save, the question or the language, kept out
 // of Alpine's reactivity: a binding that reads `plan` tracks those inputs itself, so it never
 // reads an answer one change behind.
 let memo = { key: null, value: null };
 return {
  ...words,
  mode: 'spend',
  // An apply stays undoable until either side of it changes: { gear: { before, after } }.
  undo: {},
  view: null, art: '',
  init() {
    this.art = this.$el.dataset.art || '../img/governor/';
    this.view = viewer(this.art);
  },
  get plan() {
    const key = [Alpine.store('ledger').v, Alpine.store('i18n').v, this.mode].join('|');
    if (memo.key !== key) memo = { key, value: this.work() };
    return memo.value;
  },
  say: t,
  get prefs() {
    const known = snapshot(), saved = (known && known.preferences.governor) || {};
    const out = Object.assign(Governor.prefDefaults(), saved.goal === 'score' ? { profile: 'score' } : {}, saved);
    const retired = { even: '1:1:1', defence: '1:0.5:0.7' };
    if (Object.hasOwn(retired, out.profile)) { out.weights = out.weights || retired[out.profile]; out.profile = 'custom'; }
    return out;
  },
  get bag() {
    const amounts = {};
    let unknown = false;
    Governor.data.materials.forEach(m => { amounts[m.id] = snapshot() ? confirmed(m.id) : null; if (amounts[m.id] === null) unknown = true; });
    return { amounts, unknown, chests: (snapshot() && confirmed(CHEST_ID)) || 0 };
  },
  // What one kind holds now: its levels and the bag of its own materials.
  held(kind) {
    const bag = {};
    Governor.data[kind].materials.forEach(id => { bag[id] = snapshot() ? confirmed(id) : null; });
    return { levels: levels(kind), bag, chests: snapshot() ? confirmed(CHEST_ID) : null };
  },
  undoable(kind) { return Boolean(this.undo[kind]) && JSON.stringify(this.held(kind)) === JSON.stringify(this.undo[kind].after); },

  // The whole answer: where each piece ends up, the bill, the score and the notes.
  work() {
    const gear = levels('gear'), charms = levels('charms'), options = this.prefs, materials = this.bag, mode = this.mode;
    const result = {}, cost = {};
    let scoreTotal = 0, scoreKnown = true;
    // Harvest Custom Chests: opened as whichever materials buy the most, before the plan spends the bag.
    const chests = mode === 'spend' && materials.chests ? Governor.chestSplit({ gear, charms }, materials.amounts, materials.chests, { profile: options.profile, weights: options.weights }) : null;
    const amounts = chests ? Object.fromEntries(Object.keys(materials.amounts).map(id => [id, materials.amounts[id] === null && !chests.rewards[id] ? null : chests.bag[id]])) : materials.amounts;
    ['gear', 'charms'].forEach(kind => {
      const state = kind === 'gear' ? gear : charms;
      if (mode === 'spend') {
        const plan = Governor.plan(kind, state, amounts, { profile: options.profile, weights: options.weights, limit: 1000 });
        result[kind] = { from: state, to: plan.levels, cost: plan.spent, score: plan.score, steps: plan.steps.length, unverified: plan.steps.some(s => !s.verified) };
      } else {
        const goals = Governor.readGoals(options.goals)[kind];
        const reach = Governor.reach(kind, state, materials.amounts, goals, { profile: options.profile, weights: options.weights, scale: Number(options.budget) || 2 });
        result[kind] = { from: state, to: reach.levels, cost: reach.cost, score: reach.score, steps: reach.steps, unverified: reach.unverified, spikes: reach.spikes, goals, route: reach.route };
      }
      Object.keys(result[kind].cost).forEach(id => { cost[id] = result[kind].cost[id]; });
      if (result[kind].score === null) scoreKnown = false; else scoreTotal += result[kind].score;
    });
    // In Cost to reach, the chests cover as much of the shortfall as they can.
    const cover = mode === 'reach' && materials.chests ? Governor.chestCover(cost, materials.amounts, materials.chests) : null;
    const steps = result.gear.steps + result.charms.steps, notes = [];
    if (!steps) notes.push(t(mode === 'spend' ? 'nothing' : 'reached'));
    if (materials.unknown) notes.push(t('bagUnknown'));
    if (steps && !scoreKnown) notes.push(t('scoreNone'));
    if (result.gear.unverified || result.charms.unverified) notes.push(t('unverified'));
    const troops = this.troops(result.gear, result.charms);
    return {
      result, cost, amounts: cover ? Object.fromEntries(Object.keys(materials.amounts).map(id => [id, materials.amounts[id] === null && !cover.rewards[id] ? null : cover.bag[id]])) : amounts, steps, options,
      chests: chests || cover, chestCount: materials.chests,
      rows: ORDER.map(id => this.row(id, result.gear, result.charms)),
      troops,
      gain: troops.length ? this.pct(Math.max(...troops.map(line => line.top))) : '',
      score: steps && scoreKnown ? t('scoreGain', { n: this.fmt(scoreTotal) }) : '',
      notes: notes.join(' ')
    };
  },
  // One row per piece: the card it ends on, gear from → to, and each charm from → to.
  row(id, gear, charms) {
    const piece = Governor.data.gear.pieces.find(p => p.id === id), from = gear.from[id], to = gear.to[id], view = this.view;
    const gems = [1, 2, 3].map(c => {
      const cid = id + '-' + c, a = charms.from[cid], b = charms.to[cid];
      return { c, cid, spike: (charms.spikes || []).includes(cid), goal: this.goal('charms', cid, a, b, charms.goals), from: a === null ? '' : this.fmt(a), state: view.state(b), src: view.charmArt(piece.troop, b), moved: String(a !== b), text: a === null ? '?' : a === b ? this.fmt(a) : this.fmt(a) + '→' + this.fmt(b) };
    });
    return {
      id, spike: (gear.spikes || []).includes(id), goal: this.goal('gear', id, from, to, gear.goals), from: from === null ? '' : view.level('gear', from), moved: String(from !== to || gems.some(gem => gem.moved === 'true')),
      card: { state: view.state(to), tier: view.tier(to), src: view.gearArt(id, to), stars: view.stars(to) },
      name: t('pieceTroop', { slot: t('slot.' + piece.slot), troop: this.t('gear.' + piece.troop, TROOPS[piece.troop]) }),
      gear: from === null ? t('notSet') : from === to ? view.level('gear', from) + ' · ' + t('stays') : view.level('gear', from) + ' → ' + view.level('gear', to),
      unset: from === null,
      gearPct: from !== null && to !== null && to > from ? this.pct(Governor.stat('gear', to) - Governor.stat('gear', from)) : '',
      gems
    };
  },
  /* A goal control: the level the planner picked shows in ghost ink as the first option,
     every level from the current one up follows, and picking one holds the item there. */
  goal(kind, id, from, to, goals) {
    if (this.mode !== 'reach' || from === null || to === null) return null;
    const held = goals && Object.hasOwn(goals, id) ? goals[id] : null, view = this.view, options = [];
    for (let i = from; i <= Governor.max(kind); i++) options.push({ value: String(i), text: kind === 'gear' ? view.level('gear', i) : this.fmt(i) });
    return { kind, id, value: held === null ? '' : String(Math.max(held, from)), auto: kind === 'gear' ? view.level('gear', to) : this.fmt(to), options };
  },
  setGoal(select) {
    const goals = Governor.readGoals(this.prefs.goals), kind = select.dataset.kind;
    if (select.value === '') delete goals[kind][select.dataset.id]; else goals[kind][select.dataset.id] = Number(select.value);
    store().setGovernorPreference('goals', Governor.writeGoals(goals) || undefined);
  },
  // Percentages gained, per troop: gear gives its troop attack and defence, charms lethality and health.
  troops(gear, charms) {
    const out = {};
    ['inf', 'cav', 'arc'].forEach(troop => { out[troop] = { gear: 0, charms: 0 }; });
    Governor.data.gear.pieces.forEach(p => { const a = gear.from[p.id], b = gear.to[p.id]; if (a !== null && b !== null) out[p.troop].gear += Governor.stat('gear', b) - Governor.stat('gear', a); });
    Governor.data.charms.slots.forEach(c => { const a = charms.from[c.id], b = charms.to[c.id]; if (a !== null && b !== null) out[c.troop].charms += Governor.stat('charms', b) - Governor.stat('charms', a); });
    const n = x => this.fmt(Math.round(x * 10) / 10);
    return ['inf', 'cav', 'arc'].filter(troop => out[troop].gear > 0 || out[troop].charms > 0).map(troop => {
      const g = out[troop].gear, c = out[troop].charms, name = this.t('gear.' + troop, TROOPS[troop]);
      const key = g > 0 && c > 0 ? 'gainLine' : g > 0 ? 'gainGear' : 'gainCharms';
      return { troop, top: Math.max(g, c), text: t(key, { troop: name, gear: n(g), charms: n(c) }) };
    });
  },
  pct(n) { return t('gain', { n: this.fmt(Math.round(n * 10) / 10) }); },
  // The bill: one tile per material, what is left or short beneath it (? until counted).
  /* In Cost to reach, a rule under each tile fills with how far along the route (the goals,
     then the planner's steps in order) the bag of that material pays. The material of gear,
     and of charms, that runs out first is drawn in full signal: it is the one to collect. */
  get bill() {
    const plan = this.plan, need = this.mode === 'reach', api = globalThis.BH, runs = {};
    ['gear', 'charms'].forEach(kind => { const route = need && plan.result[kind].route; if (route && route.length) runs[kind] = Governor.lasts(kind, route, plan.amounts); });
    const share = id => { const kind = Governor.data.gear.materials.includes(id) ? 'gear' : 'charms', run = runs[kind] && runs[kind][id]; return !run || plan.amounts[id] === null || !(plan.cost[id] > 0) ? null : run.paid / run.of; };
    const scarcest = {};
    ['gear', 'charms'].forEach(kind => { const known = Governor.data[kind].materials.map(share).filter(x => x !== null && x < 1); if (known.length) scarcest[kind] = Math.min(...known); });
    return Governor.data.materials.map(m => {
      const have = plan.amounts[m.id], n = plan.cost[m.id] || 0, out = api.tileText(n, true), kind = Governor.data.gear.materials.includes(m.id) ? 'gear' : 'charms';
      const line = (key, value, cls) => { const text = api.tileText(value); return { text: t(key, { n: text.text }), title: text.title ? t(key, { n: text.title }) : null, cls }; };
      let below;
      if (!need) below = line('spendLeft', have === null ? null : Math.max(0, have - n), 'sheet-left');
      else if (have !== null && have > n) below = line('needSpare', have - n, 'sheet-left');
      else { const short = have === null ? null : Math.max(0, n - have); below = short === 0 ? { text: t('needEnough'), title: null, cls: '' } : line('needShort', short, short > 0 ? 'sheet-short' : ''); }
      const part = share(m.id), cover = part === null ? null : { p: Math.round(part * 100), low: part < 1 && part === scarcest[kind] };
      const run = cover && runs[kind][m.id], title = this.t(m.key, m.label) + ': ' + this.fmt(n) + (run ? ' · ' + t('lasts', { paid: this.fmt(run.paid), of: this.fmt(run.of) }) : '');
      return { id: m.id, title, src: this.art + m.id + '.webp', text: out.text, exact: out.title || null, below, cover };
    });
  },
  // How far ahead Cost to reach plans: up to this many times the bag; 2× is the default.
  get budget() {
    const saved = snapshot() && snapshot().preferences.governor, held = saved && saved.budget;
    return { value: this.prefs.budget, held: Boolean(held), options: Governor.BUDGETS.map(b => ({ value: b, text: b === '1' ? t('budget1') : t('budget', { n: new Intl.NumberFormat(document.documentElement.lang || 'en').format(Number(b)) }) })) };
  },
  setBudget(select) { store().setGovernorPreference('budget', select.value === Governor.prefDefaults().budget ? undefined : select.value); },
  /* The chests: a tile per material they open as, with how many and what they give, and a
     tile for the chests that stay closed. With none opened, the closed tile is the answer. */
  get chestTiles() {
    const plan = this.plan, chests = plan.chests, api = globalThis.BH;
    if (!chests || !chests.chests) return [];
    const tiles = Governor.CHEST_OPTIONS.filter(id => chests.split[id]).map(id => {
      const m = Governor.data.materials.find(x => x.id === id), out = api.tileText(chests.rewards[id]);
      return { id, src: this.art + id + '.webp', title: this.t(m.key, m.label), text: '× ' + this.fmt(chests.split[id]), below: '+' + out.text, exact: out.title ? '+' + out.title : null };
    });
    if (chests.kept) tiles.push({ id: 'kept', src: this.art + CHEST_ID + '.webp', title: this.t(Governor.data.chest.key, Governor.data.chest.label), text: '× ' + this.fmt(chests.kept), below: t('chestKept'), exact: null });
    return tiles;
  },
  // Gear and charms score on different days, so each has its own row. The table is
  // event-points.js's, so it is placed rather than bound.
  placeEvents(el) {
    const plan = this.plan;
    el.replaceChildren();
    if (!plan.steps || !globalThis.EventPoints) return;
    const rows = ['gear', 'charms'].map(kind => ({ label: t(kind === 'gear' ? 'kindGear' : 'kindCharms'), cells: globalThis.EventPoints.forGovernor(kind, plan.result[kind].score) }));
    el.appendChild(globalThis.EventPoints.table(globalThis.BH, rows, 'gov-event-points'));
  },
  // Gear and charms are marked applied apart.
  applyState(kind) { const back = this.undoable(kind); return { back, show: back || this.plan.result[kind].steps > 0 }; },
  applyLabel(kind) { return t(this.applyState(kind).back ? (kind === 'gear' ? 'undoGear' : 'undoCharms') : (kind === 'gear' ? 'applyGear' : 'applyCharms')); },
  get anyApply() { return this.applyState('gear').show || this.applyState('charms').show; },
  apply(kind) {
    if (this.undoable(kind)) { const back = this.undo[kind]; this.undo = { ...this.undo, [kind]: null }; store().applyGovernor(kind, back.before.levels, back.before.bag, 'manual'); if (back.before.chests !== back.after.chests) store().setBalance(CHEST_ID, back.before.chests, 'manual'); return; }
    const plan = this.plan, planned = plan.result[kind];
    if (!planned.steps) return;
    const before = this.held(kind), bag = {}, chests = plan.chests, own = Governor.data[kind].materials;
    // The chests this kind opens as its own materials open with it; their rewards join the bag first.
    own.forEach(id => { const have = before.bag[id], given = chests ? chests.rewards[id] || 0 : 0; if (have !== null || given) bag[id] = Math.max(0, (have || 0) + given - (planned.cost[id] || 0)); });
    const opened = chests ? own.reduce((sum, id) => sum + (chests.split[id] || 0), 0) : 0;
    store().applyGovernor(kind, planned.to, bag);
    if (opened) store().setBalance(CHEST_ID, Math.max(0, (before.chests || 0) - opened), 'plan');
    this.undo = { ...this.undo, [kind]: { before, after: this.held(kind) } };
  },

  get profileNote() { const key = 'profileNote.' + this.plan.options.profile; return Object.hasOwn(EN, key) ? t(key) : ''; },
  get weights() { return Governor.weights(this.plan.options); },
  select(event) {
    if (event.detail.binding === 'governor-mode') this.mode = event.detail.value === 'reach' ? 'reach' : 'spend';
  },
  setProfile(select, fold) {
    // Custom starts from the weights on show, so a tweak is one number away.
    const now = this.prefs, seed = select.value === 'custom' && now.profile !== 'custom' && Governor.weights(now);
    if (seed) store().setGovernorPreference('weights', [seed.inf, seed.cav, seed.arc].join(':'));
    store().setGovernorPreference('profile', select.value);
    // As on Hero gear: choosing Custom opens the weights.
    if (select.value === 'custom') { fold.open = true; fold.scrollIntoView({ block: 'nearest' }); const input = fold.querySelector('input'); if (input) input.focus({ preventScroll: true }); }
  },
  setWeight(input) {
    // A change that lands after another profile was picked (the field losing focus) is not an edit.
    const shown = Governor.weights(this.prefs), n = Math.round(Number(input.value) * 10) / 10;
    if (!shown || shown[input.dataset.troop] === n) return;
    const weights = shown;
    if (input.value !== '' && Number.isFinite(n)) weights[input.dataset.troop] = Math.min(10, Math.max(0, n));
    store().setGovernorPreference('weights', [weights.inf, weights.cav, weights.arc].join(':'));
    store().setGovernorPreference('profile', 'custom');
  },
 };
});
