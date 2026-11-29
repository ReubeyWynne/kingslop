const LINKS = new Set([0, 1, 12, 14, 101, 108, 113, 228, 229, 276]);
const VLAN = new Set([0x8100, 0x88a8, 0x9100]);
const EXTENSIONS = new Set([0, 43, 51, 60, 135, 139, 140]);
const FLOW_LIMIT = 64;
const PENDING_LIMIT = 512;
const BYTE_LIMIT = 1024 * 1024;
const PORT = 30101;

function segment({ link, bytes }, warn) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let ip = 0, etherType;
  if (!LINKS.has(link)) { warn('unsupportedLink'); return; }
  if (link === 1) {
    if (bytes.length < 14) { warn('truncated'); return; }
    etherType = data.getUint16(12);
    ip = 14;
    while (VLAN.has(etherType)) {
      if (ip + 4 > bytes.length) { warn('truncated'); return; }
      etherType = data.getUint16(ip + 2);
      ip += 4;
    }
  } else if (link === 113 || link === 276) {
    ip = link === 113 ? 16 : 20;
    if (ip > bytes.length) { warn('truncated'); return; }
    etherType = data.getUint16(link === 113 ? 14 : 0);
  } else if (link === 0 || link === 108) ip = 4;
  if (etherType !== undefined && etherType !== 0x0800 && etherType !== 0x86dd) return;

  let tcp, end, source, destination, protocol;
  const version = bytes[ip] >>> 4;
  if (version === 4) {
    if (ip + 20 > bytes.length) { warn('truncated'); return; }
    tcp = ip + (bytes[ip] & 15) * 4;
    end = ip + data.getUint16(ip + 2);
    protocol = bytes[ip + 9];
    if (protocol !== 6 || data.getUint16(ip + 6) & 0x3fff) return;
    if (tcp < ip + 20 || end < tcp + 20) { warn('malformed'); return; }
    source = ip + 12;
    destination = ip + 16;
  } else if (version === 6) {
    if (ip + 40 > bytes.length) { warn('truncated'); return; }
    tcp = ip + 40;
    end = tcp + data.getUint16(ip + 4);
    protocol = bytes[ip + 6];
    source = ip + 8;
    destination = ip + 24;
    if (end > bytes.length) { warn('truncated'); return; }
    while (EXTENSIONS.has(protocol)) {
      if (tcp + 2 > end) { warn('malformed'); return; }
      const length = protocol === 51 ? (bytes[tcp + 1] + 2) * 4 : (bytes[tcp + 1] + 1) * 8;
      protocol = bytes[tcp];
      tcp += length;
    }
    if (protocol !== 6) return;
    if (end < tcp + 20) { warn('malformed'); return; }
  } else {
    if (ip >= bytes.length) warn('truncated');
    return;
  }
  if (end > bytes.length) { warn('truncated'); return; }
  const src = data.getUint16(tcp), dst = data.getUint16(tcp + 2);
  if ((src === PORT) === (dst === PORT)) return;
  const fromClient = dst === PORT, port = fromClient ? src : dst;
  const payload = tcp + (bytes[tcp + 12] >>> 4) * 4;
  if (payload < tcp + 20 || payload > end) { warn('malformed'); return; }
  const addr = version === 4 ? (offset) => data.getUint32(offset).toString(16)
    : (offset) => data.getBigUint64(offset).toString(16) + ':' + data.getBigUint64(offset + 8).toString(16);
  const key = `${version}/${addr(fromClient ? source : destination)}/${port}/${addr(fromClient ? destination : source)}`;
  return { key, fromClient, seq: data.getUint32(tcp + 4), flags: bytes[tcp + 13], bytes: bytes.subarray(payload, end) };
}

function direction() {
  return { next: null, pending: [], pendingBytes: 0, prefix: 0, length: 0, frame: null, used: 0, at: null, lost: false, fin: null };
}

