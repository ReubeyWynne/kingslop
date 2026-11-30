import { COMBAT_STATS, GOVERNOR, PET, TROOP_TYPES, confirmed } from '../packages/kingshot/ledger.mjs';
import { STARTER_COUNT, readDraft, writeDraft, notifyDraft } from './simulator-draft.mjs';

const ADAPTERS = {
  'overview-resources': ['inventory', 'backpack'],
  'overview-speedups': ['inventory', 'backpack'],
  'backpack-items': ['inventory', 'backpack'],
  'hero-gear': ['hero-gear', 'hero-gear'],
  'pet-list': ['pets', 'pets'],
  'governor-profile': ['governor', 'governor'],
  'bonus-overview': ['bonus-overview', 'bonus-overview'],
  'battle-report': ['battle-report', 'battle-report']
};
// The Overview's resources: each In Stock, the packs' part of the four (Items), and gold.
const RESOURCES = new Set(['bread', 'wood', 'stone', 'iron', 'gold', 'pack-bread', 'pack-wood', 'pack-stone', 'pack-iron']);
const SPEEDUP = /^speedup-(training|healing|construction|research|learning|general)$/;
const ID = /^[a-z][a-z0-9-]{0,79}$/;
const HASH = /^[a-f0-9]{64}$/;
const GEAR = /^(inf|cav|arc)-(helm|gloves|chest|boots)$/;
const OVERVIEW = /^ov-(squads|inf|cav|arc)-(attack|lethality|defense|health)$/;
const REPORT = /^sim-(?:foe-)?(?:(?:n|atk|let|def|hea)-(?:inf|cav|arc)|n-total)$/;
const REPORT_DRAFT = /^sim-(?:foe-)?(?:n[23]?|atk|let|def|hea)-(?:inf|cav|arc)$/;
const MAX_COUNT = 1e15;

function fail(code, message) { throw Object.assign(new Error(message), { code }); }
function check(ok) { if (!ok) fail('invalid', 'One reviewed value cannot be saved'); }
function bounded(n, min, max, digits = 0) {
  return Number.isFinite(n) && n >= min && n <= max && (digits ? Math.abs(n * 10 - Math.round(n * 10)) < 1e-8 : Number.isSafeInteger(n));
}
function ledgerWrite(fn) {
  try { return fn(); }
  catch (error) {
    if (['already', 'changed', 'invalid', 'storage'].includes(error.code)) throw error;
    if (error.message === 'Player ledger changed in another tool') fail('changed', error.message);
    if (error.message === 'Invalid player ledger') fail('invalid', error.message);
    fail('storage', 'Could not write the player ledger');
  }
}
function storage(fn) {
  try { return fn(); }
  catch (error) { fail('storage', 'Could not access the simulator draft'); }
}

export function destinationOf(entry) {
  const route = entry && Object.hasOwn(ADAPTERS, entry.adapter) && ADAPTERS[entry.adapter];
  return route && entry.sourceType === route[1] ? route[0] : null;
}

// Use the original proposal's target and bounds. Confirmation may change only its value.
function reviewed(entry, selected) {
  const original = new Map();
  for (const p of entry.proposals) if (p) original.set(p.id, original.has(p.id) ? null : p);
  const ids = new Set();
  return selected.map(p => {
    const base = p && original.get(p.id), n = p && p.value;
    check(base && !ids.has(p.id) && Number.isFinite(n));
    check((base.min === undefined || n >= base.min) && (base.max === undefined || n <= base.max));
    ids.add(p.id);
    return { ...base, value: n };
  });
}

function inventory(entry, selected, before) {
  const inventoryDelta = {};
  for (const { id, target, value } of selected) {
    check(target === 'inventory' && typeof id === 'string' && ID.test(id) && bounded(value, 0, MAX_COUNT));
    if (entry.adapter === 'overview-resources') check(RESOURCES.has(id));
    if (entry.adapter === 'overview-speedups') check(SPEEDUP.test(id));
    inventoryDelta[id] = { before: confirmed(before, id), after: value };
  }
  return { inventoryDelta };
}

function pets(selected, before) {
  const petDelta = {}, roster = before.pets?.roster || {};
  for (const { id, target, value } of selected) {
    check(target === 'pet' && typeof id === 'string' && ID.test(id) && bounded(value, 1, PET.level));
    petDelta[id] = { before: Object.hasOwn(roster, id) ? roster[id].level : null, after: value };
  }
  return { petDelta };
}

