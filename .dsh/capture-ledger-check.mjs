import assert from 'node:assert/strict';
import { applyCapture, reviewCapture } from '../js/capture-destinations.mjs';
import { create, KEY } from '../js/player-ledger.mjs';

function memory() {
  const data = new Map(), writes = [];
  return {
    writes,
    getItem: key => data.get(key) ?? null,
    setItem(key, value) { writes.push(key); data.set(key, value); }
  };
}

const disk = memory(), store = create(disk);
const hash = '1'.repeat(64), other = '2'.repeat(64);
const at = Date.UTC(2026, 1, 2, 13, 25);
const iso = time => new Date(time).toISOString();
const clone = value => JSON.parse(JSON.stringify(value));
const proposal = (kind, id, value, time = at, extra = {}) => ({ kind, id, value, at: time, label: id, ...extra });
const save = (review, keys = review.rows.map(row => row.key), target = store, fingerprint = hash) => applyCapture(review, keys, { store: target, hash: fingerprint });
const throws = (code, callback) => assert.throws(callback, { code });

store.setBalance('bread', 10);
store.setHero('jabel', { level: 50, stars: 8, skills: [2, 3] });
store.setMaster('chenko', { affinity: 20, ready: true, skills: [4, 2, null, 0] });
store.setResearch({ a1001: 2 });
store.setCombat({
  stats: { inf: { attack: 183, lethality: 142, defense: 177, health: 126 } },
  overview: { inf: { attack: 136.25, lethality: 121, defense: 130, health: 110 } }
});
const before = store.snapshot();
assert.equal(Object.hasOwn(before, 'island'), false);
assert.deepEqual(store.islandBuffs(), { buffs: {}, provenance: {} });
const readAt = Date.parse(before.inventory.bread.provenance.at);
const rows = [
  proposal('inventory', 'bread', 20, readAt - 1, {
    label: 'Bread', labelKey: 'items.bread', icon: '/img/items/bread.webp', filename: 'personal.pcap', account: 'raw-account-id'
  }),
  proposal('heroGear', 'inf-helm', { quality: 'red', level: 120, mastery: 11 }),
  proposal('governorGear', 'inf-1', 0),
  proposal('governorCharms', 'inf-1-2', 22),
  proposal('heroes', 'jabel', { level: 51, skills: { 0: 4, 2: 1 } }),
  proposal('masters', 'chenko', { research: 1, skills: { 2: 3 } }),
  proposal('research', 'a1001', 3),
  proposal('research', 'w5001', 7),
  proposal('islandBuffs', '10101', 12.34),
  proposal('inventory', 'wood', 14, null)
];
const review = reviewCapture(rows, before, hash);
assert.equal(review.revision, before.revision);
assert.deepEqual(review.rows[0], {
  key: 'inventory:bread', kind: 'inventory', id: 'bread', before: 10, value: 20, at: readAt - 1,
  conflict: true, label: 'Bread', labelKey: 'items.bread', icon: '/img/items/bread.webp'
});
assert.equal(review.rows.at(-1).conflict, false);
assert.equal(reviewCapture([proposal('inventory', 'bread', 20, readAt)], before, hash).rows[0].conflict, true);
assert.equal(reviewCapture([proposal('inventory', 'bread', 20, readAt + 1)], before, hash).rows[0].conflict, false);
assert.equal(reviewCapture([proposal('inventory', 'bread', 20, null)], before, hash).rows[0].conflict, true);

const noWrite = (code, callback) => {
  const state = store.backup(), count = disk.writes.length;
  throws(code, callback);
  assert.equal(disk.writes.length, count);
  assert.deepEqual(store.backup(), state);
};
const selected = review.rows.slice(0, -1).map(row => row.key);
noWrite('nothing', () => save(review, []));
noWrite('invalid', () => save(review, ['inventory:__proto__']));
noWrite('invalid', () => save(review, [selected[0], selected[0]]));
noWrite('invalid', () => save(review, [selected[0], 'research:a5555']));
const invalidReview = clone(review);
invalidReview.rows.find(row => row.key === 'heroes:jabel').value.stars = null;
noWrite('invalid', () => save(invalidReview, selected));
const invalidIslandReview = clone(review);
invalidIslandReview.rows.find(row => row.key === 'islandBuffs:10101').value = 100000.01;
noWrite('invalid', () => save(invalidIslandReview, selected));

