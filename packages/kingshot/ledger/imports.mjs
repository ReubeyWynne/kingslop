import {
  GOVERNOR, CAPTURE_BY_DELTA, CAPTURE_SPECS, CAPTURE_IMPORT_ID, IMPORT_DELTAS, ITEMS,
  captureTarget, captureValue, captureChanged, captureEqual, copy, count, gateLevel, id,
  importError, importRecord, object, same, timestamp, valid, validateSnapshot
} from './schema.mjs';

function advance(next, at) {
  valid(timestamp(at));
  next.revision += 1;
  next.updatedAt = at;
  return validateSnapshot(next);
}

// Inventory keeps the value and provenance together. Optional sections only materialise on a write.
function importMaps(next, kind, init) {
  if (kind === 'inventoryDelta') return { values: next.inventory };
  if (kind === 'itemDelta') return { values: next.heroGear.pieces, facts: next.heroGear.provenance };
  if (kind === 'islandBuffsDelta') {
    if (!next.island && init) next.island = { buffs: {}, provenance: {} };
    return next.island && { values: next.island.buffs, facts: next.island.provenance };
  }
  let section;
  if (kind === 'petRefineDelta') {
    if (!next.pets && init) next.pets = { roster: {}, provenance: {} };
    if (next.pets && !next.pets.refine && init) { next.pets.refine = {}; next.pets.refineProvenance = {}; }
    return next.pets && next.pets.refine && { values: next.pets.refine, facts: next.pets.refineProvenance };
  }
  if (kind === 'petDelta' || kind === 'heroesDelta' || kind === 'mastersDelta' || kind === 'researchDelta' || kind === 'mysticDelta') {
    const name = kind === 'petDelta' ? 'pets' : kind.slice(0, -5);
    const field = name === 'research' ? 'levels' : name === 'mystic' ? 'stages' : 'roster';
    if (!next[name] && init) next[name] = { [field]: {}, provenance: {} };
    section = next[name];
    return section && { values: section[field], facts: section.provenance };
  }
  if (kind === 'overviewDelta') {
    if (!next.combat && init) next.combat = { stats: {}, provenance: {} };
    if (next.combat && !next.combat.overview && init) { next.combat.overview = {}; next.combat.overviewProvenance = {}; }
    return next.combat && next.combat.overview && { values: next.combat.overview, facts: next.combat.overviewProvenance };
  }
  const spec = GOVERNOR[kind === 'governorGearDelta' ? 'gear' : 'charms'];
  section = next[spec.section];
  if (section.status !== 'tracked' && init) { section.status = 'tracked'; section.provenance = {}; }
  return section.status === 'tracked' ? { values: section[spec.field], facts: section.provenance } : null;
}
function importField(maps, key) {
  return [Object.hasOwn(maps.values, key) ? maps.values[key] : null, maps.facts && Object.hasOwn(maps.facts, key) ? maps.facts[key] : null];
}
function captureStoredValue(kind, value) {
  if (value === null) return null;
  if (kind === 'inventoryDelta') return value.status === 'confirmed' ? value.amount : null;
  if (kind === 'governorGearDelta' || kind === 'governorCharmsDelta') return value.level;
  const fields = CAPTURE_BY_DELTA[kind].fields;
  if (!fields) return value;
  const result = {};
  fields.forEach(function (field) { if (Object.hasOwn(value, field)) result[field] = value[field]; });
  return result;
}
function captureUndoField(kind, field) {
  const value = field[0];
  let facts = field[1];
  if (kind === 'inventoryDelta' && value !== null) facts = value.provenance;
  if (facts) {
    const safe = { source: facts.source, at: facts.at };
    if (facts.importId !== undefined) safe.importId = facts.importId;
    if (facts.source === 'capture' && facts.observedAt !== undefined) safe.observedAt = facts.observedAt;
    facts = safe;
  }
  if (value === null) return [null, null];
  if (kind === 'inventoryDelta') return [{ amount: value.amount, status: value.status, provenance: facts }, null];
  if (kind === 'governorGearDelta' || kind === 'governorCharmsDelta') return [{ level: value.level }, facts];
  return [captureStoredValue(kind, value), facts];
}
function mergeCapture(spec, before, patch) {
  if (!spec.fields) return patch;
  if (!object(patch) || !Object.keys(patch).length) return null;
  const result = Object.assign({}, spec.blank, before);
  for (const field of Object.keys(patch)) {
    const value = patch[field];
    if (!spec.fields.includes(field) || value == null) return null;
    if (field === 'skills') {
      if (!object(value) && !Array.isArray(value)) return null;
      const slots = Object.keys(value);
      if (!slots.length || !slots.every(function (slot) {
        const index = +slot;
        return Number.isInteger(index) && index >= 0 && index < spec.slots && String(index) === slot && value[slot] != null;
      })) return null;
      const skills = result.skills ? result.skills.slice() : [];
      for (const slot of slots) {
        while (skills.length < +slot) skills.push(null);
        skills[+slot] = value[slot];
      }
      result.skills = skills;
    } else result[field] = value;
  }
  // `ready` is mandatory in the ledger. Without an observation, a new master needs a
  // known non-gate affinity, and an existing master can't carry the flag to a new gate.
  if (spec === CAPTURE_SPECS.masters && !Object.hasOwn(patch, 'ready') &&
      (!before && result.affinity === null || gateLevel(result.affinity) && result.affinity !== (before && before.affinity))) return null;
  return result;
}
function captureObservation(snapshot, kind, key, patch) {
  const delta = captureTarget(kind, key);
  if (!delta) return null;
  const maps = importMaps(snapshot, delta, false), [prior, facts] = maps ? importField(maps, key) : [null, null];
  const before = captureStoredValue(delta, prior), spec = CAPTURE_BY_DELTA[delta], value = mergeCapture(spec, before, patch);
  if (!captureValue(spec, value) || !captureChanged(spec, before, value)) return null;
  return { before: copy(before), value: copy(value), provenance: delta === 'inventoryDelta' ? prior && prior.provenance : facts };
}

