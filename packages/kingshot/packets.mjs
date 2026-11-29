const MAX_RECORD = 8 * 1024 * 1024;
const SECTION = 0x0a0d0d0a;
const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.length);

export function failure(code) {
  return Object.assign(new Error(code), { code });
}

async function* streamChunks(input) {
  if (input instanceof Uint8Array) { yield input; return; }
  if (typeof input?.getReader === 'function') {
    const reader = input.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        yield value;
      }
    } finally {
      reader.releaseLock();
    }
    return;
  }
  if (typeof input?.[Symbol.asyncIterator] !== 'function') throw failure('invalid');
  yield* input;
}

export async function* packets(input, signal, onProgress, warn) {
  const chunks = streamChunks(input);
  let chunk = null, offset = 0, total = 0;
  const abort = () => { if (signal?.aborted) throw failure('cancelled'); };
  async function take(size, eof = false) {
    abort();
    let output, written = 0;
    while (written < size) {
      if (!chunk || offset === chunk.length) {
        const next = await chunks.next();
        abort();
        if (next.done) {
          if (eof && !written) return null;
          throw failure('truncated');
        }
        chunk = next.value;
        offset = 0;
        if (!(chunk instanceof Uint8Array)) throw failure('invalid');
        total += chunk.length;
        onProgress?.(total);
      }
      const available = chunk.length - offset;
      if (!written && available >= size) {
        const result = chunk.subarray(offset, offset + size);
        offset += size;
        return result;
      }
      if (!available) continue;
      output ??= new Uint8Array(size);
      const count = Math.min(available, size - written);
      output.set(chunk.subarray(offset, offset + count), written);
      offset += count;
      written += count;
    }
    return output ?? new Uint8Array(0);
  }
  let identified = false;
  try {
    const first = await take(4, true);
    if (!first) throw failure('invalid');
    const magic = view(first).getUint32(0);
    if (magic !== SECTION) {
      const little = magic === 0xd4c3b2a1 || magic === 0x4d3cb2a1;
      const nano = magic === 0x4d3cb2a1 || magic === 0xa1b23c4d;
      if (!little && !nano && magic !== 0xa1b2c3d4) throw failure('invalid');
      const header = view(await take(20));
      if (header.getUint16(0, little) !== 2 || header.getUint16(2, little) !== 4) throw failure('invalid');
      const snap = header.getUint32(12, little);
      const link = header.getUint16(little ? 16 : 18, little);
      if (!snap) throw failure('invalid');
      identified = true;
      for (;;) {
        const raw = await take(16, true);
        if (!raw) break;
        const info = view(raw);
        const size = info.getUint32(8, little);
        if (size > MAX_RECORD || size > snap || size > info.getUint32(12, little)) throw failure('invalid');
        const fraction = info.getUint32(4, little);
        const at = fraction < (nano ? 1e9 : 1e6)
          ? Math.round(info.getUint32(0, little) * 1000 + fraction / (nano ? 1e6 : 1e3)) : null;
        yield { link, at, bytes: await take(size) };
      }
      return;
    }
    let typeBytes = first, little, interfaces = [], section = 0;
    while (typeBytes) {
      const isSection = view(typeBytes).getUint32(0) === SECTION;
      const sizeBytes = await take(4);
      if (isSection) {
        const order = view(await take(4)).getUint32(0);
        if (order !== 0x1a2b3c4d && order !== 0x4d3c2b1a) throw failure('invalid');
        little = order === 0x4d3c2b1a;
      }
      const size = view(sizeBytes).getUint32(0, little);
      if (size < (isSection ? 28 : 12) || size > MAX_RECORD || size % 4) throw failure('invalid');
      const rest = await take(size - (isSection ? 12 : 8));
      const data = view(rest);
      const end = rest.length - 4;
      if (data.getUint32(end, little) !== size) throw failure('invalid');
      const type = view(typeBytes).getUint32(0, little);
      if (isSection) {
        if (data.getUint16(0, little) !== 1) throw failure('invalid');
        interfaces = [];
        section++;
        identified = true;
      } else if (type === 1) {
        if (end < 8 || interfaces.length >= 256) throw failure('invalid');
        let scale = 1e-3, offsetSeconds = 0;
        for (let pos = 8; pos < end;) {
          if (pos + 4 > end) throw failure('invalid');
          const opt = data.getUint16(pos, little), length = data.getUint16(pos + 2, little);
          pos += 4;
          if (pos + length + ((4 - length % 4) % 4) > end) throw failure('invalid');
          if (opt === 0) break;
          if (opt === 9 && length === 1) {
            const resolution = rest[pos];
            scale = 1000 / (resolution & 128 ? 2 ** (resolution & 127) : 10 ** resolution);
          }
          if (opt === 14 && length === 8) offsetSeconds = Number(data.getBigInt64(pos, little));
          pos += length + ((4 - length % 4) % 4);
        }
        interfaces.push({ link: data.getUint16(0, little), snap: data.getUint32(4, little), scale, offsetSeconds });
      } else if (type === 6) {
        if (end < 20) throw failure('invalid');
        const index = data.getUint32(0, little);
        const iface = interfaces[index];
        const cap = data.getUint32(12, little);
        if (!iface || cap > data.getUint32(16, little) || (iface.snap && cap > iface.snap) || 20 + cap + ((4 - cap % 4) % 4) > end) throw failure('invalid');
        const ticks = data.getUint32(4, little) * 2 ** 32 + data.getUint32(8, little);
        const at = Math.round(ticks * iface.scale + iface.offsetSeconds * 1000);
        yield { link: iface.link, at: Number.isSafeInteger(at) && at >= 0 ? at : null, bytes: rest.subarray(20, 20 + cap), section };
      }
      typeBytes = await take(4, true);
    }
  } catch (error) {
    if (!identified || error.code !== 'truncated') throw error;
    warn('truncated');
  } finally {
    await chunks.return();
  }
}