const beforeWrites = disk.writes.filter(key => key === KEY).length;
const first = save(review, selected), saved = store.snapshot();
assert.equal(first.count, 9);
assert.equal(first.undo.type, 'ledger');
assert.equal(saved.revision, before.revision + 1);
assert.equal(disk.writes.filter(key => key === KEY).length, beforeWrites + 1);
assert.deepEqual(saved.heroGear.pieces['inf-helm'], { quality: 'red', level: 120, mastery: 11 });
assert.equal(store.governor('gear')['inf-1'], 0);
assert.equal(store.governor('charms')['inf-1-2'], 22);
assert.deepEqual(store.heroes().roster.jabel, { level: 51, stars: 8, widget: null, skills: [4, 3, 1] });
assert.deepEqual(store.masters().roster.chenko, { affinity: 20, ready: true, skills: [4, 2, 3, 0], research: 1 });
assert.deepEqual(store.research().levels, { a1001: 3, w5001: 7 });
assert.deepEqual(saved.combat, before.combat);
const receipt = saved.imports[0], facts = store.balance('bread').provenance;
assert.equal(receipt.sourceType, 'capture');
assert.equal(facts.source, 'capture');
assert.equal(facts.at, receipt.at);
assert.equal(facts.observedAt, iso(readAt - 1));
assert.equal(facts.importId, receipt.id);
assert.deepEqual(receipt.inventoryDelta.bread, { before: 10, after: 20, observedAt: iso(readAt - 1) });
const islandFacts = { source: 'capture', at: receipt.at, observedAt: iso(at), importId: receipt.id };
assert.deepEqual(store.islandBuffs(), { buffs: { '10101': 12.34 }, provenance: { '10101': islandFacts } });
assert.deepEqual(receipt.islandBuffsDelta['10101'], { before: null, after: 12.34, observedAt: iso(at) });
assert.equal(store.history('bread').at(-1).source, 'capture');
assert.equal(Date.parse(store.history('bread').at(-1).at) >= Date.parse(facts.at), true);
assert.doesNotMatch(JSON.stringify(store.backup()), /personal\.pcap|raw-account-id|items\.bread|bread\.webp/);
noWrite('changed', () => save(review, ['inventory:wood']));

const pending = reviewCapture(rows, saved, hash);
assert.deepEqual(pending.rows.map(row => row.key), ['inventory:wood']);
noWrite('already', () => save(pending, ['inventory:bread', 'inventory:wood']));
const second = save(pending);
assert.equal(second.count, 1);
assert.equal(store.snapshot().imports.length, 1);
assert.equal(store.balance('wood').amount, 14);
assert.equal(Object.hasOwn(store.balance('wood').provenance, 'observedAt'), false);
assert.equal(reviewCapture([proposal('inventory', 'wood', 16, readAt + 1)], store.snapshot(), other).rows[0].conflict, true);
assert.equal(reviewCapture(rows, store.snapshot(), hash).rows.length, 0);
noWrite('already', () => save(reviewCapture(rows, store.snapshot(), hash), ['inventory:wood']));

const guest = create(memory());
const guestReview = reviewCapture(rows, guest.snapshot(), hash);
assert.equal(save(guestReview, ['inventory:wood'], guest).count, 1);
assert.equal(guest.balance('bread').amount, null);
assert.equal(guest.balance('wood').amount, 14);
assert.equal(store.balance('bread').amount, 20);
const guestNew = reviewCapture([
  proposal('heroes', 'newhero', { level: 1 }),
  proposal('masters', 'newmaster', { affinity: 10, ready: true }),
  proposal('research', 'w5001', 7)
], guest.snapshot(), hash);
const guestSave = save(guestNew, undefined, guest);
assert.equal(guestSave.count, 3);
assert.deepEqual(guest.undoImport(guestSave.undo.change), { count: 3, skipped: 0 });
for (const section of ['heroes', 'masters', 'research']) assert.equal(Object.hasOwn(guest.snapshot(), section), false);
assert.equal(guest.balance('wood').amount, 14);