export function applyRecord(snapshot, record, { expected, reversible = true, at }) {
  const capture = object(record) && record.sourceType === 'capture';
  if (capture && !(Number.isSafeInteger(expected) && expected >= 0 && importRecord(record))) throw importError('invalid', 'Invalid capture import');
  if (!capture) valid(importRecord(record));
  const next = validateSnapshot(snapshot);
  if (expected !== undefined && next.revision !== expected) throw importError('changed', 'Player ledger changed in another tool');
  const changes = [], created = [];
  let xpParts = null;
  {
    const old = next.imports.find(function (entry) { return entry.contentHash === record.contentHash || entry.id === record.id; });
    if (old) {
      const sameImport = old.sourceType === record.sourceType && old.id === record.id && old.contentHash === record.contentHash;
      if (capture) {
        if (!sameImport || IMPORT_DELTAS.some(function (kind) {
          return Object.keys(record[kind] || {}).some(function (key) { return Object.hasOwn(old[kind] || {}, key); });
        })) throw importError('already', 'Capture fields already confirmed');
        IMPORT_DELTAS.forEach(function (kind) {
          if (record[kind]) old[kind] = Object.assign({}, old[kind], copy(record[kind]));
        });
      } else {
        if (record.sourceType !== 'bonus-overview' || !sameImport ||
            !record.overviewDelta || !Object.keys(record.overviewDelta).length ||
            Object.keys(record.overviewDelta).some(function (key) { return Object.hasOwn(old.overviewDelta || {}, key); })) {
          throw importError('already', 'Screenshot already confirmed');
        }
        old.overviewDelta = Object.assign({}, old.overviewDelta, record.overviewDelta);
      }
    } else next.imports.push(copy(record));
    const facts = { source: capture ? 'capture' : 'screenshot', at: record.at, importId: record.id };
    IMPORT_DELTAS.forEach(function (kind) {
      const delta = record[kind], keys = Object.keys(delta || {});
      if (!keys.length) return;
      if (reversible && !importMaps(next, kind, false)) {
        created.push(kind);
        if (kind === 'overviewDelta' && !next.combat) created.push('combat');
      }
      const maps = importMaps(next, kind, true);
      keys.forEach(function (key) {
        let value = delta[key].after;
        const before = reversible || capture ? importField(maps, key) : null;
        let rowFacts = facts;
        if (capture) {
          if (!captureEqual(CAPTURE_BY_DELTA[kind], captureStoredValue(kind, before[0]), delta[key].before)) throw importError('changed', 'The reviewed capture fields have changed');
          if (delta[key].observedAt !== undefined) rowFacts = Object.assign({}, facts, { observedAt: delta[key].observedAt });
        }
        if (kind === 'inventoryDelta') {
          value = { amount: value, status: 'confirmed', provenance: rowFacts };
          if (key === ITEMS.xp) { xpParts = next.heroGear.parts; next.heroGear.parts = null; }
        } else if (kind === 'petDelta' && !capture) {
          const prior = maps.values[key];
          value = { level: value, advanced: !!(prior && prior.advanced && prior.level === value) };
        } else if (kind === 'governorGearDelta' || kind === 'governorCharmsDelta') value = { level: value };
        maps.values[key] = value;
        if (maps.facts) maps.facts[key] = rowFacts;
        if (reversible) changes.push({ kind: kind, key: key, before: capture ? captureUndoField(kind, before) : before, after: importField(maps, key) });
      });
    });
  }
  const saved = advance(next, at);
  return { snapshot: saved, receipt: reversible ? copy({ id: record.id, hash: record.contentHash, at, changes, created, xpParts }) : null };
}