function gear(selected, before) {
  const pieces = new Map(), itemDelta = {};
  for (const { id, target, piece, field, quality, value } of selected) {
    check(target === 'gear' && typeof piece === 'string' && GEAR.test(piece) && (field === 'level' || field === 'mastery') && id === `gear-${piece}-${field}`);
    check(quality == null || ['epic', 'mythic', 'red'].includes(quality));
    check(bounded(value, 0, field === 'mastery' ? 20 : quality === 'epic' ? 80 : 100));
    const prior = pieces.get(piece) || { quality: null };
    check(!prior.quality || !quality || prior.quality === quality);
    if (quality) prior.quality = quality;
    prior[field] = value;
    pieces.set(piece, prior);
  }
  for (const [id, fields] of pieces) {
    const old = before.heroGear.pieces[id] || null;
    const quality = fields.quality || old?.quality || null;
    // An explicit red reading is reviewed as +N. A reading with unknown quality has
    // no + notation and must not inherit red's offset from the account.
    const level = fields.level === undefined ? old?.level ?? null : fields.level + (fields.quality === 'red' ? 100 : 0);
    const mastery = fields.mastery ?? old?.mastery ?? null;
    itemDelta[id] = { before: old, after: { quality, level, mastery } };
  }
  return { itemDelta };
}

function governor(selected, before) {
  const deltas = {};
  for (const { id, target, sheet, value } of selected) {
    const key = typeof id === 'string' && id.startsWith('gov-') ? id.slice(4) : '';
    const kind = GOVERNOR.gear.ids.includes(key) ? 'gear' : 'charms';
    const spec = GOVERNOR[kind];
    check(target === 'sheet' && sheet === 'governor' && spec.ids.includes(key) && bounded(value, 0, spec.max));
    const delta = kind === 'gear' ? 'governorGearDelta' : 'governorCharmsDelta';
    (deltas[delta] ||= {})[key] = { before: before[spec.section][spec.field][key]?.level ?? null, after: value };
  }
  return deltas;
}

function overview(entry, selected, before, previous) {
  const rows = new Map(), overviewDelta = {};
  for (const { id, target, sheet, value } of selected) {
    const match = OVERVIEW.exec(id);
    check(target === 'sheet' && sheet === 'bonus-overview' && match && bounded(value, 0, 100000, 1));
    const [, row, stat] = match;
    if (Object.hasOwn(previous?.overviewDelta || {}, row)) continue;
    if (!rows.has(row)) rows.set(row, {});
    rows.get(row)[stat] = value;
  }
  if (!rows.size) fail('already', 'These rows were already confirmed from this screenshot');
  for (const [row, values] of rows) {
    if (!COMBAT_STATS.every(stat => Object.hasOwn(values, stat))) continue;
    overviewDelta[row] = { before: before.combat?.overview?.[row] || null, after: values };
  }
  if (!Object.keys(overviewDelta).length) fail('incomplete', 'Confirm all four values in at least one row');
  const savedIds = [], pendingIds = [];
  for (const p of entry.proposals) {
    const match = p && OVERVIEW.exec(p.id);
    if (!match) continue;
    const row = match[1];
    if (Object.hasOwn(overviewDelta, row)) savedIds.push(p.id);
    else if (!Object.hasOwn(previous?.overviewDelta || {}, row)) pendingIds.push(p.id);
  }
  return { deltas: { overviewDelta }, savedIds, pendingIds };
}

function draftSplit(before, ids) {
  const values = ids.map(id => before[id]);
  // The full draft used to include the example counts even if no one had typed a split.
  if (!values.every(v => typeof v === 'string' && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(v)) || values.every(v => v === STARTER_COUNT)) return null;
  const split = values.map(Number);
  return split.every(n => bounded(n, 0, MAX_COUNT)) && split.some(n => n > 0) ? split : null;
}

