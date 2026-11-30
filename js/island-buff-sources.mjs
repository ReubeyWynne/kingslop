import data from './island-buffs.json' with { type: 'json' };

// Match GardenHelper's cap per building ID and its inclusion of unequipped owned skins.
// Unknown contributors make the totals incomplete, so do not publish a partial total.
export function islandBuffSources(section) {
  if (!Array.isArray(section?.buildings) || !section.buildings.length) return null;
  const ownedSkins = section.ownedSkins ?? [];
  if (!Array.isArray(ownedSkins)) return null;
  const placed = new Map(), sources = new Map();
  for (const building of section.buildings) {
    const { id, level } = building || {};
    if (!Number.isSafeInteger(id) || !Object.hasOwn(data.buildings, id)) return null;
    const rule = data.buildings[id];
    if (!rule.length) continue;
    if (!Number.isSafeInteger(level) || !Object.hasOwn(rule[1], level)) return null;
    if (!placed.has(id)) placed.set(id, []);
    placed.get(id).push(level);
  }
  function add(kind, id, level, effects) {
    for (let i = 0; i < effects.length; i += 2) {
      const stat = effects[i], points = effects[i + 1];
      if (!sources.has(stat)) sources.set(stat, { points: 0, contributors: [] });
      const row = sources.get(stat);
      row.points += points;
      row.contributors.push({ kind, id, level, points });
    }
  }
  for (const [id, levels] of placed) {
    const [cap, effects] = data.buildings[id];
    levels.sort((a, b) => b - a);
    for (let i = 0; i < Math.min(cap, levels.length); i++) add('building', id, levels[i], effects[levels[i]]);
  }
  const seen = new Set();
  for (const skin of ownedSkins) {
    const { id, level } = skin || {};
    if (!Number.isSafeInteger(id) || !Object.hasOwn(data.skins, id) || seen.has(id)) return null;
    seen.add(id);
    const effects = data.skins[id];
    if (!Object.keys(effects).length) continue;
    if (!Number.isSafeInteger(level) || !Object.hasOwn(effects, level)) return null;
    add('skin', id, level, effects[level]);
  }
  return sources;
}
