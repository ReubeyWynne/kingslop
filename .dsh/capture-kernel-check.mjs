import assert from 'node:assert/strict';
import { readCapture } from '../packages/kingshot/capture.mjs';
import { makeCapture } from './capture-fixture.mjs';

const at = 1700000000123;
const expected = {
  accounts: [{ id: '1', name: 'Synthetic 1', kingdom: 9001, sections: {
    backpack: { at, rows: [{ id: 500240, count: 17 }, { id: 200101, count: 2 }, { id: 200102, count: 3 }] },
    heroGear: { at, rows: [{ id: 1011501, heroId: 50011, slot: 1, enhancement: 12, mastery: 3 }] },
    heroes: { at, rows: [{ id: 50011, level: 75, stars: 26, widget: 3, training: 99, skills: [{ id: 500114, level: 4 }] }] },
    governor: { at, rows: [{ id: 1010, slot: 1, charms: [{ id: 204, slot: 1 }] }] },
    masters: { at, rows: [{ id: 7001, level: 10, classLevel: 1, research: 2, skills: [{ id: 70011, level: 2 }] }] },
    academy: { at, rows: [{ id: 3092, level: 1 }] }, warAcademy: { at, rows: [{ id: 7001, level: 1 }] },
    climbtower: { at, rows: [
      { id: 1, dailyFail: 2, bestLevel: 10284, weekLevel: 10284, lastWeekLevel: 10280, sweeps: 1 },
      { id: 6, dailyFail: 0, bestLevel: 60297, weekLevel: 0, lastWeekLevel: 60297, sweeps: 0 }] },
  } }], warnings: [],
};

const island = {
  at,
  buildings: [
    { id: 7000, x: 45, y: 45, level: 1, facing: 0 },
    { id: 7062, x: 45, y: 52 },
    { id: 7062, x: 46, y: 52, level: 1, facing: 0 },
    { id: 7001, x: 52, y: 45, level: 2, facing: 2 },
    { id: 999999, x: 58, y: 58 },
  ],
  warehouse: [{ id: 7001, level: 2, count: 3 }, { id: 7062, count: 12 }, { id: 999999, level: 0, count: 0 }],
  clearing: [{ id: 1, value: 0 }],
  cleared: true,
  skins: [{ scene: 1, id: 1 }],
};

async function* fragment(bytes) {
  let size = 1;
  yield new Uint8Array();
  for (let offset = 0; offset < bytes.length;) {
    yield bytes.subarray(offset, offset + size);
    offset += size;
    size = size % 19 + 1;
  }
}

for (const format of ['pcap', 'pcap-be', 'pcap-ns', 'pcap-be-ns', 'pcapng', 'pcapng-be']) {
  const bytes = makeCapture({ format });
  let progress = 0;
  assert.deepEqual(await readCapture(fragment(bytes), { onProgress(value) {
    assert.ok(value >= progress && value <= bytes.length);
    progress = value;
  } }), expected, format);
  assert.equal(progress, bytes.length);
}

const updated = await readCapture(makeCapture({ accounts: [{ updates: true }] }));
assert.deepEqual(updated.accounts[0].sections.backpack.rows,
  [{ id: 500240, count: 12 }, { id: 200101, count: 2 }, { id: 200102, count: 3 }, { id: 200103, count: 4 }]);
assert.deepEqual(updated.warnings, []);

const bytes = makeCapture();
const stream = new ReadableStream({ start(controller) {
  controller.enqueue(bytes.subarray(0, 17));
  controller.enqueue(bytes.subarray(17));
  controller.close();
} });
assert.deepEqual(await readCapture(stream), expected);
assert.equal(stream.locked, false);

for (const format of ['pcap', 'pcapng-be']) {
  const result = await readCapture(makeCapture({ format, separateSections: true, accounts: [
    { clientPort: 12345, name: 'Only items', sections: ['backpack'] },
    { clientPort: 12345, identity: false, sections: ['masters'], encrypted: false },
    { clientPort: 12345, authenticated: false, sections: ['governor'] },
  ] }));
  assert.deepEqual(result, { accounts: [
    { id: '1', name: 'Only items', kingdom: 9001, sections: { backpack: expected.accounts[0].sections.backpack } },
    { id: '2', sections: { masters: { at: at + 1, rows: expected.accounts[0].sections.masters.rows } } },
  ], warnings: ['unattributed'] });
}

for (const format of ['pcap', 'pcapng']) {
  const [account] = expected.accounts;
  const valid = await readCapture(makeCapture({ format, accounts: [{ sections: ['island'] }] }));
  assert.deepEqual(valid, { accounts: [{ ...account, sections: { island } }], warnings: [] }, format);

  const mixed = await readCapture(makeCapture({ format, accounts: [
    { clientPort: 12345, sections: ['island', 'backpack'], encrypted: false, islandTail: ['partial', 'malformed', 'locked'] },
    { clientPort: 12345, authenticated: false, sections: ['island'], islandCase: 'visit' },
  ] }));
  assert.deepEqual(mixed, {
    accounts: [{ ...account, sections: { island, backpack: account.sections.backpack } }],
    warnings: ['malformed', 'unattributed'],
  }, format);

  const empty = await readCapture(makeCapture({ format, accounts: [{ sections: ['island'], islandCase: 'empty' }] }));
  assert.deepEqual(empty, {
    accounts: [{ ...account, sections: { island: { at, buildings: [], warehouse: [], clearing: [], cleared: false, skins: [] } } }],
    warnings: [],
  });

  const minimal = await readCapture(makeCapture({ format, accounts: [{ sections: ['island'], islandCase: 'minimal' }] }));
  assert.deepEqual(minimal, {
    accounts: [{ ...account, sections: { island: { at, buildings: [], warehouse: [] } } }],
    warnings: [],
  });

  const buffs = await readCapture(makeCapture({ format, accounts: [{ sections: ['island'], islandCase: 'buffs' }] }));
  assert.deepEqual(buffs.warnings, []);
  assert.deepEqual(buffs.accounts[0].sections.island.ownedSkins, [{ id: 8511, level: 2 }]);
  assert.deepEqual(buffs.accounts[0].sections.island.skins, [{ scene: 1, id: 8501 }]);

  const full = await readCapture(makeCapture({ format, accounts: [{ sections: ['island'], islandCase: 'full' }] }));
  const placements = full.accounts[0].sections.island.buildings;
  assert.deepEqual(full.warnings, []);
  assert.equal(placements.length, 2395);
  assert.deepEqual(placements[59], { id: 7062, x: 104, y: 104, level: 1, facing: 0 });
}

const complete = makeCapture({ accounts: [{ reorder: false }, { sections: [], reorder: false }] });
const trailing = await readCapture(complete.subarray(0, complete.length - 2));
assert.deepEqual(trailing.accounts, expected.accounts);
assert.deepEqual(trailing.warnings, ['truncated']);
await assert.rejects(readCapture(bytes.subarray(0, 14)), { code: 'truncated' });
await assert.rejects(readCapture(new Uint8Array(24)), { code: 'invalid' });
await assert.rejects(readCapture(bytes, { signal: AbortSignal.abort() }), { code: 'cancelled' });
await assert.rejects(readCapture((async function* () { throw Error('private'); })()), {
  code: 'read', message: 'read',
});
console.log('Capture kernel checks passed');
