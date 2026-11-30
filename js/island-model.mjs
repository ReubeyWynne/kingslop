/* The island plan: integer rows and columns on a square grid, pieces on one layer and
   surfaces (paths, water) on the layer beneath. Pure: no DOM, no storage, no drawing.
   Gestures group edits into one undo step. */

const MAX_PLAN_ROWS = 10000;
const SLUG = /^[a-z0-9_][a-z0-9_-]{0,95}$/i;
const REASON = /^[a-z][a-z-]{0,47}$/;
const ZERO_FACING = [0], LEGACY_FACINGS = [0, 1];
const nonnegative = n => Number.isSafeInteger(n) && n >= 0;
const optionalNumber = n => n == null || nonnegative(n);

function facings(d) {
  if (Array.isArray(d.facings) && d.facings.length) return d.facings;
  return d.w === d.h ? ZERO_FACING : LEGACY_FACINGS;
}

function footprint(d, facing) {
  const allowed = facings(d), effective = facing ?? allowed[0];
  if (!allowed.includes(effective)) return null;
  if (d.facingSizes?.[effective]) return d.facingSizes[effective];
  if (!d.facings && effective === 1) return [d.h, d.w];
  return [d.w, d.h];
}

function usableSize(w, h, n) {
  return Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= n && h <= n;
}

function validSlot(slot, layer, v) {
  if (!Array.isArray(slot) || slot.length < 2 || slot.length > (v === 2 ? 4 : layer === 'piece' ? 3 : 2)) return false;
  if (!Number.isSafeInteger(slot[0]) || typeof slot[1] !== 'string' || !SLUG.test(slot[1])) return false;
  return v === 2 ? optionalNumber(slot[2]) && optionalNumber(slot[3]) :
    slot[2] == null || slot[2] === 0 || slot[2] === 1 || typeof slot[2] === 'boolean';
}

function validUnmapped(row) {
  if (!row || typeof row !== 'object' || (row.reason !== undefined &&
      (typeof row.reason !== 'string' || !REASON.test(row.reason)))) return false;
  if ('slot' in row) {
    return (row.layer === 'piece' || row.layer === 'surface') && (row.v === 1 || row.v === 2) &&
      validSlot(row.slot, row.layer, row.v);
  }
  return Number.isSafeInteger(row.id) && row.id > 0 && Number.isSafeInteger(row.x) && Number.isSafeInteger(row.y) &&
    (row.level === undefined || nonnegative(row.level)) && (row.facing === undefined || nonnegative(row.facing));
}

function validRows(rows, check) {
  if (!Array.isArray(rows) || rows.length > MAX_PLAN_ROWS) return false;
  for (const row of rows) if (!check(row)) return false;
  return true;
}

function copyUnmapped(row) {
  const copy = 'slot' in row ? { slot: row.slot.slice(), layer: row.layer, v: row.v } :
    { id: row.id, x: row.x, y: row.y,
      ...(row.level === undefined ? {} : { level: row.level }),
      ...(row.facing === undefined ? {} : { facing: row.facing }) };
  if (row.reason !== undefined) copy.reason = row.reason;
  return copy;
}