function applyReport(entry, selected, replace) {
  const values = new Map(), changes = {};
  for (const { id, target, sheet, value } of selected) {
    const count = /-n-/.test(id);
    check(target === 'sheet' && sheet === 'battle-report' && REPORT.test(id) && (count ? bounded(value, 0, MAX_COUNT) : bounded(value, -100, 100000, 1)));
    values.set(id, value);
  }
  const previous = storage(readDraft), before = previous || {};
  if (before._report?.hash === entry.hash) fail('already', 'Screenshot already confirmed');
  const savedIds = [];
  for (const [id, value] of values) {
    if (!id.endsWith('-total')) {
      changes[id] = String(value);
      savedIds.push(id);
      continue;
    }
    const prefix = id.slice(0, -5), ids = TROOP_TYPES.map(type => prefix + type);
    if (ids.some(key => values.has(key))) fail('invalid', 'A side cannot have both a total and separate counts');
    const split = draftSplit(before, ids);
    if (!value || !split) continue;
    const sum = split.reduce((a, b) => a + b, 0);
    let left = value;
    ids.forEach((key, i) => {
      const count = i === ids.length - 1 ? left : Math.min(left, Math.round(value * (split[i] / sum)));
      changes[key] = String(count);
      left -= count;
    });
    savedIds.push(id);
  }
  if (!savedIds.length) fail('incomplete', 'A troop total needs a split in the simulator');
  const nonEmpty = before._report || Object.keys(before).some(id => REPORT_DRAFT.test(id) && before[id] !== '');
  if (!replace && nonEmpty) fail('replace', 'Confirm replacement of the simulator draft');
  const marker = { hash: entry.hash, at: new Date().toISOString() };
  const after = { ...before, ...changes, _report: marker };
  const fields = Object.keys(changes).map(id => [id, before[id] ?? null, changes[id]]);
  storage(() => writeDraft(after));
  notifyDraft();
  return { count: savedIds.length, savedIds, pendingIds: [], undo: { type: 'report', marker, prior: before._report ?? null, empty: previous === null, fields } };
}

function undoReport(undo) {
  check(undo.marker && HASH.test(undo.marker.hash) && Array.isArray(undo.fields));
  const draft = storage(readDraft);
  if (!draft || draft._report?.hash !== undo.marker.hash || draft._report.at !== undo.marker.at) fail('changed', 'The imported report has changed');
  let count = 0;
  for (const [id, before, after] of undo.fields) {
    check(REPORT.test(id) && !id.endsWith('-total') && typeof after === 'string' && (before === null || typeof before === 'string'));
    if (draft[id] !== after) continue;
    if (before === null) delete draft[id]; else draft[id] = before;
    count++;
  }
  if (!count) fail('changed', 'The imported report values have changed');
  if (undo.prior === null) delete draft._report; else draft._report = undo.prior;
  storage(() => writeDraft(undo.empty && !Object.keys(draft).length ? null : draft));
  notifyDraft();
  return { count, skipped: undo.fields.length - count };
}

export function applyDestination(entry, selected, { store, replace = false } = {}) {
  const destination = destinationOf(entry);
  check(destination && typeof entry.hash === 'string' && HASH.test(entry.hash) && Array.isArray(entry.proposals) && Array.isArray(selected));
  if (!selected.length) fail('nothing', 'Nothing is selected');
  selected = reviewed(entry, selected);
  if (destination === 'battle-report') return applyReport(entry, selected, replace === true);
  if (!store) fail('storage', 'Could not access the player ledger');
  let before;
  try { before = store.snapshot(); }
  catch (error) { fail('storage', 'Could not read the player ledger'); }
  const previous = before.imports.find(record => record.contentHash === entry.hash);
  if (previous && (destination !== 'bonus-overview' || previous.sourceType !== 'bonus-overview')) fail('already', 'Screenshot already confirmed');
  const record = {
    id: previous ? previous.id : `shot-${entry.hash.slice(0, 40)}-${(before.revision + 1).toString(36)}`,
    sourceType: entry.sourceType, at: new Date().toISOString(), contentHash: entry.hash, confirmation: 'confirmed'
  };
  let savedIds = selected.map(p => p.id), pendingIds = [], deltas;
  switch (destination) {
    case 'inventory': deltas = inventory(entry, selected, before); break;
    case 'pets': deltas = pets(selected, before); break;
    case 'hero-gear': deltas = gear(selected, before); break;
    case 'governor': deltas = governor(selected, before); break;
    case 'bonus-overview': ({ deltas, savedIds, pendingIds } = overview(entry, selected, before, previous)); break;
  }
  const change = ledgerWrite(() => store.applyImport(Object.assign(record, deltas), before.revision, true));
  return { count: savedIds.length, savedIds, pendingIds, undo: { type: 'ledger', change } };
}

export function undoDestination(undo, { store } = {}) {
  check(undo && (undo.type === 'report' || undo.type === 'ledger'));
  if (undo.type === 'report') return undoReport(undo);
  if (!store) fail('storage', 'Could not access the player ledger');
  return ledgerWrite(() => store.undoImport(undo.change));
}
