const TIME = 1700000000123;
const encoder = new TextEncoder();
const binary = (size, set) => {
  const bytes = new Uint8Array(size);
  set(new DataView(bytes.buffer));
  return bytes;
};
function concat(parts) {
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return bytes;
}
const u32 = (value) => binary(4, (data) => data.setUint32(0, value, true));
const sized = (bytes) => concat([u32(bytes.length), bytes]);
const rows = (...items) => concat(items.map((item) => sized(item)));

function struct(fields) {
  const words = [], external = [];
  let prior = -1;
  for (const [tag, value] of Object.entries(fields)) {
    const missing = Number(tag) - prior - 1;
    if (missing) words.push(missing * 2 - 1);
    prior = Number(tag);
    if (typeof value === 'number' && value >= 0 && value < 32767) words.push((value + 1) * 2);
    else {
      words.push(0);
      const bytes = typeof value === 'number' ? binary(8, (data) => data.setBigInt64(0, BigInt(value), true)) : value;
      external.push(sized(bytes));
    }
  }
  return concat([binary((words.length + 1) * 2, (data) => {
    data.setUint16(0, words.length, true);
    words.forEach((word, index) => data.setUint16((index + 1) * 2, word, true));
  }), ...external]);
}

function pack(input) {
  const output = [];
  for (let offset = 0; offset < input.length; offset += 8) {
    let mask = 0;
    const nonzero = [];
    for (let bit = 0; bit < 8; bit++) {
      const byte = input[offset + bit];
      if (byte) { mask |= 1 << bit; nonzero.push(byte); }
    }
    output.push(mask);
    if (mask === 255) output.push(0);
    output.push(...nonzero);
  }
  return Uint8Array.from(output);
}

const FAKE_KEY = Uint8Array.of(0, 0xf0, 0, 0x07);
function frame(header, body = new Uint8Array(), encrypted = false) {
  if (encrypted) {
    header[2] = struct({ 0: 1 });
    body = body.map((byte, index) => byte ^ FAKE_KEY[index % FAKE_KEY.length]);
  }
  const packed = pack(concat([struct(header), body]));
  return concat([binary(2, (data) => data.setUint16(0, packed.length)), packed]);
}

const placement = (id, x, y, level, facing) => struct({
  0: id, ...(level === undefined ? {} : { 1: level }), 2: struct({ 0: x, 1: y }),
  ...(facing === undefined ? {} : { 3: facing }),
});

function islandInfo(variant) {
  if (variant === 'empty') return struct({ 0: struct({ 0: rows() }), 1: struct({ 0: rows(), 1: rows(), 2: rows(), 6: 0 }) });
  if (variant === 'partial') return struct({ 0: struct({}), 1: struct({ 0: rows() }) });
  if (variant === 'minimal') return struct({ 0: struct({ 0: rows() }), 1: struct({ 0: rows() }) });
  if (variant === 'buffs') return struct({
    0: struct({
      0: rows(struct({ 0: 7008, 1: 10, 2: 2 })),
      2: rows(struct({ 0: 8511, 1: 2, 2: 1700000000, 3: 1700000100 })),
    }),
    1: struct({
      0: rows(placement(7000, 45, 45, 3, 0), placement(7008, 52, 45, 1, 0), placement(7008, 56, 45, 3, 0)),
      2: rows(struct({ 0: 1, 1: 8501 })),
    }),
    4: 1,
  });
  const buildings = variant === 'full'
    ? rows(...Array.from({ length: 2395 }, (_, i) => placement(7062, 45 + i % 60, 104 - Math.floor(i / 60), 1, 0)))
    : variant === 'malformed' ? rows(struct({ 0: 7000, 2: struct({ 0: 45 }) }))
    : variant === 'visit' || variant === 'locked' ? rows(placement(7000, 90, 90, 1, 0))
    : rows(placement(7000, 45, 45, 1, 0), placement(7062, 45, 52), placement(7062, 46, 52, 1, 0),
      placement(7001, 52, 45, 2, 2), placement(999999, 58, 58));
  return struct({
    0: struct({ 0: rows(struct({ 0: 7001, 1: 2, 2: 3 }), struct({ 0: 7062, 2: 12 }),
      struct({ 0: 999999, 1: 0, 2: 0 })), 1: rows(struct({ 0: 123456, 1: 99 })) }),
    1: struct({ 0: buildings, 1: rows(struct({ 0: 1, 1: 0 })), 2: rows(struct({ 0: 1, 1: 1 })),
      3: struct({ 0: 987654 }), 6: 1 }),
    3: struct({ 0: 987654 }),
    4: variant === 'locked' ? 0 : 1,
  });
}