export function undoRecord(snapshot, undo, { at }) {
  valid(object(undo) && id(undo.id) && /^[a-f0-9]{64}$/.test(undo.hash) && timestamp(undo.at) && Array.isArray(undo.changes) && Array.isArray(undo.created));
  const next = validateSnapshot(snapshot), index = next.imports.findIndex(function (record) { return record.id === undo.id && record.contentHash === undo.hash; });
  if (index === -1) throw importError('changed', CAPTURE_IMPORT_ID.test(undo.id) ? 'Capture is no longer in the save' : 'Screenshot is no longer in the save');
  const record = next.imports[index], capture = record.sourceType === 'capture', balances = new Map(), skipped = new Set();
  let restored = 0;
  undo.changes.forEach(function (change) {
    const kind = change.kind, key = change.key;
    valid(IMPORT_DELTAS.includes(kind) && Array.isArray(change.before) && change.before.length === 2 && Array.isArray(change.after) && change.after.length === 2);
    if (capture) valid(Object.hasOwn(CAPTURE_BY_DELTA, kind) && CAPTURE_BY_DELTA[kind].key(key));
    const maps = importMaps(next, kind, false), current = maps && importField(maps, key);
    if (!Object.hasOwn(record[kind] || {}, key) || !current ||
        !(capture ? same(captureUndoField(kind, current), captureUndoField(kind, change.after)) : same(current, change.after))) { skipped.add(kind); return; }
    if (capture) {
      const delta = record[kind][key], facts = kind === 'inventoryDelta' ? current[0] && current[0].provenance : current[1];
      if (!facts || facts.source !== 'capture' || facts.importId !== record.id || facts.observedAt !== delta.observedAt ||
          !captureEqual(CAPTURE_BY_DELTA[kind], captureStoredValue(kind, current[0]), delta.after)) { skipped.add(kind); return; }
      valid(same(change.before, captureUndoField(kind, change.before)) &&
        captureEqual(CAPTURE_BY_DELTA[kind], captureStoredValue(kind, change.before[0]), delta.before));
    }
    if (kind === 'inventoryDelta' && key === ITEMS.xp) {
      if (next.heroGear.parts !== null) { skipped.add(kind); return; }
      if (capture && undo.xpParts !== null) valid(object(undo.xpParts) && same(Object.keys(undo.xpParts).sort(), ['hundred', 'remainder', 'ten']));
      next.heroGear.parts = undo.xpParts;
    }
    if (kind === 'inventoryDelta') balances.set(key, record[kind][key]);
    if (change.before[0] === null) delete maps.values[key]; else maps.values[key] = change.before[0];
    if (maps.facts) {
      if (change.before[1] === null) delete maps.facts[key]; else maps.facts[key] = change.before[1];
    }
    delete record[kind][key];
    if (!Object.keys(record[kind]).length && (capture || kind !== 'itemDelta')) delete record[kind];
    restored++;
  });
  if (!restored) throw importError('changed', 'The imported values have changed');
  if (!IMPORT_DELTAS.some(function (kind) { return Object.keys(record[kind] || {}).length; })) next.imports.splice(index, 1);
  undo.created.forEach(function (kind) {
    if (capture && (!Object.hasOwn(CAPTURE_BY_DELTA, kind) || !undo.changes.some(function (change) { return change.kind === kind; }))) return;
    if (!IMPORT_DELTAS.includes(kind) || skipped.has(kind)) return;
    const maps = importMaps(next, kind, false);
    if (!maps || Object.keys(maps.values).length) return;
    if (kind === 'petDelta') { if (!next.pets.refine) delete next.pets; }
    else if (kind === 'petRefineDelta') { delete next.pets.refine; delete next.pets.refineProvenance; if (!Object.keys(next.pets.roster).length) delete next.pets; }
    else if (kind === 'overviewDelta') { delete next.combat.overview; delete next.combat.overviewProvenance; }
    else if (kind === 'governorGearDelta') next.governorGear = { status: 'unsupported', pieces: {} };
    else if (kind === 'governorCharmsDelta') next.governorCharms = { status: 'unsupported', slots: {} };
    else if (kind === 'heroesDelta') delete next.heroes;
    else if (kind === 'mastersDelta') delete next.masters;
    else if (kind === 'researchDelta' && next.research.speed === undefined) delete next.research;
    else if (kind === 'islandBuffsDelta') delete next.island;
    else if (kind === 'mysticDelta') delete next.mystic;
  });
  if (!capture && undo.created.includes('combat') && next.combat && !next.combat.overview && !Object.keys(next.combat.stats).length) delete next.combat;
  return { snapshot: advance(next, at), restored, skipped: undo.changes.length - restored, balances, source: capture ? 'capture' : 'screenshot' };
}

