/* Standalone browser module. The dock imports this after receiving a file. */
const base = new URL(import.meta.url);
const urlOf = path => {
  const url = new URL(path, base);
  url.search = base.search;
  return url;
};

const scripts = new Map();
function script(path, ready) {
  if (ready()) return;
  if (!scripts.has(path)) {
    const promise = new Promise((resolve, reject) => {
      const node = document.createElement('script');
      node.src = urlOf(path).href;
      node.onload = () => { node.remove(); resolve(); };
      node.onerror = () => { node.remove(); reject(new Error('Could not load ' + path)); };
      document.head.append(node);
    });
    scripts.set(path, promise);
    promise.catch(() => { scripts.delete(path); });
  }
  return scripts.get(path);
}

let engine;
function loadEngine() {
  return engine ||= (async () => {
    const text = Promise.resolve(script('ocr-text.js', () => window.OcrText));
    await Promise.all([
      script('ocr-client.js', () => window.OcrClient),
      text.then(() => script('screen-import-core.js', () => window.ScreenImport)),
      text.then(() => script('hero-gear-ocr.js', () => window.HeroGearOCR)),
      Promise.resolve(script('governor-data.js', () => window.GovernorData))
        .then(() => script('governor-ocr.js', () => window.GovernorOCR))
    ]);
    const adapter = (name, id = name) => script('import-adapters/' + name + '.js', () => window.ScreenImport.get(id));
    await Promise.all([adapter('overview', 'overview-resources'), adapter('backpack', 'backpack-items'),
      adapter('pets', 'pet-list'), adapter('battle-report'), adapter('bonus-overview'),
      adapter('hero-gear'), adapter('governor', 'governor-profile')]);
    return window.ScreenImport;
  })().catch(error => { engine = null; throw error; });
}

let manifest;
function loadManifest() {
  return manifest ||= fetch(urlOf('import-art.json'))
    .then(response => response.ok ? response.json() : null)
    .then(art => art && art.version ? art : null)
    .catch(() => null);
}

function canvas(width, height) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

function thumbnailOf(bitmap) {
  if (!bitmap) return null;
  const scale = Math.min(1, 96 / bitmap.width, 160 / bitmap.height);
  const c = canvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
  const ctx = c.getContext('2d', { alpha: false });
  ctx.drawImage(bitmap, 0, 0, c.width, c.height);
  return new Promise(resolve => c.toBlob(resolve, 'image/jpeg', 0.72));
}
function png(c) { return new Promise(resolve => c.toBlob(resolve, 'image/png')); }
const BAND = 96, GAP = 32, PER_STRIP = 6;

// On item tiles, the white count has a dark rim over a coloured background.
function keepWhite(ctx, x, y, w, h) {
  const image = ctx.getImageData(x, y, w, h), d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const lo = Math.min(d[i], d[i + 1], d[i + 2]), hi = Math.max(d[i], d[i + 1], d[i + 2]);
    d[i] = d[i + 1] = d[i + 2] = lo > 185 && hi - lo < 60 ? 255 : 0;
  }
  ctx.putImageData(image, x, y);
}

function regionImage(bitmap, strip) {
  const sizes = strip.map(b => {
    const sh = b.h * bitmap.height, sw = b.w * bitmap.width;
    return { sx: b.x * bitmap.width, sy: b.y * bitmap.height, sw, sh, w: Math.max(1, Math.round(sw * BAND / sh)) };
  });
  const c = canvas(Math.max(...sizes.map(s => s.w)) + GAP * 2, strip.length * (BAND + GAP) + GAP);
  const ctx = c.getContext('2d', { willReadFrequently: strip.some(box => box.ink === 'white') });
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  sizes.forEach((s, k) => {
    const top = GAP + k * (BAND + GAP);
    ctx.drawImage(bitmap, s.sx, s.sy, s.sw, s.sh, GAP, top, s.w, BAND);
    if (strip[k].ink === 'white') keepWhite(ctx, GAP, top, s.w, BAND);
  });
  return c;
}

function regionWords(items, scale, count) {
  const bands = Array.from({ length: count }, () => []);
  for (const item of window.OcrText.boxes(items)) {
    const y = item.cy * scale, k = Math.floor((y - GAP / 2) / (BAND + GAP));
    // Do not assign a word in the gaps to either neighbouring region.
    const top = GAP + k * (BAND + GAP);
    if (k >= 0 && k < count && y >= top - 4 && y <= top + BAND + 4) bands[k].push(item);
  }
  for (const band of bands) band.sort((a, b) => a.x - b.x);
  return bands;
}