const fixtures = {
  backpack: [1101, rows(struct({ 0: 500240, 1: 17 }), struct({ 0: 200101, 1: 2 }), struct({ 0: 200102, 1: 3 }))],
  heroGear: [8651, rows(struct({ 1: 1011501, 2: 12, 4: 3, 5: 1, 6: 50011 }), struct({ 1: 1011501, 2: 50 }))],
  heroes: [1801, rows(struct({ 0: 50011, 1: 75, 3: 26, 4: rows(struct({ 0: 500114, 1: 4 })), 7: 3, 8: 99 }))],
  governor: [10476, rows(struct({ 0: 1, 1: struct({ 0: 1010, 1: rows(struct({ 0: 1, 1: 204 })) }) }))],
  masters: [30461, rows(struct({ 0: 7001, 2: 10, 3: 1, 7: 2, 8: rows(struct({ 0: 70011, 1: 2 })) }))],
  academy: [4151, rows(struct({ 0: 3092, 1: 1 }), struct({ 0: 3093, 1: 0 }))],
  warAcademy: [12731, rows(struct({ 0: 7001, 1: 1 }))],
  climbtower: [20475, rows(struct({ 0: 1, 1: 2, 2: 10284, 3: 10284, 4: 10280, 5: 1 }), struct({ 0: 6, 1: 0, 2: 60297, 3: 0, 4: 60297, 5: 0 }))],
};

function tcp(client, port, seq, flags, payload = new Uint8Array()) {
  const bytes = binary(40 + payload.length, (data) => {
    data.setUint8(0, 0x45);
    data.setUint16(2, 40 + payload.length);
    data.setUint8(8, 64);
    data.setUint8(9, 6);
    data.setUint32(12, client ? 0xc0000201 : 0xc6336402);
    data.setUint32(16, client ? 0xc6336402 : 0xc0000201);
    data.setUint16(20, client ? port : 30101);
    data.setUint16(22, client ? 30101 : port);
    data.setUint32(24, seq);
    data.setUint8(32, 0x50);
    data.setUint8(33, flags);
  });
  bytes.set(payload, 40);
  return bytes;
}

function accountPackets(options, index) {
  const { identity = true, authenticated = true, name = `Synthetic ${index + 1}`, kingdom = 9001 + index,
    clientPort = 40000 + index, sections = Object.keys(fixtures), encrypted = true, reorder = true } = options;
  const uid = 100 + index, clientSeq = 1000 + index * 100, serverSeq = 2000 + index * 100;
  const records = [], add = (client, seq, flags, payload) => records.push(tcp(client, clientPort, seq, flags, payload));
  add(true, clientSeq, 2);
  add(false, serverSeq, 18);
  let clientNext = clientSeq + 1, serverNext = serverSeq + 1;
  if (authenticated) {
    // A fake session header without a login body cannot authenticate with any server.
    const request = frame({ 0: 1, 1: 9 });
    add(true, clientNext, 24, request);
    clientNext += request.length;
    const login = { 0: 0, 3: uid, 17: FAKE_KEY };
    if (identity && kingdom) login[1] = kingdom;
    const reply = frame({ 1: 9 }, struct(login));
    add(false, serverNext, 24, reply);
    serverNext += reply.length;
  }
  const sent = [];
  if (identity) {
    const fields = { 3: uid };
    if (name) fields[0] = encoder.encode(name);
    if (kingdom) fields[5] = kingdom;
    sent.push(frame({ 0: 1010 }, struct(fields), authenticated && encrypted));
  }
  for (const key of sections) {
    if (key === 'island') {
      sent.push(frame({ 0: 20060 }, struct({ 0: islandInfo(options.islandCase) }), authenticated && encrypted));
      sent.push(frame({ 1: 27 }, struct({ 0: 0, 1: islandInfo('visit'), 2: 1 }), authenticated && encrypted));
      sent.push(frame({ 0: 20062 }, struct({ 0: rows(struct({ 0: 7001, 1: 2, 2: 999 })) }), authenticated && encrypted));
      for (const variant of options.islandTail ?? []) {
        sent.push(frame({ 0: 20060 }, struct({ 0: islandInfo(variant) }), authenticated && encrypted));
      }
      continue;
    }
    const [tag, snapshot] = fixtures[key];
    const list = key === 'heroGear' && options.alternateGear
      ? concat([snapshot, sized(struct({ 1: 1011501, 2: 30, 4: 4, 5: 1, 6: 50004 }))])
      : snapshot;
    sent.push(frame({ 0: tag }, struct({ 0: list }), authenticated && encrypted));
  }
  // Item updates after the snapshot change its counts: 17 - 5 leaves 12, and an added item gets a row.
  if (options.updates) sent.push(frame({ 0: 1102 }, struct({ 0: encoder.encode('del'), 1: rows(struct({ 0: 500240, 1: 5 })) }), authenticated && encrypted));
  if (options.updates) sent.push(frame({ 0: 1102 }, struct({ 0: encoder.encode('add'), 1: rows(struct({ 0: 200103, 1: 4 })) }), authenticated && encrypted));
  const data = concat(sent);
  if (reorder && data.length > 7) {
    add(false, serverNext + 7, 24, data.subarray(7));
    add(false, serverNext, 24, data.subarray(0, 1));
    add(false, serverNext, 24, data.subarray(0, 1));
    add(false, serverNext + 1, 24, data.subarray(1, 9));
  } else add(false, serverNext, 24, data);
  // Leave the connection open so a following SYN can exercise reuse of the exact tuple.
  return records;
}

