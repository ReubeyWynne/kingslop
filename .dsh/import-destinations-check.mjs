import assert from 'node:assert/strict';
import { applyDestination, destinationOf, undoDestination } from '../js/import-destinations.mjs';
import { create } from '../js/player-ledger.mjs';
import { readDraft, writeDraft } from '../js/simulator-draft.mjs';

const memory = () => {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key)
  };
};
const disk = memory();
const store = create(disk), guest = create(memory());
const copy = value => JSON.parse(JSON.stringify(value));
const throws = (code, fn) => assert.throws(fn, { code });
const prop = (id, value, target = 'inventory', extra = {}) => ({ id, value, target, confidence: 0.9, ...extra });
const sheet = (name, id, value) => prop(id, value, 'sheet', { sheet: name });
let serial = 0;
const shot = (adapter, sourceType, proposals) => ({ adapter, sourceType, proposals, hash: (++serial).toString(16).padStart(64, '0') });
const send = (entry, selected = entry.proposals, options = { store }) => applyDestination(entry, selected, options);

const bread = shot('overview-resources', 'backpack', [prop('bread', 5), prop('wood', 12)]);
assert.equal(destinationOf(bread), 'inventory');
store.setBalance('bread', 1);
store.setBalance('wood', 2);
throws('nothing', () => send(bread, []));
throws('invalid', () => send(bread, [prop('bread', null)]));
throws('invalid', () => send(bread, [prop('bread', 1.5)]));
throws('invalid', () => send(bread, [prop('bread', 4), prop('bread', 9)]));
const bag = send(bread, [prop('bread', 6), prop('wood', 12)]);
assert.equal(bag.count, 2);
assert.equal(store.balance('bread').amount, 6);
assert.equal(store.balance('wood').provenance.source, 'screenshot');
throws('already', () => send(bread));
store.setBalance('wood', 13);
store.setBalance('stone', 21);
assert.deepEqual(undoDestination(copy(bag.undo), { store: create(disk) }), { count: 1, skipped: 1 });
assert.equal(store.balance('bread').amount, 1);
assert.equal(store.balance('wood').amount, 13);
assert.equal(store.balance('stone').amount, 21);
assert.deepEqual(store.history('bread').map(entry => entry.after), [1]);
assert.deepEqual(store.history('stone').map(entry => entry.after), [21]);

const speeds = shot('overview-speedups', 'backpack', [prop('speedup-training', 17)]);
assert.equal(send(speeds, speeds.proposals, { store: guest }).count, 1);
assert.equal(guest.balance('speedup-training').amount, 17);
assert.equal(store.balance('speedup-training').amount, null);
const backpack = shot('backpack-items', 'backpack', [prop('mithril', 0)]);
assert.equal(send(backpack).savedIds[0], 'mithril');
assert.equal(store.balance('mithril').amount, 0);

const red = { piece: 'inf-helm', quality: 'red' };
const gear = shot('hero-gear', 'hero-gear', [prop('gear-inf-helm-level', 20, 'gear', { ...red, field: 'level' }), prop('gear-inf-helm-mastery', 11, 'gear', { ...red, field: 'mastery' })]);
assert.equal(send(gear).count, 2);
assert.deepEqual(store.snapshot().heroGear.pieces['inf-helm'], { quality: 'red', level: 120, mastery: 11 });
const pet = shot('pet-list', 'pets', [prop('lion', 80, 'pet')]);
store.setPet('lion', { level: 70, advanced: true });
const petSave = send(pet);
assert.deepEqual(store.pets().roster.lion, { level: 80, advanced: false });
undoDestination(copy(petSave.undo), { store });
assert.deepEqual(store.pets().roster.lion, { level: 70, advanced: true });

const gov = shot('governor-profile', 'governor', [sheet('governor', 'gov-inf-1', 0), sheet('governor', 'gov-inf-1-2', 22)]);
throws('invalid', () => send(gov, [sheet('governor', 'gov-inf-1-2', 23)]));
const govSave = send(gov);
assert.equal(store.governor('gear')['inf-1'], 0);
assert.equal(store.governor('charms')['inf-1-2'], 22);
store.setGovernor('gear', { 'arc-1': 17 });
undoDestination(copy(govSave.undo), { store });
assert.equal(store.governor('gear')['arc-1'], 17);
assert.equal(store.governor('charms')['inf-1-2'], null);
assert.equal(store.snapshot().governorCharms.status, 'unsupported');

const overviewRow = (type, n) => ['attack', 'lethality', 'defense', 'health'].map(stat => sheet('bonus-overview', `ov-${type}-${stat}`, n));
const inf = overviewRow('inf', 25.5), cav = overviewRow('cav', 39);
const overview = shot('bonus-overview', 'bonus-overview', [...inf, ...cav]);
throws('incomplete', () => send(overview, inf.slice(0, 3)));
const first = send(overview, [...inf, cav[0]]);
assert.deepEqual(first.savedIds, inf.map(p => p.id));
assert.deepEqual(first.pendingIds, cav.map(p => p.id));
assert.equal(store.combat().overview.inf.attack, 25.5);
assert.equal(store.combat().overview.cav, undefined);
const second = send(overview, [...inf.map(p => ({ ...p, value: 999 })), ...cav]);
assert.deepEqual(second.savedIds, cav.map(p => p.id));
assert.deepEqual(second.pendingIds, []);
assert.equal(store.snapshot().imports.filter(record => record.contentHash === overview.hash).length, 1);
assert.equal(store.combat().overview.inf.attack, 25.5);
assert.equal(store.combat().overview.cav.attack, 39);
throws('already', () => send(overview));
undoDestination(copy(second.undo), { store });
assert.equal(store.combat().overview.cav, undefined);
assert.equal(store.combat().overview.inf.attack, 25.5);
assert.equal(send(overview, cav).count, 4);

Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: disk });
const stats = sheet('battle-report', 'sim-foe-atk-inf', 131.5), total = sheet('battle-report', 'sim-n-total', 51);
const report = shot('battle-report', 'battle-report', [stats, total]);
const unrelated = { 'sim-sw-step': '0.1', room: 'wolves' };
writeDraft(unrelated);
throws('incomplete', () => send(report, [total]));
const reportSave = send(report);
assert.deepEqual(reportSave.savedIds, [stats.id]);
assert.equal(readDraft()[stats.id], '131.5');
assert.equal(readDraft()['sim-n-inf'], undefined);
assert.equal(store.snapshot().imports.some(record => record.contentHash === report.hash), false);
assert.equal(store.combat().stats.inf, undefined);
undoDestination(copy(reportSave.undo), {});
assert.deepEqual(readDraft(), unrelated);

const split = { 'sim-n-inf': '20', 'sim-n-cav': '50', 'sim-n-arc': '30' };
writeDraft({ ...unrelated, ...split });
throws('replace', () => send(report));
const overwrite = send(report, report.proposals, { store, replace: true });
assert.deepEqual(overwrite.savedIds, [stats.id, total.id]);
assert.equal(Object.keys(split).reduce((sum, id) => sum + Number(readDraft()[id]), 0), 51);
throws('already', () => send(report));
writeDraft({ ...readDraft(), [stats.id]: '140.4', room: 'canyon' });
assert.deepEqual(undoDestination(copy(overwrite.undo)), { count: 3, skipped: 1 });
assert.deepEqual(readDraft(), { ...unrelated, ...split, [stats.id]: '140.4', room: 'canyon' });

console.log('screenshot destinations: eight adapters, scoped undo, partial overview and simulator draft');