function dimensions(result, source) {
  if (result.width && result.height) return result;
  if (result.preview) return result.preview;
  if (!source) return { width: 0, height: 0 };
  const scale = Math.min(1, 800 / Math.max(source.width, source.height));
  return { width: Math.max(1, Math.round(source.width * scale)), height: Math.max(1, Math.round(source.height * scale)) };
}

function cut(bitmap, crop, frame) {
  if (crop instanceof Blob) return crop;
  if (!bitmap || !crop || ![crop.x, crop.y, crop.w, crop.h].every(Number.isFinite)) return null;
  const fraction = crop.unit === 'fraction';
  if (!fraction && (!frame.width || !frame.height)) return null;
  const sx = fraction ? bitmap.width : bitmap.width / frame.width;
  const sy = fraction ? bitmap.height : bitmap.height / frame.height;
  const left = Math.max(0, crop.x * sx), top = Math.max(0, crop.y * sy);
  const w = Math.min(bitmap.width, (crop.x + crop.w) * sx) - left;
  const h = Math.min(bitmap.height, (crop.y + crop.h) * sy) - top;
  if (w <= 0 || h <= 0) return null;
  const scale = Math.min(2, 1200 / Math.max(w, h));
  const c = canvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  c.getContext('2d').drawImage(bitmap, left, top, w, h, 0, 0, c.width, c.height);
  return png(c);
}

const ROUTE_FIELDS = ['max', 'min', 'step', 'side', 'sheet', 'group', 'groupLabel', 'cols', 'named', 'piece', 'field', 'quality'];
const MAX_COUNT = 1e15;
function proposalsFor(proposals, bitmap, frame, art) {
  const crops = new Map(), ids = new Set();
  return Promise.all(proposals.filter(p => {
    if (!p.id || ids.has(p.id)) return false;
    ids.add(p.id);
    return true;
  }).map(async p => {
    const unit = p.unit || (/^speedup-/.test(p.id) ? 'minutes' : 'count');
    const n = p.value, step = p.step || 1;
    const min = p.min ?? (p.target === 'pet' ? 1 : 0), max = p.max ?? MAX_COUNT;
    const valid = Number.isFinite(n) && n >= min && n <= max && Math.abs(n - Math.round(n / step) * step) < 1e-8;
    const crop = p.crop;
    const key = crop && (crop instanceof Blob ? crop : `${crop.unit}:${crop.x}:${crop.y}:${crop.w}:${crop.h}`);
    if (key && !crops.has(key)) crops.set(key, cut(bitmap, crop, frame));
    const y = Number.isFinite(p.y) ? p.y : crop && Number.isFinite(crop.y) ? crop.y : Infinity;
    const item = { target: p.target || 'inventory', id: p.id, label: p.label, value: valid ? n : null,
      confidence: valid ? Math.max(0, Math.min(1, Number(p.confidence) || 0)) : 0,
      note: p.note || '', unit, crop: key ? await crops.get(key) : null, y };
    for (const name of ROUTE_FIELDS) if (p[name] !== undefined) item[name] = p[name];
    const icon = art?.assets?.[p.iconId || p.piece || p.id];
    if (typeof icon === 'string' && /^img\/(?:[\w-]+\/)*[\w.-]+$/.test(icon)) item.icon = icon;
    return item;
  })).then(items => items.sort((a, b) => a.y - b.y));
}