function pcap(packets, little, nano) {
  const header = binary(24, (data) => {
    data.setUint32(0, nano ? 0xa1b23c4d : 0xa1b2c3d4, little);
    data.setUint16(4, 2, little);
    data.setUint16(6, 4, little);
    data.setUint32(16, 65535, little);
    data.setUint32(20, 101, little);
  });
  return concat([header, ...packets.flatMap(({ data, at }) => [binary(16, (header) => {
    header.setUint32(0, Math.floor(at / 1000), little);
    header.setUint32(4, (at % 1000) * (nano ? 1e6 : 1e3), little);
    header.setUint32(8, data.length, little);
    header.setUint32(12, data.length, little);
  }), data])]);
}

function pcapng(groups, little, separateSections) {
  const block = (type, data) => binary(12 + data.length, (view) => {
    view.setUint32(0, type, little);
    view.setUint32(4, view.byteLength, little);
    new Uint8Array(view.buffer).set(data, 8);
    view.setUint32(view.byteLength - 4, view.byteLength, little);
  });
  const headers = [block(0x0a0d0d0a, binary(16, (data) => {
    data.setUint32(0, 0x1a2b3c4d, little);
    data.setUint16(4, 1, little);
    data.setBigInt64(8, -1n, little);
  })), block(1, binary(8, (data) => {
    data.setUint16(0, 101, little);
    data.setUint32(4, 65535, little);
  }))];
  return concat(groups.flatMap((packets, index) => [
    ...(index === 0 || separateSections ? headers : []),
    ...packets.map(({ data, at }) => block(6, binary(20 + Math.ceil(data.length / 4) * 4, (view) => {
      const micros = BigInt(at) * 1000n;
      view.setUint32(4, Number(micros >> 32n), little);
      view.setUint32(8, Number(micros & 0xffffffffn), little);
      view.setUint32(12, data.length, little);
      view.setUint32(16, data.length, little);
      new Uint8Array(view.buffer).set(data, 20);
    }))),
  ]));
}

export function makeCapture({ format = 'pcap', accounts = [{}], separateSections = false } = {}) {
  const groups = accounts.map((account, index) => accountPackets(account, index).map((data) => ({ data, at: account.at ?? TIME + index })));
  if (format === 'pcapng' || format === 'pcapng-be') return pcapng(groups.length ? groups : [[]], format === 'pcapng', separateSections);
  if (!['pcap', 'pcap-be', 'pcap-ns', 'pcap-be-ns'].includes(format)) throw new Error('Unknown synthetic format');
  return pcap(groups.flat(), !format.includes('-be'), format.endsWith('-ns'));
}
