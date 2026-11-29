import assert from 'node:assert/strict';
import { readCapture } from '../packages/kingshot/capture.mjs';
import { makeCapture } from './capture-fixture.mjs';

const at = 1700000000123;
const expected = {
  accounts: [{ id: '1', name: 'Synthetic 1', kingdom: 9001, sections: {
    backpack: { at, rows: [{ id: 500240, count: 17 }, { id: 200101, count: 2 }, { id: 200102, count: 3 }] },
    heroGear: { at, rows: [{ id: 1011501, heroId: 50011, slot: 1, enhancement: 12, mastery: 3 }] },
    heroes: { at, rows: [{ id: 50011, level: 75, stars: 26, widget: 3, skills: [{ id: 500114, level: 4 }] }] },
    governor: { at, rows: [{ id: 1010, slot: 1, charms: [{ id: 204, slot: 1 }] }] },
    masters: { at, rows: [{ id: 7001, level: 10, classLevel: 1, research: 2, skills: [{ id: 70011, level: 2 }] }] },
    academy: { at, rows: [{ id: 3092, level: 1 }] }, warAcademy: { at, rows: [{ id: 7001, level: 1 }] },
  } }], warnings: [],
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
