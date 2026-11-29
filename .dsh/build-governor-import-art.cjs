// Run with `node .dsh/build-governor-import-art.cjs`; Python needs Pillow.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const data = require('../_data/governor.json');
const O = require('../js/governor-ocr.js');
const root = path.resolve(__dirname, '..');
const looks = [...new Set(data.gear.levels.map(({ tier, grade }) => `${tier}-${grade}`))];
const gear = {}, charms = {}, files = [], receive = [];
function image(path, receiver) {
  files.push(`img/governor/${path}.webp`);
  receive.push(receiver);
}
for (const { id } of data.gear.pieces) {
  gear[id] = {};
  for (const look of looks) image(`gear/${id}-${look}`, pixels => { gear[id][look] = pixels; });
}
for (const troop of data.troops) {
  charms[troop] = {};
  for (let level = 1; level <= data.charms.levels.length; level++) {
    image(`charms/${troop}-${level}`, pixels => { charms[troop][level] = pixels; });
  }
}
const rgba = execFileSync(process.env.PYTHON || 'python', ['-c', `
import struct, sys
from PIL import Image
for path in sys.argv[1:]:
    with Image.open(path) as source:
        image = source.convert('RGBA')
        sys.stdout.buffer.write(struct.pack('<II', *image.size))
        sys.stdout.buffer.write(image.tobytes())
`, ...files], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
let offset = 0;
for (const callback of receive) {
  const width = rgba.readUInt32LE(offset), height = rgba.readUInt32LE(offset + 4), end = offset + 8 + width * height * 4;
  if (end > rgba.length) throw new Error('Incomplete image data');
  callback({ width, height, data: rgba.subarray(offset + 8, end) });
  offset = end;
}
const prepared = O.prepare({ gear, charms });
const parts = [Buffer.from([1])];
function mask(size, isSet) {
  const bits = Buffer.alloc(Math.ceil(size / 8));
  for (let i = 0; i < size; i++) if (isSet(i)) bits[i >> 3] |= 1 << (i & 7);
  return bits;
}
function card(samples) {
  const size = samples.length / 4, rgb = Buffer.alloc(size * 3);
  for (let i = 0; i < size; i++) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.round(samples[i * 4 + c]);
  parts.push(rgb, mask(size, i => samples[i * 4 + 3] >= 230));
}
for (const { id } of data.gear.pieces) for (const t of prepared.gear[id]) {
  card(t.sample10);
  card(t.sample20);
}
for (const troop of data.troops) for (const t of prepared.charms[troop]) {
  parts.push(mask(t.shape.length, i => t.shape[i]), Buffer.from(t.art.map(Math.round)));
}
const bundle = Buffer.concat(parts);
fs.writeFileSync(path.join(root, 'js/governor-import-art.bin'), bundle);
console.log(`${files.length} governor cards and charms, ${bundle.length} bytes`);
