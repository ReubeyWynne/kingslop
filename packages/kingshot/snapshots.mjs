const text = new TextDecoder('utf-8', { fatal: true });
const malformed = () => { throw new Error('malformed'); };
const dataView = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.length);

function unpack(frame) {
  // One zero-packed header can expand to eight bytes. The TCP length bounds this allocation.
  const output = new Uint8Array(frame.length * 8);
  let from = 0, to = 0;
  while (from < frame.length) {
    const mask = frame[from++];
    if (mask === 255) {
      if (from === frame.length) malformed();
      const size = (frame[from++] + 1) * 8;
      if (from + size > frame.length) malformed();
      output.set(frame.subarray(from, from + size), to);
      from += size;
      to += size;
    } else {
      for (let bit = 1; bit <= 128; bit *= 2, to++) {
        if (!(mask & bit)) continue;
        if (from === frame.length) malformed();
        output[to] = frame[from++];
      }
    }
  }
  return output.subarray(0, to);
}

const integer = (value) => {
  if (typeof value === 'number') return value;
  const data = dataView(value);
  if (value.length === 4) return data.getInt32(0, true);
  if (value.length !== 8) malformed();
  const num = Number(data.getBigInt64(0, true));
  if (!Number.isSafeInteger(num)) malformed();
  return num;
};

// Validate lengths for skipped fields without interpreting their contents.
function struct(bytes, schema, target = {}) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 2) malformed();
  const data = dataView(bytes), count = data.getUint16(0, true);
  let tag = -1, offset = 2 + count * 2;
  if (offset > bytes.length) malformed();
  for (let i = 2; i < 2 + count * 2; i += 2) {
    const field = data.getUint16(i, true);
    if (field & 1) { tag += (field + 1) / 2; continue; }
    const hint = schema[++tag];
    let value;
    if (field) value = field / 2 - 1;
    else {
      if (offset + 4 > bytes.length) malformed();
      const size = data.getUint32(offset, true);
      offset += 4;
      if (offset + size > bytes.length) malformed();
      if (hint) value = bytes.subarray(offset, offset + size);
      offset += size;
    }
    if (hint) target[hint[0]] = hint[1](value);
  }
  return offset;
}

function list(schema, validate = () => true, limit = 8192) {
  return (bytes) => {
    if (!(bytes instanceof Uint8Array)) malformed();
    const rows = [], data = dataView(bytes);
    for (let offset = 0; offset < bytes.length;) {
      if (offset + 4 > bytes.length || rows.length >= limit) malformed();
      const size = data.getUint32(offset, true), start = offset + 4;
      offset = start + size;
      if (offset > bytes.length) malformed();
      const row = {};
      if (struct(bytes.subarray(start, offset), schema, row) !== size || !validate(row)) malformed();
      rows.push(row);
    }
    return rows;
  };
}

const num = (name) => [name, integer];
const nested = (name, schema) => [name, (value) => {
  const result = {};
  if (struct(value, schema, result) !== value.length) malformed();
  return result;
}];
const positive = (value) => value > 0;
const validId = (row) => positive(row.id);
const validLevel = (row) => validId(row) && row.level >= 0;
const skillList = list({ 0: num('id'), 1: num('level') }, validLevel);
const researchList = list({ 0: num('id'), 1: num('level') }, validLevel);
const snapshot = (key, readRows) => [key, { 0: ['rows', readRows] }];

const nonnegative = (value) => Number.isSafeInteger(value) && value >= 0;
const optionalNumber = (value) => value === undefined || nonnegative(value);
const bool = (name) => [name, (value) => {
  if (value !== 0 && value !== 1) malformed();
  return value === 1;
}];
const islandBuildings = list({
  0: num('id'), 1: num('level'), 2: nested('point', { 0: num('x'), 1: num('y') }), 3: num('facing'),
}, (row) => validId(row) && optionalNumber(row.level) && optionalNumber(row.facing)
  && Number.isSafeInteger(row.point?.x) && Number.isSafeInteger(row.point?.y), 7200);