function frames(state, bytes, at, decode) {
  let offset = 0;
  while (offset < bytes.length) {
    if (state.prefix === 0) {
      state.length = bytes[offset++] * 256;
      state.at = at;
      state.prefix = 1;
    }
    if (state.prefix === 1 && offset < bytes.length) {
      state.length += bytes[offset++];
      if (!state.length) throw new Error('malformed');
      state.prefix = 2;
    }
    if (state.prefix !== 2) continue;
    let frame;
    if (!state.frame && bytes.length - offset >= state.length) {
      frame = bytes.subarray(offset, offset + state.length);
      offset += state.length;
    } else {
      if (offset === bytes.length) break;
      state.frame ??= new Uint8Array(state.length);
      const count = Math.min(bytes.length - offset, state.length - state.used);
      state.frame.set(bytes.subarray(offset, offset + count), state.used);
      state.used += count;
      offset += count;
      if (state.used !== state.length) continue;
      frame = state.frame;
    }
    state.frame = null;
    state.used = state.prefix = 0;
    decode(frame, state.at);
  }
}

function discard(state) {
  state.pending.length = 0;
  state.pendingBytes = state.prefix = state.used = 0;
  state.frame = null;
  state.lost = true;
}

function ingest(state, seq, bytes, at, decode, warn) {
  if (state.lost || !bytes.length) return;
  state.next ??= seq;
  const delta = (seq - state.next) | 0;
  if (delta > 0) {
    if (delta > BYTE_LIMIT || state.pending.length >= PENDING_LIMIT || state.pendingBytes + bytes.length > BYTE_LIMIT) {
      discard(state);
      warn('flowLimit');
    } else if (!state.pending.some((item) => item.seq === seq && item.bytes.length >= bytes.length)) {
      state.pending.push({ seq, bytes: bytes.slice(), at });
      state.pendingBytes += bytes.length;
    }
    return;
  }
  const append = (data, skip, time) => {
    if (skip >= data.length) return;
    frames(state, skip ? data.subarray(skip) : data, time, decode);
    state.next = (state.next + data.length - skip) >>> 0;
  };
  try {
    append(bytes, -delta, at);
    for (;;) {
      let best = -1, earliest = 0;
      for (let index = 0; index < state.pending.length; index++) {
        const next = (state.pending[index].seq - state.next) | 0;
        if (next <= earliest && (best === -1 || next < earliest)) { best = index; earliest = next; }
      }
      if (best === -1) break;
      const item = state.pending[best];
      state.pending.splice(best, 1);
      state.pendingBytes -= item.bytes.length;
      append(item.bytes, -earliest, item.at);
    }
  } catch {
    discard(state);
    warn('malformed');
  }
}

export function tcpFlows(createDecoder, warn) {
  const flows = new Map();
  let section;
  const close = (flow) => {
    if (flow.dirs.some((state) => state.prefix || state.pending.length)) warn('truncated');
  };
  return {
    accept(packet) {
      if (packet.section !== section) {
        for (const flow of flows.values()) close(flow);
        flows.clear();
        section = packet.section;
      }
      const next = segment(packet, warn);
      if (!next) return;
      const { key, fromClient, seq, flags, bytes } = next;
      const syn = flags & 2, ack = flags & 16, fin = flags & 1, reset = flags & 4;
      let flow = flows.get(key);
      if (flow && fromClient && syn && !ack && flow.syn !== seq) {
        close(flow);
        flows.delete(key);
        flow = null;
      }
      if (!flow && !syn && !bytes.length) return;
      if (!flow) {
        if (flows.size >= FLOW_LIMIT) {
          const [oldest, expired] = flows.entries().next().value;
          close(expired);
          flows.delete(oldest);
          warn('flowLimit');
        }
        flow = { dirs: [direction(), direction()], decode: createDecoder(), syn: fromClient && syn && !ack ? seq : null };
        flows.set(key, flow);
      }
      const state = flow.dirs[Number(!fromClient)];
      const start = (seq + Number(!!syn)) >>> 0;
      if (syn) state.next ??= start;
      if (flow.decode) {
        ingest(state, start, bytes, packet.at, (frame, at) => flow.decode(fromClient, frame, at), warn);
        if (state.lost) {
          for (const part of flow.dirs) discard(part);
          flow.decode = null;
        }
      }
      if (fin) state.fin = (start + bytes.length) >>> 0;
      if (reset || flow.dirs.every((part) => part.fin !== null && ((part.next - part.fin) | 0) >= 0)) {
        close(flow);
        flows.delete(key);
      }
    },
    finish() {
      for (const flow of flows.values()) close(flow);
      flows.clear();
    },
  };
}
