import { create, MAX_PLAN_ROWS } from './island-model.mjs';

const MAX_WAREHOUSE_ROWS = 4096;
const MAX_CLEARING_ROWS = 3600;
const MAX_SKIN_ROWS = 256;
const record = o => o !== null && typeof o === 'object' && !Array.isArray(o);
const nonnegative = n => Number.isSafeInteger(n) && n >= 0;
const positive = n => nonnegative(n) && n > 0;
const optional = n => n === undefined || nonnegative(n);

function rows(value, limit, check) {
  if (!Array.isArray(value) || value.length > limit) return false;
  for (const row of value) if (!record(row) || !check(row)) return false;
  return true;
}

function placement({ id, x, y, level, facing }, reason) {
  return {
    id, x, y,
    ...(level === undefined ? {} : { level }),
    ...(facing === undefined ? {} : { facing }),
    reason
  };
}

// Project a portable Island section without storage, account fields or a player ledger.
// A well-formed empty or unmapped-only plan can be inspected, but is not playable.
export function projectIsland(section, catalogue) {
  if (!record(section) || !record(catalogue)) return null;
  const { at, buildings, warehouse, clearing, cleared, skins, ownedSkins } = section;
  const { size, origin, pieces } = catalogue;
  if (!positive(size) || size > 256 || !Number.isSafeInteger(origin) ||
      !Number.isSafeInteger(origin + size - 1) || !Array.isArray(pieces)) return null;
  if ((at !== null && !nonnegative(at)) ||
      !rows(buildings, MAX_PLAN_ROWS, b => positive(b.id) && Number.isSafeInteger(b.x) &&
        Number.isSafeInteger(b.y) && optional(b.level) && optional(b.facing)) ||
      !rows(warehouse, MAX_WAREHOUSE_ROWS, b => positive(b.id) && nonnegative(b.count) && optional(b.level)) ||
      (clearing !== undefined && !rows(clearing, MAX_CLEARING_ROWS, c => positive(c.id) && nonnegative(c.value))) ||
      (cleared !== undefined && typeof cleared !== 'boolean') ||
      (skins !== undefined && !rows(skins, MAX_SKIN_ROWS, s => positive(s.scene) && nonnegative(s.id))) ||
      (ownedSkins !== undefined && !rows(ownedSkins, MAX_SKIN_ROWS, s => positive(s.id) && optional(s.level)))) return null;

  const byId = new Map(pieces.map(d => [d.id, d]));
  const model = create(pieces, size, origin);
  const draft = { v: 2, pieces: [], surfaces: [], unmapped: [] };
  for (const b of buildings) {
    const d = byId.get(b.id), r = b.y - origin, c = b.x - origin;
    if (!model.inside(r, c)) draft.unmapped.push(placement(b, 'outside-board'));
    else if (!d) draft.unmapped.push(placement(b, 'unknown-piece'));
    // Primary templates match the editor slots without a transpose, reflection or anchor shift.
    else if (d.kind === 'surface') draft.surfaces.push([r * size + c, d.slug, b.level ?? null, b.facing ?? null]);
    else draft.pieces.push([r * size + c, d.slug, b.facing ?? null, b.level ?? null]);
  }
  if (model.load(draft) === -1) return null;
  const plan = model.toJSON();
  for (let i = 0; i < plan.unmapped.length; i++) {
    const { slot, layer, reason } = plan.unmapped[i];
    if (!slot) continue;
    // Convert a rejected known slot back to its game observation, which is reversible here.
    const [cell, slug, a, b] = slot, surface = layer === 'surface';
    plan.unmapped[i] = placement({
      id: model.def(slug).id, x: origin + cell % size, y: origin + Math.floor(cell / size),
      level: (surface ? a : b) ?? undefined, facing: (surface ? b : a) ?? undefined
    }, reason);
  }
  return {
    plan, at,
    buildings: buildings.map(({ id, x, y, level, facing }) => ({
      id, x, y, ...(level === undefined ? {} : { level }), ...(facing === undefined ? {} : { facing })
    })),
    ...(ownedSkins === undefined ? {} : { ownedSkins: ownedSkins.map(({ id, level }) => level === undefined ? { id } : { id, level }) }),
    warehouse: warehouse.map(({ id, level, count }) => level === undefined ? { id, count } : { id, level, count }),
    ...(clearing === undefined ? {} : { clearing: clearing.map(({ id, value }) => ({ id, value })) }),
    ...(cleared === undefined ? {} : { cleared }),
    ...(skins === undefined ? {} : { skins: skins.map(({ scene, id }) => ({ scene, id })) }),
    counts: {
      placements: buildings.length, pieces: plan.pieces.length, surfaces: plan.surfaces.length,
      unmapped: plan.unmapped.length, warehouse: warehouse.length
    }
  };
}