const islandWarehouse = list({ 0: num('id'), 1: num('level'), 2: num('count') },
  (row) => validId(row) && optionalNumber(row.level) && nonnegative(row.count), 4096);
const islandOwnedSkins = list({ 0: num('id'), 1: num('level') },
  (row) => validId(row) && optionalNumber(row.level), 128);
// Only building and skin facts are portable. Skip timers, shop, items and NPCs.
const islandSchema = { 0: nested('island', {
  0: nested('inventory', { 0: ['warehouse', islandWarehouse], 2: ['ownedSkins', islandOwnedSkins] }),
  1: nested('map', {
    0: ['buildings', islandBuildings],
    1: ['clearing', list({ 0: num('id'), 1: num('value') },
      (row) => validId(row) && nonnegative(row.value), 3600)],
    2: ['skins', list({ 0: num('scene'), 1: num('id') },
      (row) => positive(row.scene) && nonnegative(row.id), 128)],
    6: bool('cleared'),
  }),
  4: bool('unlocked'),
}) };

function islandSection(at, snapshot) {
  const { map, inventory, unlocked } = snapshot.island ?? {};
  if (unlocked === false) return;
  if (!map?.buildings || !inventory?.warehouse) malformed();
  return {
    at, ...map,
    buildings: map.buildings.map(({ point, ...row }) => ({ ...row, ...point })),
    warehouse: inventory.warehouse,
    ...(inventory.ownedSkins === undefined ? {} : { ownedSkins: inventory.ownedSkins }),
  };
}

const soldiers = list({ 0: num('id'), 1: num('count') }, (row) => validId(row) && nonnegative(row.count));
// 20060 is the owner notification. Visit responses and all Island delta tags stay outside this allowlist.
const snapshots = new Map([
  [1101, snapshot('backpack', list({ 0: num('id'), 1: num('count') }, (row) => validId(row) && row.count >= 0))],
  [1901, snapshot('resources', list({ 0: num('id'), 1: num('count') }, (row) => validId(row) && row.count >= 0))],
  [1301, snapshot('currencies', list({ 0: num('id'), 1: num('count') }, (row) => validId(row) && row.count >= 0))],
  [8651, snapshot('heroGear', list({ 1: num('id'), 2: num('enhancement'), 4: num('mastery'), 5: num('slot'), 6: num('heroId') }, validId))],
  [1801, snapshot('heroes', list({ 0: num('id'), 1: num('level'), 3: num('stars'), 4: ['skills', skillList], 7: num('widget'), 8: num('training') }, validId))],
  [10476, snapshot('governor', list({ 0: num('slot'), 1: nested('equipment', {
    0: num('id'), 1: ['charms', list({ 0: num('slot'), 1: num('id') })],
  }) }, (row) => positive(row.slot) && row.equipment !== undefined))],
  [30461, snapshot('masters', list({ 0: num('id'), 2: num('level'), 3: num('classLevel'), 7: num('research'), 8: ['skills', skillList] }, validId))],
  // notify_pet_info: level, advances done, the refinement in effect (1/10000 of a %) and whether tamed.
  [15351, snapshot('pets', list({ 0: num('id'), 1: num('level'), 2: num('breaks'),
    3: ['refine', list({ 0: num('id'), 1: num('value') }, (row) => validId(row) && row.value >= 0)], 5: num('tamed') }, validId))],
  // notify_soldier_init: troops at home (1) and out on marches (0); the infirmary (2301) and the
  // camps' building levels (2750), which set each troop type's Truegold level, come separately.
  [4001, ['troops', { 0: ['formations', list({ 0: num('id'), 1: ['soldiers', list({ 0: num('id'), 1: num('count'), 2: num('minor') },
    (row) => validId(row) && nonnegative(row.count) && optionalNumber(row.minor))] }, validId)], 1: ['rows', soldiers] }]],
  [2301, ['hospital', { 1: ['rows', soldiers] }]],
  [2750, ['camps', { 0: ['rows', list({ 0: num('id'), 1: nested('base', { 0: num('level') }) }, validId, 4096)] }]],
  [4151, snapshot('academy', researchList)],
  [12731, snapshot('warAcademy', researchList)],
  [20060, ['island', islandSchema]],
  // notify_climbtower_tower_brief_info, sent at every login: each Mystic Trial room's best cleared
  // stage (all time, this week and up to last week), today's failed attempts and sweeps used.
  [20475, snapshot('climbtower', list({ 0: num('id'), 1: num('dailyFail'), 2: num('bestLevel'), 3: num('weekLevel'), 4: num('lastWeekLevel'), 5: num('sweeps') },
    (row) => row.id >= 1 && row.id <= 6, 16))],
]);
// After a snapshot the server sends updates. Item and currency updates carry the op "add" or "del" and
// the changed amounts; city resource updates carry new totals. Without them a capture keeps login values.
const changes = list({ 0: num('id'), 1: num('count') }, (row) => validId(row) && nonnegative(row.count));
const op = (value) => value instanceof Uint8Array && value.length <= 8 ? String.fromCharCode(...value) : undefined;
const updates = new Map([
  [1102, ['backpack', { 0: ['op', op], 1: ['rows', changes] }]],
  [1302, ['currencies', { 0: ['op', op], 1: ['rows', changes] }]],
  [1902, ['resources', { 0: ['rows', changes] }]],
]);

