import { reviewImport } from '../packages/kingshot/ledger.mjs';
import { prepareCapture } from '../packages/kingshot/ledger/imports.mjs';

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

function metadata(row) {
  if (typeof row.label !== 'string' || !row.label.trim() || row.label.length > 160 || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(row.label)) return null;
  const result = { label: row.label };
  if (typeof row.labelKey === 'string' && LABEL_KEY.test(row.labelKey)) result.labelKey = row.labelKey;
  if (typeof row.icon === 'string' && row.icon.length <= 240 && ICON.test(row.icon)) result.icon = row.icon;
  return result;
}

export function reviewCapture(rows, snapshot, hash, legacyHash, destination) {
  if (!Array.isArray(rows)) fail('invalid');
  const observations = [], labels = new Map();
  for (const row of rows) {
    const display = row && metadata(row);
    if (!display) continue;
    const { kind, id, value, at } = row;
    observations.push({ kind, id, value, at });
    if (typeof kind === 'string' && typeof id === 'string') labels.set(`${kind}:${id}`, display);
  }
  const review = reviewImport(snapshot, observations, { hash, legacyHash });
  return { ...review, destination, rows: review.rows.map(row => ({ ...row, ...labels.get(row.key) })) };
}

export function applyCapture(review, selectedKeys, { store, hash, slotId } = {}) {
  if (!Array.isArray(review?.rows) || review.hash !== hash) fail('invalid');
  if (!store || typeof store.snapshot !== 'function' || typeof store.applyImport !== 'function') fail('storage');
  if (review.destination && (review.destination.slotId !== slotId || review.destination.store !== store || review.destination.revision !== review.revision)) fail('changed');
  let snapshot;
  try { snapshot = store.snapshot(); } catch { fail('storage'); }
  const rows = review.rows.map(({ label, labelKey, icon, ...row }) => row);
  const record = prepareCapture(snapshot, { ...review, rows }, { selected: selectedKeys, at: new Date().toISOString() });
  let change;
  try { change = store.applyImport(record, review.revision, true); }
  catch (error) {
    if (['already', 'changed', 'invalid', 'nothing', 'storage'].includes(error?.code)) fail(error.code);
    if (error?.message === 'Player ledger changed in another tool') fail('changed');
    if (error?.message === 'Invalid player ledger') fail('invalid');
    fail('storage');
  }
  return { count: selectedKeys.length, undo: { type: 'ledger', change } };
}