export function createImportReader({ onProgress, onMetrics } = {}) {
  let auto, wasm, stripsOnWasm = false, closed = false;
  function client(small) {
    if (closed) throw new Error('Reader closed');
    const options = { onProgress, base: base.href };
    return small ? (wasm ||= window.OcrClient.create({ ...options, backend: 'wasm' })) : (auto ||= window.OcrClient.create(options));
  }

  async function read(blob, { selected } = {}) {
    if (closed) throw new Error('Reader closed');
    const started = performance.now(), timings = {}, reads = { full: 0, regions: 0, wasm: 0, worker: 0 };
    let path = 'full', result, original, thumbnail;
    async function time(name, fn) {
      const start = performance.now();
      try { return await fn(); }
      finally { timings[name] = (timings[name] || 0) + performance.now() - start; }
    }
    async function recognise(kind, image, transfer = false) {
      reads[kind]++;
      try {
        // An unclaimed screen is a successful read, not a GPU failure.
        const response = await time(kind, () => client(kind === 'wasm').read(image, { preview: false, transfer }));
        reads.worker += response.attempts || 1;
        return response;
      } catch (error) {
        error.preview?.close();
        throw error;
      }
    }
    async function recogniseCanvas(kind, c) {
      const input = await createImageBitmap(c);
      let response;
      try { response = await recognise(kind, input, true); }
      finally { input.close(); }
      const frame = dimensions(response, c);
      response.preview?.close();
      return { items: response.items, width: frame.width, height: frame.height };
    }
    async function readFull() {
      if (!original) return recognise('full', blob);
      const { width, height } = dimensions({}, original);
      if (width === original.width && height === original.height) return recognise('full', original);
      const fitted = await time('fit', () => createImageBitmap(original, 0, 0, original.width, original.height, {
        resizeWidth: width, resizeHeight: height, resizeQuality: 'high'
      })).catch(() => null);
      try {
        if (fitted?.width === width && fitted.height === height) return await recognise('full', fitted, true);
        return await recognise('full', original);
      } finally { fitted?.close(); }
    }
    try {
      const decode = time('decode', () => createImageBitmap(blob)).then(bitmap => {
        original = bitmap;
        thumbnail = time('thumbnail', () => thumbnailOf(bitmap)).catch(() => null);
      }, () => { thumbnail = Promise.resolve(null); });
      const [S, art] = await Promise.all([time('load', loadEngine), time('manifest', loadManifest), decode]).catch(async error => {
        await decode;
        throw error;
      });
      if (closed) throw new Error('Reader closed');
      function pixelsAt(w) {
        const h = Math.max(1, Math.round(original.height * w / original.width));
        const c = canvas(w, h), ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(original, 0, 0, w, h);
        return ctx.getImageData(0, 0, w, h);
      }
      const regionReads = new Map();
      // A phone's GPU can return no words for these small strips without an
      // error. Every strip holds counts or levels, so a strip read without a
      // digit is read again on WASM, and later strips go straight to WASM.
      const digit = response => response.items.some(item => /\d/.test(item.text || ''));
      async function readStrips(boxes) {
        const bands = [];
        for (let i = 0; i < boxes.length; i += PER_STRIP) {
          const strip = boxes.slice(i, i + PER_STRIP), c = regionImage(original, strip);
          let response = await recogniseCanvas(stripsOnWasm ? 'wasm' : 'regions', c);
          if (!stripsOnWasm && auto?.backend !== 'wasm' && !digit(response)) {
            stripsOnWasm = true;
            response = await recogniseCanvas('wasm', c);
          }
          bands.push(...regionWords(response.items, c.height / response.height, strip.length));
        }
        return bands;
      }
      const tools = {
        selected, art, bitmap: original,
        pixels: original ? await time('pixels', () => pixelsAt(Math.min(360, original.width, Math.ceil(original.width * 1280 / original.height)))) : null,
        imageData: maxWidth => pixelsAt(Math.min(original.width, maxWidth)),
        readWasm: c => recogniseCanvas('wasm', c),
        readRegions(boxes) {
          const key = boxes.map(({ x, y, w, h, ink }) => `${x}:${y}:${w}:${h}:${ink}`).join('|');
          if (!regionReads.has(key)) regionReads.set(key, readStrips(boxes));
          return regionReads.get(key);
        }
      };
      let claim = tools.pixels && await time('probe', () => S.probe(tools.pixels, tools));
      let page = S.page({ art }), proposals = [];
      if (claim) {
        proposals = await time('adapter', () => claim.adapter.read(page, tools, claim.evidence)) || [];
        if (proposals.some(p => p.value !== null && p.value !== undefined)) path = 'pixels';
        else claim = null;
      }
      if (!claim) {
        let response = await readFull();
        // The same GPU failure on the whole screen leaves no words at all: read it again on WASM.
        if (!response.items.length && auto?.backend !== 'wasm') {
          response.preview?.close();
          stripsOnWasm = true;
          response = await recognise('wasm', original || blob);
        }
        try {
          const frame = dimensions(response, original);
          page = S.page({ items: response.items, width: frame.width, height: frame.height, art });
        } finally { response.preview?.close(); }
        if (closed) throw new Error('Reader closed');
        claim = S.route(page);
        if (!claim) return result = { status: 'unknown', thumbnail: await thumbnail };
        proposals = await time('adapter', () => claim.adapter.read(page, tools)) || [];
      }
      if (closed) throw new Error('Reader closed');
      const { adapter } = claim;
      const items = await time('crops', () => proposalsFor(proposals, original, page, art));
      return result = { status: items.length ? 'review' : 'empty', adapter: adapter.id, sourceType: adapter.sourceType,
        layout: adapter.layout || 'list', proposals: items, thumbnail: await thumbnail };
    } catch (error) {
      if (thumbnail) error.thumbnail = await thumbnail;
      throw error;
    } finally {
      original?.close();
      if (onMetrics) onMetrics({ totalMs: performance.now() - started, timings, reads, route: path,
        status: result?.status || 'failed', adapter: result?.adapter || null });
    }
  }

  return { read, close() { closed = true; auto?.close(); wasm?.close(); } };
}