const restored = create(memory());
restored.importJSON(store.exportJSON());
assert.deepEqual(restored.islandBuffs(), saved.island);
assert.deepEqual(restored.snapshot().combat, before.combat);
const mismatchedBuffs = store.backup();
delete mismatchedBuffs.island.provenance['10101'];
assert.throws(() => restored.importJSON(mismatchedBuffs), /Invalid player ledger/);
const malformedBuffs = store.backup();
malformedBuffs.island.buffs['10101'] = '12.34';
assert.throws(() => restored.importJSON(malformedBuffs), /Invalid player ledger/);
const hostileBuffs = store.backup();
Object.defineProperty(hostileBuffs.island, '__proto__', { value: {}, enumerable: true });
assert.throws(() => restored.importJSON(hostileBuffs), /Invalid player ledger/);
restored.setHero('jabel', { ...restored.heroes().roster.jabel, widget: 5 });
restored.setBalance('stone', 51);
restored.setResearchSpeed(42);
restored.setGovernor('gear', { 'arc-1': 17 });
assert.deepEqual(restored.undoImport(clone(first.undo.change)), { count: 8, skipped: 1 });
assert.equal(Object.hasOwn(restored.snapshot(), 'island'), false);
assert.deepEqual(restored.snapshot().combat, before.combat);
assert.equal(restored.balance('bread').amount, 10);
assert.equal(restored.balance('wood').amount, 14);
assert.equal(restored.balance('stone').amount, 51);
assert.equal(restored.heroes().roster.jabel.widget, 5);
assert.equal(restored.masters().roster.chenko.ready, true);
assert.equal(restored.masters().roster.chenko.research, undefined);
assert.deepEqual(restored.research(), { levels: { a1001: 2 }, provenance: before.research.provenance, speed: 42 });
assert.equal(restored.governor('gear')['arc-1'], 17);
assert.equal(restored.governor('gear')['inf-1'], null);
assert.equal(restored.snapshot().governorCharms.status, 'unsupported');
assert.equal(Object.hasOwn(restored.snapshot().heroGear.pieces, 'inf-helm'), false);
assert.deepEqual(restored.history('bread').map(entry => entry.after), [10]);
assert.deepEqual(restored.history('wood').map(entry => entry.after), [14]);
const repeat = reviewCapture(rows, restored.snapshot(), hash);
assert.equal(repeat.rows.some(row => row.key === 'heroes:jabel'), false);
assert.equal(save(repeat, ['inventory:bread'], restored).count, 1);
assert.equal(store.balance('bread').amount, 20);
assert.deepEqual(restored.undoImport(clone(second.undo.change)), { count: 1, skipped: 0 });
assert.equal(restored.balance('wood').amount, null);

const staleIsland = reviewCapture([proposal('islandBuffs', '10101', 0, at - 1)], store.snapshot(), other).rows[0];
assert.equal(staleIsland.conflict, true);
const laterRows = [proposal('inventory', 'bread', 24, readAt + 1), proposal('islandBuffs', '10101', 0, at + 1)];
const laterReview = reviewCapture(laterRows, store.snapshot(), other);
assert.equal(laterReview.rows[1].conflict, false);
assert.equal(laterReview.rows[1].before, 12.34);
const later = save(laterReview, undefined, store, other);
assert.equal(store.balance('bread').amount, 24);
const zeroIsland = create(disk).islandBuffs(), laterReceipt = store.snapshot().imports.at(-1);
assert.deepEqual(zeroIsland, {
  buffs: { '10101': 0 },
  provenance: { '10101': { source: 'capture', at: laterReceipt.at, observedAt: iso(at + 1), importId: laterReceipt.id } }
});
assert.deepEqual(laterReceipt.islandBuffsDelta['10101'], { before: 12.34, after: 0, observedAt: iso(at + 1) });
assert.deepEqual(store.undoImport(later.undo.change), { count: 2, skipped: 0 });
assert.deepEqual(store.islandBuffs(), saved.island);
assert.deepEqual(store.snapshot().combat, before.combat);

// A file confirmed before Island support can add its buffs without reviving the older account rows.
const withIsland = reviewCapture([
  proposal('inventory', 'bread', 10), proposal('inventory', 'iron', 45),
  proposal('islandBuffs', '10102', 1.25), proposal('islandBuffs', '10105', 0)
], store.snapshot(), '3'.repeat(64), hash);
assert.deepEqual(withIsland.rows.map(row => row.key), ['inventory:iron', 'islandBuffs:10102']);
assert.deepEqual(store.balance('bread').provenance, facts);