// Returns the updated rows, or null when the update cannot apply. A delta never invents a negative count.
function updateRows(kind, rows, update) {
  if (!update.rows) return null;
  const sign = kind === 'resources' ? 0 : update.op === 'add' ? 1 : update.op === 'del' ? -1 : null;
  if (sign === null) return null;
  const next = rows.map((row) => ({ ...row })), index = new Map(next.map((row, i) => [row.id, i]));
  for (const { id, count } of update.rows) {
    const i = index.get(id);
    const value = sign ? (i === undefined ? 0 : next[i].count) + sign * count : count;
    if (value < 0 || !Number.isSafeInteger(value)) return null;
    if (i === undefined) { index.set(id, next.length); next.push({ id, count: value }); } else next[i].count = value;
  }
  return next;
}

const packetHeader = { 0: num('tag'), 1: num('session'), 2: nested('encryption', { 0: num('method'), 1: num('length') }) };
const localIdentity = { 0: ['name', (value) => value instanceof Uint8Array && value.length <= 192 ? text.decode(value) : undefined], 3: num('uid'), 5: num('kingdom') };
const handshake = { 0: num('code'), 1: num('kingdom'), 3: num('uid'), 17: ['key', (value) => value] };

function cipher(key) {
  const state = Uint8Array.from({ length: 256 }, (_, index) => index);
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + state[i] + key[i % key.length]) & 255;
    const a = state[i]; state[i] = state[j]; state[j] = a;
  }
  let i = 0;
  j = 0;
  return (bytes, length) => {
    for (let n = 0; n < length; n++) {
      i = (i + 1) & 255;
      j = (j + state[i]) & 255;
      const a = state[i]; state[i] = state[j]; state[j] = a;
      bytes[n] ^= state[(state[i] + state[j]) & 255];
    }
  };
}

const CAMPS = [321, 322, 323];
function snapshotRows(kind, rows, snapshot) {
  if (kind === 'troops') {
    const total = new Map();
    const add = (id, count) => total.set(id, (total.get(id) ?? 0) + count);
    for (const row of rows) add(row.id, row.count);
    for (const march of snapshot.formations ?? []) for (const row of march.soldiers ?? []) add(row.id, row.count + (row.minor ?? 0));
    return [...total].map(([id, count]) => ({ id, count }));
  }
  if (kind === 'camps') return rows.filter((row) => CAMPS.includes(row.id) && positive(row.base?.level)).map((row) => ({ id: row.id, level: row.base.level }));
  if (kind === 'governor') return rows.flatMap(({ slot, equipment }) => positive(equipment.id) ? [{
    id: equipment.id, slot, charms: (equipment.charms ?? []).filter((charm) => validId(charm) && positive(charm.slot)),
  }] : []);
  if (kind === 'heroGear') return rows.filter((row) => positive(row.heroId));
  if (kind === 'academy' || kind === 'warAcademy') return rows.filter((row) => positive(row.level));
  return rows;
}

