import { tiles, neighbours, families, pieces, pictures } from './island-art-data.mjs';

// Resolve ordered rules once; drawing never allocates a mask or frame array.
const rulesByMask = Object.fromEntries(Object.entries(families).map(([family, rules]) => [family,
  Array.from({ length: 256 }, (_, mask) => rules.find(([required, empty]) =>
    (mask & required) === required && !(mask & empty))?.[2])
]));

export function tileFrames(family, mask, cell = 0) {
  const variants = rulesByMask[family]?.[mask];
  if (!variants) return undefined;
  return variants[(Math.imul(cell + 1, 0x9e3779b1) >>> 0) % variants.length];
}

export function connectedMask(model, r, c, tile, reflectDepth = false) {
  let mask = 0;
  for (let i = 0; i < neighbours.length; i++) {
    const [bit, dr, dc] = neighbours[i];
    const rr = r + (reflectDepth ? -dc : dr), cc = c + (reflectDepth ? -dr : dc);
    if (!model.inside(rr, cc)) continue;
    const slug = tile.kind === 'surface' ? model.surfaces.get(rr * model.size + cc) : model.pieceAt(rr, cc)?.slug;
    if (!slug) continue;
    const item = model.def(slug);
    // Same family and group connect. Large buildings have specific ports that are not drawn here.
    if (item?.w === 1 && item.h === 1 && item.tileType === tile.tileType && item.tileGroup === tile.tileGroup) mask |= bit;
  }
  return mask;
}

export function pieceFrame(def, level, facing) {
  const levels = def.levelData;
  if (level != null && levels) for (let i = 0; i < levels.length; i++) {
    if (levels[i].level !== level) continue;
    const frames = pictures[levels[i].model] ?? pictures[levels[i].iconKey];
    if (frames) return frames[facing] ?? frames.base;
    break;
  }
  // Catalogue icons and base sprites are not evidence of a different pose or upgrade.
  return pieces[def.id];
}

export function islandArt(base, invalidate) {
  const resources = new Map();
  let alive = true;
  function image(filename) {
    if (!resources.has(filename)) {
      resources.set(filename, null);
      const im = new Image();
      im.decoding = 'async';
      im.onload = () => {
        if (!alive) return;
        resources.set(filename, im);
        invalidate();
      };
      im.src = base + filename;
    }
    return resources.get(filename);
  }
  return {
    image,
    tile: index => tiles[index],
    destroy() { alive = false; resources.clear(); }
  };
}