const badRows = [
  proposal('inventory', 'bread', 20), // Unchanged.
  proposal('inventory', 'water', -1),
  proposal('inventory', '__proto__', 5),
  proposal('inventory', 'meat', 5, '2026-02-02'),
  proposal('inventory', 'food', 5, at + 0.5),
  proposal('inventory', 'iron', 5, 8.64e15 + 1),
  proposal('heroes', 'jabel', { unknown: 1 }),
  proposal('heroes', 'jabel', { skills: { 3: 2 } }),
  proposal('heroes', 'jabel', { level: null }),
  proposal('governorCharms', 'inf-1-2', 23),
  proposal('heroGear', 'inf-helm', { level: 80 }),
  proposal('research', 'a1001', 101),
  proposal('research', 'z1234', 10),
  proposal('islandBuffs', '__proto__', 5),
  proposal('islandBuffs', 10101, 5),
  proposal('islandBuffs', '1010', 5),
  proposal('islandBuffs', '10101', -1),
  proposal('islandBuffs', '10101', '12.34'),
  proposal('masters', 'chenko', { affinity: 30 }),
  proposal('masters', 'chenko', { affinity: 21 }),
  proposal('masters', 'newmaster', { affinity: 20 }),
  proposal('masters', 'newmaster', { skills: { 0: 2 } }),
  proposal('inventory', 'silver', 10, at, { label: '<\u0000>' })
];
assert.deepEqual(reviewCapture(badRows, store.snapshot(), other).rows, []);
assert.deepEqual(reviewCapture([
  proposal('heroes', 'newhero', { skills: { 2: 4 } }),
  proposal('masters', 'newmaster', { affinity: 21, skills: { 1: 2 } })
], store.snapshot(), other).rows.map(row => row.value), [
  { level: null, stars: null, widget: null, skills: [null, null, 4] },
  { affinity: 21, ready: false, skills: [null, 2, null, null] }
]);
assert.equal(reviewCapture([proposal('inventory', 'rice', 5, -1000)], store.snapshot(), other).rows[0].at, -1000);
assert.equal(reviewCapture([proposal('inventory', 'rice', 5, at, { icon: 'https://example.invalid/remote.png' })], store.snapshot(), other).rows[0].icon, undefined);
assert.deepEqual(reviewCapture([proposal('inventory', 'rice', 5), proposal('inventory', 'rice', 6)], store.snapshot(), other).rows, []);

const original = store.snapshot(), hostile = {
  ...original.imports[0], id: `capture-${other.slice(0, 40)}-1`, contentHash: other,
  filename: 'private.pcap'
};
noWrite('invalid', () => store.applyImport(hostile, original.revision, true));
const forged = reviewCapture([proposal('inventory', 'bread', 21)], original, other);
forged.rows[0].before = 88;
noWrite('changed', () => save(forged, undefined, store, other));
const failingStore = create({ getItem: () => null, setItem() { throw new Error('quota'); } });
const initial = failingStore.snapshot();
throws('storage', () => save(reviewCapture(rows, initial, other), ['inventory:bread'], failingStore, other));
assert.deepEqual(failingStore.snapshot(), initial);

const slotA = create(memory()), slotB = create(memory());
const boundRows = [proposal('islandBuffs', '10101', 1)];
const boundReview = reviewCapture(boundRows, slotA.snapshot(), hash, null, { slotId: 'a', revision: 0, store: slotA });
const applyBound = (store, slotId) => applyCapture(boundReview, ['islandBuffs:10101'], { store, hash, slotId });
throws('changed', () => applyBound(slotA, 'b'));
throws('changed', () => applyBound(slotB, 'a'));
assert.equal(applyBound(slotA, 'a').count, 1);
assert.equal(slotB.snapshot().revision, 0);

// Pets: level, the advanced flag and refinement land together, and undo removes all of it.
const petStore = create(memory());
const petRows = [proposal('pets', 'lion', { level: 80, advanced: false }), proposal('petRefine', 'lion', { 'arc-lethality': 9.56, 'cav-health': 8.73 })];
const petReview = reviewCapture(petRows, petStore.snapshot(), hash);
assert.deepEqual(petReview.rows.map(row => row.key), ['pets:lion', 'petRefine:lion']);
const petSaved = applyCapture(petReview, petReview.rows.map(row => row.key), { store: petStore, hash });
assert.equal(petSaved.count, 2);
assert.deepEqual(petStore.pets().roster.lion, { level: 80, advanced: false });
assert.deepEqual(petStore.pets().refine.lion, { 'arc-lethality': 9.56, 'cav-health': 8.73 });
assert.equal(petStore.pets().refineProvenance.lion.source, 'capture');
const again = reviewCapture([proposal('petRefine', 'lion', { 'arc-lethality': 9.56, 'cav-health': 8.73 })], petStore.snapshot(), other);
assert.equal(again.rows.length, 0, 'unchanged refinement is not proposed again');
const rolled = reviewCapture([proposal('petRefine', 'lion', { 'arc-lethality': 9.7 }, at + 1)], petStore.snapshot(), other);
assert.deepEqual(rolled.rows[0].value, { 'arc-lethality': 9.7, 'cav-health': 8.73 }, 'a new roll merges slot by slot');
assert.deepEqual(petStore.undoImport(petSaved.undo.change), { count: 2, skipped: 0 });
assert.equal(Object.hasOwn(petStore.snapshot(), 'pets'), false, 'undo removes the pets it created');

console.log('capture ledger: atomic destinations, provenance, partial confirmation, backup and scoped undo');