const HASH = /^[a-f0-9]{64}$/;
const MESSAGES = {
  nothing: 'No capture fields are selected',
  invalid: 'Invalid capture selection',
  changed: 'Player ledger changed since the capture was reviewed',
  already: 'Capture fields already confirmed'
};

function fail(code) { throw Object.assign(new Error(MESSAGES[code]), { code }); }
const validHash = hash => typeof hash === 'string' && HASH.test(hash);
const validRevision = revision => Number.isSafeInteger(revision) && revision >= 0;
const validTime = at => at === null || Number.isSafeInteger(at) && Math.abs(at) <= 8.64e15;
const isoTime = at => timestamp(at) && new Date(at).toISOString() === at;

function previousImport(snapshot, hash) {
  return snapshot.imports.find(record => record.contentHash === hash);
}

function confirmed(record, delta, id) {
  return !!record && (record.sourceType !== 'capture' || Object.hasOwn(record[delta] || {}, id));
}

export function reviewImport(input, rows, { hash, legacyHash } = {}) {
  if (!Array.isArray(rows) || !validHash(hash)) fail('invalid');
  const snapshot = checkedSnapshot(input);
  const previous = previousImport(snapshot, hash), reviewed = new Map();
  const legacy = validHash(legacyHash) ? previousImport(snapshot, legacyHash) : null;
  for (const row of rows) {
    const delta = row && captureTarget(row.kind, row.id);
    if (!delta || !validTime(row.at) || confirmed(previous, delta, row.id)) continue;
    if (row.kind !== 'islandBuffs' && confirmed(legacy, delta, row.id)) continue;
    const observation = captureObservation(snapshot, row.kind, row.id, row.value);
    if (!observation) continue;
    const { before, value, provenance } = observation;
    if (row.kind === 'islandBuffs' && before === null && value === 0) continue;
    const priorTime = Date.parse(provenance?.source === 'capture' ? provenance.observedAt : provenance?.at);
    const conflict = before !== null && (row.at === null || !Number.isFinite(priorTime) || row.at <= priorTime);
    const { kind, id, at } = row, key = `${kind}:${id}`;
    reviewed.set(key, reviewed.has(key) ? null : { key, kind, id, before, value, at, conflict });
  }
  const review = { revision: snapshot.revision, hash, legacyHash: validHash(legacyHash) ? legacyHash : null, rows: [...reviewed.values()].filter(Boolean) };
  return { ...review, fingerprint: JSON.stringify(review) };
}

