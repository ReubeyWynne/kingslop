import assert from 'node:assert/strict';
import packageInfo from '../packages/kingshot/package.json' with { type: 'json' };
const {
  createSnapshot, validateSnapshot, reviewImport, applyImport, undoImport,
  prepareCapture, applyRecord, undoRecord, confirmed, snapshotInput, GOVERNOR
} = await import(new URL(`../packages/kingshot/${packageInfo.exports['./ledger']}`, import.meta.url));

const at = '2026-07-01T08:00:00.000Z', nextAt = '2026-07-02T08:00:00.000Z';
const frame = Date.parse(at), hash = 'ab'.repeat(32), other = 'cd'.repeat(32);
const observation = (kind, id, value, at = frame) => ({ kind, id, value, at });
const snapshot = createSnapshot({ at });
const structured = value => structuredClone(value);
const rows = [
  observation('islandBuffs', '10101', 1.5), observation('islandBuffs', '10102', 0),
  observation('heroGear', 'inf-helm', { quality: 'mythic', level: 15 }),
  observation('heroes', 'jabel', { level: 45, skills: { 1: 2 } }),
  observation('inventory', 'bread', 0)
];
const review = reviewImport(snapshot, rows, { hash });
assert.deepEqual(review.rows.map(row => row.key), ['islandBuffs:10101', 'heroGear:inf-helm', 'heroes:jabel', 'inventory:bread']);
const original = structured({ snapshot, rows, review });
const options = { selected: review.rows.map(row => row.key), at };
const first = applyImport(snapshot, review, options);
assert.deepEqual(first, applyImport(snapshot, reviewImport(snapshot, rows, { hash }), options));
assert.deepEqual({ snapshot, rows, review }, original);
assert.equal(first.snapshot.updatedAt, at);
assert.equal(first.receipt.at, at);
assert.equal(first.snapshot.inventory.bread.amount, 0);
assert.equal(confirmed(snapshot, 'bread'), null);
assert.equal(confirmed(first.snapshot, 'bread'), 0);
assert.equal(snapshotInput.inventory('bread', null), true);
assert.equal(snapshotInput.inventory('bread', -1), false);
assert.ok(Object.isFrozen(GOVERNOR.gear.ids));
const record = prepareCapture(snapshot, review, options);
assert.deepEqual(applyRecord(snapshot, record, { expected: review.revision, at }), first);
assert.equal(first.snapshot.island.provenance['10101'].observedAt, at);
assert.equal(first.snapshot.island.buffs['10102'], undefined);
assert.deepEqual(validateSnapshot(first.snapshot), first.snapshot);
assert.throws(() => applyImport(first.snapshot, review, options), { code: 'changed' });
const repeated = reviewImport(first.snapshot, rows, { hash });
assert.deepEqual(repeated.rows, []);
assert.throws(() => applyImport(first.snapshot, repeated, options), { code: 'already' });
assert.throws(() => applyImport(snapshot, { ...review, fingerprint: 'altered' }, options), { code: 'invalid' });

const later = reviewImport(first.snapshot, [
  observation('islandBuffs', '10101', 0, frame + 1),
  observation('heroGear', 'inf-helm', { mastery: 3 }, frame + 1),
  observation('heroes', 'jabel', { skills: { 0: 4 } }, frame + 1),
  observation('inventory', 'wood', 11, frame + 1)
], { hash: other });
const second = applyImport(first.snapshot, later, { selected: later.rows.map(row => row.key), at: nextAt });
assert.equal(second.snapshot.island.buffs['10101'], 0);
assert.deepEqual(second.snapshot.heroGear.pieces['inf-helm'], { quality: 'mythic', level: 15, mastery: 3 });
assert.deepEqual(second.snapshot.heroes.roster.jabel.skills, [4, 2]);
const priorUndo = structured({ snapshot: second.snapshot, receipt: first.receipt });
const undone = undoImport(second.snapshot, first.receipt, { at: nextAt });
assert.deepEqual({ restored: undone.restored, skipped: undone.skipped }, { restored: 1, skipped: 3 });
assert.equal(undone.snapshot.inventory.bread, undefined);
assert.equal(undone.snapshot.inventory.wood.amount, 11);
assert.equal(undone.snapshot.island.buffs['10101'], 0);
assert.deepEqual({ snapshot: second.snapshot, receipt: first.receipt }, priorUndo);
assert.deepEqual(undoImport(second.snapshot, first.receipt, { at: nextAt }), undone);
const { balances, source, ...result } = undoRecord(second.snapshot, first.receipt, { at: nextAt });
assert.deepEqual(result, undone);
assert.deepEqual(balances.get('bread'), { before: null, after: 0, observedAt: at });
assert.equal(source, 'capture');
console.log('portable ledger: deterministic receipts, unknown and zero, review validation, partial facts and selective undo');