// All connection state is private and discarded with the flow. Authentication fields never leave this closure.
export function snapshotDecoder(accountFor, warn) {
  let pending = null, uid, account, key, ciphers = [];
  // Updates apply only to a section that this connection's own login produced.
  const own = new Map();
  return (client, frame, at) => {
    const bytes = unpack(frame), header = {};
    const offset = struct(bytes, packetHeader, header);
    const { tag, session, encryption } = header;
    const spec = !client && snapshots.get(tag);
    const update = !client && updates.get(tag);
    const body = bytes.subarray(offset);
    const method = encryption?.method ?? 0;
    if (method && key) {
      if (method === 1) {
        // This mode has no state between frames, so unrelated bodies can stay encrypted.
        if (spec || update || (!client && (tag === 1010 || tag === undefined && session === pending))) {
          for (let i = 0; i < body.length; i++) body[i] ^= key[i % key.length];
        }
      } else {
        const index = client ? 0 : 1;
        const length = encryption.length > 0 ? Math.min(encryption.length, body.length) : body.length;
        (ciphers[index] ??= cipher(key))(body, length);
      }
    }
    if (client) {
      if (tag === 1 && positive(session)) {
        pending = session;
        uid = account = undefined;
        own.clear();
      } else if (session === pending) pending = null;
      return;
    }
    if (tag === undefined && pending !== null && pending === session) {
      pending = null;
      uid = account = undefined;
      own.clear();
      if (method && !key) { warn('encrypted'); return; }
      const login = {};
      struct(body, handshake, login);
      if (login.code !== 0 || !positive(login.uid)) return;
      uid = login.uid;
      key = login.key instanceof Uint8Array && login.key.length > 0 && login.key.length <= 256 ? login.key.slice() : undefined;
      ciphers = [];
      account = accountFor(uid);
      if (account && positive(login.kingdom)) account.kingdom = login.kingdom;
      return;
    }
    if (update) {
      const [kind, schema] = update, section = account?.sections[kind];
      if (!section || own.get(kind) !== section || (method && !key)) return;
      const message = {};
      struct(body, schema, message);
      const rows = updateRows(kind, section.rows, message);
      if (!rows) { warn('malformed'); return; }
      const next = { at: at ?? section.at, rows };
      account.sections[kind] = next;
      own.set(kind, next);
      return;
    }
    if (!spec && tag !== 1010) return;
    if (!account) { if (spec) warn('unattributed'); return; }
    if (method && !key) { warn('encrypted'); return; }
    if (tag === 1010) {
      const identity = {};
      struct(body, localIdentity, identity);
      if (identity.uid !== uid) return;
      if (identity.name?.trim() && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(identity.name)) account.name = identity.name;
      if (positive(identity.kingdom)) account.kingdom = identity.kingdom;
      return;
    }
    const [kind, schema] = spec, snapshot = {};
    if (kind === 'island') {
      // The frame was already consumed. A malformed Island body must not discard later frames.
      try {
        struct(body, schema, snapshot);
        const section = islandSection(at, snapshot);
        const prior = account.sections.island;
        if (section && (!prior || prior.at === null || (at !== null && at >= prior.at))) {
          account.sections.island = section;
        }
      } catch {
        warn('malformed');
      }
      return;
    }
    struct(body, schema, snapshot);
    if (!snapshot.rows) return;
    const prior = account.sections[kind];
    if (!prior || prior.at === null || (at !== null && at >= prior.at)) {
      account.sections[kind] = { at, rows: snapshotRows(kind, snapshot.rows, snapshot) };
      own.set(kind, account.sections[kind]);
    }
  };
}