function create(catalogue, size, origin = 45) {
  const N = size || 60;
  const bySlug = new Map(catalogue.map(p => [p.slug, p]));
  const pieces = new Map();
  const surfaces = new Map(); // row * N + col -> slug, for palette lookups
  const surfaceStates = new Map();
  const occ = new Int32Array(N * N).fill(-1);
  const protectedCells = new Uint8Array(N * N);
  const tally = new Map();
  const undo = [], redo = [];
  let nextId = 1, revision = 0, open = null;
  let unmapped = Object.freeze([]);

  function def(slug) { return bySlug.get(slug); }
  function isSurface(slug) { return def(slug)?.kind === 'surface'; }
  function inside(r, c) { return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && c >= 0 && r < N && c < N; }
  function full() { return pieces.size + surfaces.size + unmapped.length >= MAX_PLAN_ROWS; }
  function inBoard(cell) { return cell >= 0 && cell < N * N; }
  function defaultLevel(d) { return d.levelData?.[0]?.level ?? null; }
  function bump(slug, k) { const n = count(slug) + k; if (n) tally.set(slug, n); else tally.delete(slug); }
  // Infinity means that the catalogue sets no placement limit.
  function room(slug) { const limit = def(slug)?.limit; return limit ? limit - count(slug) : Infinity; }
  function mark(p, id) {
    for (let r = p.r; r < p.r + p.h; r++) for (let c = p.c; c < p.c + p.w; c++) occ[r * N + c] = id;
  }
  function setSurface(cell, state) {
    const was = surfaces.get(cell);
    if (was !== state.slug) {
      if (was) bump(was, -1);
      bump(state.slug, 1);
      surfaces.set(cell, state.slug);
    }
    surfaceStates.set(cell, Object.freeze(state));
  }
  function insertPiece(p) { pieces.set(p.id, p); mark(p, p.id); bump(p.slug, 1); }

  function footprintInside(w, h, r, c) { return inside(r, c) && r + h <= N && c + w <= N; }
  function cellsFree(w, h, r, c, ignore) {
    for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) {
      const cell = y * N + x, hit = occ[cell];
      if (hit >= 0 ? hit !== ignore : protectedCells[cell]) return false;
    }
    return true;
  }
  function fits(w, h, r, c, ignore) {
    return usableSize(w, h, N) && footprintInside(w, h, r, c) && cellsFree(w, h, r, c, ignore);
  }
  // Try the centred footprint first, then one that still covers the requested cell.
  function anchorFor(w, h, r, c, ignore) {
    if (!usableSize(w, h, N) || !inside(r, c)) return null;
    const r0 = r - Math.floor(h / 2), c0 = c - Math.floor(w / 2);
    let best = null, bestD = Infinity;
    for (let dr = 0; dr < h; dr++) for (let dc = 0; dc < w; dc++) {
      const ar = r - dr, ac = c - dc, dist = Math.abs(ar - r0) + Math.abs(ac - c0);
      if (dist >= bestD || !fits(w, h, ar, ac, ignore)) continue;
      if (dist === 0) return { r: ar, c: ac };
      bestD = dist; best = { r: ar, c: ac };
    }
    return best;
  }

  function resetLayout() {
    pieces.clear(); surfaces.clear(); surfaceStates.clear(); tally.clear(); occ.fill(-1);
  }
  function snapshot() {
    return { pieces: Array.from(pieces.values(), p => ({ ...p })), surfaces: new Map(surfaceStates), nextId, revision };
  }
  function restore(s) {
    resetLayout();
    s.surfaces.forEach((state, cell) => setSurface(cell, state));
    s.pieces.forEach(insertPiece);
    nextId = s.nextId; revision = s.revision;
    // The unresolved observations and their protected anchors never change during an edit.
  }
  // One gesture, one undo step. Nested edits join the open step.
  function begin() { if (!open) open = snapshot(); }
  function end() {
    if (!open) return false;
    const before = open;
    open = null;
    if (revision === before.revision) return false;
    undo.push(before); if (undo.length > 200) undo.shift();
    redo.length = 0;
    return true;
  }
  function cancel() { if (open) { restore(open); open = null; } }
  function edit(fn) {
    if (open) return fn();
    begin();
    try { const out = fn(); end(); return out; }
    catch (err) { cancel(); throw err; }
  }

  function placeAt(slug, r, c, w, h, facing, level) {
    if (full() || room(slug) <= 0 || !fits(w, h, r, c, -1)) return null;
    const p = { id: nextId++, slug, r, c, w, h, facing, level };
    insertPiece(p); revision++;
    return p;
  }
  function place(slug, r, c, w, h, options) {
    const d = def(slug);
    if (!d || d.kind === 'surface') return null;
    const level = options?.level === undefined ? defaultLevel(d) : options.level;
    let facing = options?.facing, dims;
    if (!optionalNumber(level) || !optionalNumber(facing)) return null;
    if (facing === undefined) {
      for (const f of facings(d)) {
        const size = footprint(d, f);
        if ((w === undefined || w === size[0]) && (h === undefined || h === size[1])) {
          facing = f; dims = size; break;
        }
      }
    } else dims = footprint(d, facing);
    if (!dims || (w !== undefined && w !== dims[0]) || (h !== undefined && h !== dims[1])) return null;
    return placeAt(slug, r, c, dims[0], dims[1], facing, level);
  }
  function removePiece(id) {
    const p = pieces.get(id);
    if (!p) return false;
    mark(p, -1); pieces.delete(id); bump(p.slug, -1); revision++;
    return true;
  }
  function movePiece(id, r, c) {
    const p = pieces.get(id);
    if (!p || !fits(p.w, p.h, r, c, id)) return false;
    if (p.r !== r || p.c !== c) {
      mark(p, -1); p.r = r; p.c = c; mark(p, id); revision++;
    }
    return true;
  }
  function canTurn(id) {
    const p = pieces.get(id);
    return !!p && facings(def(p.slug)).length > 1;
  }
  function turnPiece(id) {
    if (!canTurn(id)) return false;
    const p = pieces.get(id), d = def(p.slug), allowed = facings(d);
    const i = allowed.indexOf(p.facing ?? allowed[0]);
    const facing = allowed[(i + 1) % allowed.length], [w, h] = footprint(d, facing);
    if (!fits(w, h, p.r, p.c, id)) return false;
    mark(p, -1); Object.assign(p, { w, h, facing }); mark(p, id); revision++;
    return true;
  }
  function paint(slug, r, c, options) {
    if (!inside(r, c) || protectedCells[r * N + c]) return false;
    const d = def(slug);
    if (!d) return false;
    const cell = r * N + c, prev = surfaceStates.get(cell), same = prev?.slug === slug;
    const facing = options?.facing === undefined ? (same ? prev.facing : facings(d)[0]) : options.facing;
    const level = options?.level === undefined ? (same ? prev.level : defaultLevel(d)) : options.level;
    if (same && facing === prev.facing && level === prev.level) return false;
    if (!optionalNumber(level) || !optionalNumber(facing)) return false;
    const dims = footprint(d, facing);
    if (dims?.[0] !== 1 || dims[1] !== 1) return false;
    if (d.kind !== 'surface') return !!placeAt(slug, r, c, 1, 1, facing, level);
    if ((!prev && full()) || (!same && room(slug) <= 0)) return false;
    setSurface(cell, { slug, facing, level }); revision++;
    return true;
  }
  // Clearing a cell takes the piece on it first, then the surface underneath it.
  function clear(r, c) {
    if (!inside(r, c)) return false;
    const cell = r * N + c, hit = occ[cell];
    if (hit !== -1) return removePiece(hit);
    const was = surfaces.get(cell);
    if (!was) return false;
    surfaces.delete(cell); surfaceStates.delete(cell); bump(was, -1); revision++;
    return true;
  }

  function counts() { return Object.fromEntries(tally); }
  function count(slug) { return tally.get(slug) || 0; }
  // Only a loaded plan can exceed a placement limit.
  function over() {
    const out = {};
    for (const [slug, n] of tally) if (room(slug) < 0) out[slug] = [n, def(slug).limit];
    return out;
  }

  function toJSON() {
    return {
      v: 2,
      pieces: Array.from(pieces.values(), p => [p.r * N + p.c, p.slug, p.facing, p.level]),
      surfaces: Array.from(surfaceStates, ([cell, s]) => [cell, s.slug, s.level, s.facing]),
      unmapped: unmapped.map(copyUnmapped)
    };
  }
  function legacyFacing(d, turned) {
    const w = turned ? d.h : d.w, h = turned ? d.w : d.h;
    return facings(d).find(f => {
      const dims = footprint(d, f);
      return dims[0] === w && dims[1] === h;
    });
  }
  function loadSlot(slot, layer, v) {
    const [cell, slug] = slot, d = def(slug), surface = layer === 'surface';
    if (!d) return 'unknown-piece';
    if (surface !== isSurface(slug)) return 'wrong-layer';
    if (!inBoard(cell)) return 'outside-board';
    const facing = v === 2 ? slot[surface ? 3 : 2] ?? null : legacyFacing(d, !surface && !!slot[2]);
    const level = v === 2 ? slot[surface ? 2 : 3] ?? null : null;
    const dims = facing === undefined ? null : footprint(d, facing);
    if (!dims) return 'unsupported-facing';
    const [w, h] = dims, r = Math.floor(cell / N), c = cell % N;
    if (!usableSize(w, h, N) || (surface && (w !== 1 || h !== 1))) return 'unsupported-footprint';
    if (!footprintInside(w, h, r, c)) return 'outside-board';
    if (surface) {
      if (surfaces.has(cell)) return 'duplicate-surface';
      setSurface(cell, { slug, facing, level });
    } else {
      if (!cellsFree(w, h, r, c, -1)) return 'overlap';
      insertPiece({ id: nextId++, slug, r, c, w, h, facing, level });
    }
    return null;
  }
  function marker(row) {
    const copy = copyUnmapped(row);
    let cell = null;
    if (copy.slot) {
      Object.freeze(copy.slot);
      if (inBoard(copy.slot[0])) cell = copy.slot[0];
    } else {
      const r = copy.y - origin, c = copy.x - origin;
      if (inside(r, c)) cell = r * N + c;
    }
    if (cell !== null) protectedCells[cell] = 1;
    copy.cell = cell;
    return Object.freeze(copy);
  }
  // Validate before replacing a plan. Preserve unreadable placements without guessing their geometry.
  function load(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return -1;
    if (data.pieces === undefined && data.surfaces === undefined) return -1;
    const { v = 1, pieces: pieceRows = [], surfaces: surfaceRows = [], unmapped: unresolved = [] } = data;
    if ((v !== 1 && v !== 2) ||
        !validRows(pieceRows, row => validSlot(row, 'piece', v)) ||
        !validRows(surfaceRows, row => validSlot(row, 'surface', v)) ||
        !validRows(unresolved, validUnmapped) ||
        pieceRows.length + surfaceRows.length + unresolved.length > MAX_PLAN_ROWS) return -1;
    resetLayout(); protectedCells.fill(0);
    nextId = 1; revision = 0; open = null; undo.length = 0; redo.length = 0;
    const issues = [];
    for (const row of surfaceRows) {
      const reason = loadSlot(row, 'surface', v);
      if (reason) issues.push({ slot: row, layer: 'surface', v, reason });
    }
    for (const row of pieceRows) {
      const reason = loadSlot(row, 'piece', v);
      if (reason) issues.push({ slot: row, layer: 'piece', v, reason });
    }
    for (let i = 0; i < issues.length; i++) issues[i] = marker(issues[i]);
    for (const row of unresolved) issues.push(marker(row));
    unmapped = Object.freeze(issues);
    return unmapped.length;
  }

  return {
    size: N, def, isSurface, inside, canTurn,
    pieces, surfaces,
    get unmapped() { return unmapped; },
    surfaceDetails: cell => surfaceStates.get(cell) ?? null,
    pieceAt: (r, c) => inside(r, c) ? pieces.get(occ[r * N + c]) ?? null : null,
    fits, anchorFor, begin, end, cancel, edit, place,
    remove: removePiece, move: movePiece, turn: turnPiece, paint, clear,
    undo() { if (open || !undo.length) return false; redo.push(snapshot()); restore(undo.pop()); return true; },
    redo() { if (open || !redo.length) return false; undo.push(snapshot()); restore(redo.pop()); return true; },
    get canUndo() { return undo.length > 0; },
    get canRedo() { return redo.length > 0; },
    counts, count, room, over, toJSON, load
  };
}

// The exports as one object: the default export, what the page's classic scripts read as
// window.IslandModel and what require() returns to the CommonJS checks.
const api = { create: create };
export { create, MAX_PLAN_ROWS };
export { api as default, api as 'module.exports' };
