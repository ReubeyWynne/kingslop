import { captureObservation, captureTarget } from './player-ledger.mjs';

const HASH = /^[a-f0-9]{64}$/;
const LABEL_KEY = /^[A-Za-z0-9_.:-]{1,160}$/;
const ICON = /^\/?(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:png|webp|avif|svg|jpe?g|gif)$/;
const MESSAGES = {
  nothing: 'No capture fields are selected',
  invalid: 'Invalid capture selection',
  changed: 'Player ledger changed since the capture was reviewed',
  already: 'Capture fields already confirmed',
  storage: 'Could not access the player ledger'
};

function fail(code) { throw Object.assign(new Error(MESSAGES[code]), { code }); }
const validHash = hash => typeof hash === 'string' && HASH.test(hash);
const validRevision = revision => Number.isSafeInteger(revision) && revision >= 0;
const validTime = at => at === null || Number.isSafeInteger(at) && Math.abs(at) <= 8.64e15;

function metadata(row) {
  if (typeof row.label !== 'string' || !row.label.trim() || row.label.length > 160 || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(row.label)) return null;
  const result = { label: row.label };
  if (typeof row.labelKey === 'string' && LABEL_KEY.test(row.labelKey)) result.labelKey = row.labelKey;
  if (typeof row.icon === 'string' && row.icon.length <= 240 && ICON.test(row.icon)) result.icon = row.icon;
  return result;
}

function previousImport(snapshot, hash) {
  return snapshot.imports.find(record => record.contentHash === hash);
}

function confirmed(record, delta, id) {
  return !!record && (record.sourceType !== 'capture' || Object.hasOwn(record[delta] || {}, id));
}

export function reviewCapture(rows, snapshot, hash, legacyHash) {
  if (!Array.isArray(rows) || !validHash(hash) || !validRevision(snapshot?.revision) || !Array.isArray(snapshot.imports)) fail('invalid');
  const previous = previousImport(snapshot, hash), reviewed = new Map();
  const legacy = validHash(legacyHash) ? previousImport(snapshot, legacyHash) : null;
  for (const row of rows) {
    const delta = row && captureTarget(row.kind, row.id);
    if (!delta || !validTime(row.at) || confirmed(previous, delta, row.id)) continue;
    if (row.kind !== 'islandBuffs' && confirmed(legacy, delta, row.id)) continue;
    const labels = metadata(row);
    if (!labels) continue;
    const observation = captureObservation(snapshot, row.kind, row.id, row.value);
    if (!observation) continue;
    const { before, value, provenance } = observation;
    if (row.kind === 'islandBuffs' && before === null && value === 0) continue;
    const priorTime = Date.parse(provenance?.source === 'capture' ? provenance.observedAt : provenance?.at);
    const conflict = before !== null && (row.at === null || !Number.isFinite(priorTime) || row.at <= priorTime);
    const { kind, id, at } = row, key = `${kind}:${id}`;
    reviewed.set(key, reviewed.has(key) ? null : { key, kind, id, before, value, at, conflict, ...labels });
  }
  return { revision: snapshot.revision, rows: [...reviewed.values()].filter(Boolean) };
}

export function applyCapture(review, selectedKeys, { store, hash } = {}) {
  if (!validHash(hash) || !validRevision(review?.revision) || !Array.isArray(review.rows) || !Array.isArray(selectedKeys)) fail('invalid');
  if (!selectedKeys.length) fail('nothing');
  const selected = new Map();
  for (const key of selectedKeys) {
    if (typeof key !== 'string' || selected.has(key)) fail('invalid');
    const colon = key.indexOf(':'), kind = key.slice(0, colon), id = key.slice(colon + 1);
    const delta = colon > 0 && captureTarget(kind, id);
    if (!delta) fail('invalid');
    selected.set(key, { delta, kind, id });
  }
  if (!store || typeof store.snapshot !== 'function' || typeof store.applyImport !== 'function') fail('storage');
  let snapshot;
  try { snapshot = store.snapshot(); } catch { fail('storage'); }
  if (snapshot.revision !== review.revision) fail('changed');
  const previous = previousImport(snapshot, hash), rows = new Map();
  for (const row of review.rows) {
    if (!selected.has(row?.key)) continue;
    if (rows.has(row.key)) fail('invalid');
    rows.set(row.key, row);
  }
  const record = {
    id: previous?.id ?? `capture-${hash.slice(0, 40)}-${(review.revision + 1).toString(36)}`,
    sourceType: 'capture', at: new Date().toISOString(), contentHash: hash, confirmation: 'confirmed'
  };
  for (const [key, { delta, kind, id }] of selected) {
    if (confirmed(previous, delta, id)) fail('already');
    const row = rows.get(key);
    if (!row || row.kind !== kind || row.id !== id || !validTime(row.at)) fail('invalid');
    const change = { before: row.before, after: row.value };
    if (row.at !== null) change.observedAt = new Date(row.at).toISOString();
    (record[delta] ||= {})[id] = change;
  }
  let change;
  try { change = store.applyImport(record, review.revision, true); }
  catch (error) {
    if (['already', 'changed', 'invalid', 'nothing', 'storage'].includes(error?.code)) fail(error.code);
    if (error?.message === 'Player ledger changed in another tool') fail('changed');
    if (error?.message === 'Invalid player ledger') fail('invalid');
    fail('storage');
  }
  return { count: selected.size, undo: { type: 'ledger', change } };
}