function checkedSnapshot(snapshot) {
  try { return validateSnapshot(snapshot); } catch { fail('invalid'); }
}

export function prepareCapture(snapshot, review, { selected: selectedKeys, at } = {}) {
  const { hash, legacyHash, fingerprint } = review || {};
  if (!validHash(hash) || !validRevision(review?.revision) || !Array.isArray(review.rows) || !Array.isArray(selectedKeys) || !isoTime(at)) fail('invalid');
  if (!selectedKeys.length) fail('nothing');
  const selected = new Map();
  for (const key of selectedKeys) {
    if (typeof key !== 'string' || selected.has(key)) fail('invalid');
    const colon = key.indexOf(':'), kind = key.slice(0, colon), id = key.slice(colon + 1);
    const delta = colon > 0 && captureTarget(kind, id);
    if (!delta) fail('invalid');
    selected.set(key, { delta, kind, id });
  }
  if (snapshot.revision !== review.revision) fail('changed');
  const previous = previousImport(snapshot, hash), rows = new Map();
  const legacy = validHash(legacyHash) ? previousImport(snapshot, legacyHash) : null;
  for (const row of review.rows) {
    if (!selected.has(row?.key)) continue;
    if (rows.has(row.key)) fail('invalid');
    rows.set(row.key, row);
  }
  const record = {
    id: previous?.id ?? `capture-${hash.slice(0, 40)}-${(review.revision + 1).toString(36)}`,
    sourceType: 'capture', at, contentHash: hash, confirmation: 'confirmed'
  };
  for (const [key, { delta, kind, id }] of selected) {
    if (confirmed(previous, delta, id) || kind !== 'islandBuffs' && confirmed(legacy, delta, id)) fail('already');
    const row = rows.get(key);
    if (!row || row.kind !== kind || row.id !== id || !validTime(row.at)) fail('invalid');
    const spec = CAPTURE_BY_DELTA[delta];
    if ((row.before !== null && !captureValue(spec, row.before)) || !captureValue(spec, row.value) ||
        kind === 'islandBuffs' && row.before === null && row.value === 0) fail('invalid');
    const maps = importMaps(snapshot, delta, false);
    const before = captureStoredValue(delta, maps ? importField(maps, id)[0] : null);
    if (!captureEqual(spec, before, row.before)) fail('changed');
    const change = { before: row.before, after: row.value };
    if (row.at !== null) change.observedAt = new Date(row.at).toISOString();
    (record[delta] ||= {})[id] = change;
  }
  if (fingerprint !== JSON.stringify({ revision: review.revision, hash, legacyHash, rows: review.rows })) fail('invalid');
  return record;
}

export function applyImport(input, review, options) {
  const snapshot = checkedSnapshot(input);
  const record = prepareCapture(snapshot, review, options);
  return checkedTransition(() => applyRecord(snapshot, record, { expected: review.revision, at: options.at }));
}

export function undoImport(snapshot, receipt, options) {
  const { snapshot: next, restored, skipped } = checkedTransition(() => undoRecord(snapshot, receipt, options || {}));
  return { snapshot: next, restored, skipped };
}

function checkedTransition(run) {
  try { return run(); } catch (error) {
    if (error.message === 'Invalid player ledger') fail('invalid');
    throw error;
  }
}
