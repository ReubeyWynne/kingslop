import data from '../_data/capture-catalogue.json' with { type: 'json' };
import islandData from './island-buffs.json' with { type: 'json' };

const GEAR_IDS = new Set(data.governorGear);
const CHARM_IDS = new Set(data.governorCharms);
const TROOP_TYPES = ['inf', 'cav', 'arc'];
const MAX_BALANCE = 1e15;
const islandAttributes = Object.entries(islandData.attributes);

function integer(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function snapshot(account, family) {
  const section = account?.sections?.[family];
  return Array.isArray(section?.rows) ? section : null;
}

function time(at) {
  return integer(at, -8.64e15, 8.64e15) ? at : null;
}

// Two observations for the same destination in one snapshot leave it ambiguous.
function unique(map, id, value) {
  map.set(id, map.has(id) ? null : value);
}

function propose(rows, kind, id, value, at, label, labelKey, icon) {
  rows.push({ kind, id, value, at, label, ...(labelKey && { labelKey }), ...(icon && { icon }) });
}

/* The city's resources as the game's Overview shows In Stock: what the city owns (its secured part
   included) plus what sits in packs in the backpack, so bread, wood, stone and iron need both
   snapshots; pack-bread ... keeps the packs' part. Gold has no packs. */
const WALLET = { bread: ['Bread', 'town.res.bread'], wood: ['Wood', 'town.res.wood'], stone: ['Stone', 'town.res.stone'], iron: ['Iron', 'town.res.iron'], gold: ['Gold', 'research.gold'] };

function addInventory(rows, section, table = data.items, labels = data.inventory) {
  const balances = new Map();
  const seen = new Set();
  for (const item of section.rows) {
    if (!Number.isSafeInteger(item?.id) || !Object.hasOwn(table, item.id)) continue;
    const [id, factor = 1] = table[item.id];
    const previous = balances.get(id);
    if (previous === null) continue;
    // A malformed or repeated denomination cannot be used to confirm a total.
    const amount = integer(item.count, 0, MAX_BALANCE) ? (previous ?? 0) + item.count * factor : NaN;
    balances.set(id, !seen.has(item.id) && integer(amount, 0, MAX_BALANCE) ? amount : null);
    seen.add(item.id);
  }
  const at = time(section.at);
  for (const [id, amount] of balances) {
    if (amount !== null) propose(rows, 'inventory', id, amount, at, ...labels[id]);
  }
}

function skills(observations, configured, min, max) {
  if (!Array.isArray(observations)) return undefined;
  const levels = new Map();
  for (const skill of observations) {
    const index = max === undefined
      ? configured.findIndex(([id]) => id === skill?.id)
      : configured.indexOf(skill?.id);
    if (index !== -1) unique(levels, index, integer(skill.level, min, max ?? configured[index][1]) ? skill.level : null);
  }
  let patch;
  for (const [index, level] of levels) {
    if (level === null) continue;
    (patch ??= {})[index] = level;
  }
  return patch;
}

function heroPatch(hero, [, , , maxStars, skillIds, hasWidget]) {
  const patch = {};
  if (integer(hero.level, 1, 200)) patch.level = hero.level;
  // Client star is already the ledger ladder index: 6 × stars plus the tier.
  if (integer(hero.stars, 0, maxStars)) patch.stars = hero.stars;
  if (hasWidget && integer(hero.widget, 0, 10)) patch.widget = hero.widget;
  const observed = skills(hero.skills, skillIds, 1, 5);
  if (observed) patch.skills = observed;
  return patch;
}

function masterPatch(master, [, , skillIds]) {
  const patch = {};
  const ladder = data.masterClasses;
  const level = master.level;
  if (integer(level, ladder[0], ladder[ladder.length - 1])) {
    const currentClass = ladder.findLastIndex(affinity => affinity <= level) + 1;
    const gate = currentClass > 1 && ladder[currentClass - 1] === level;
    const ready = gate && master.classLevel === currentClass - 1;
    if (ready || master.classLevel === currentClass || !gate && master.classLevel === undefined) {
      patch.affinity = level;
      patch.ready = ready;
    }
  }
  if (integer(master.research, 0, data.masterResearchMax)) patch.research = master.research;
  const observed = skills(master.skills, skillIds, 0);
  if (observed) patch.skills = observed;
  return patch;
}

function addRoster(rows, section, kind, catalogue, patchFor) {
  const seen = new Map();
  for (const record of section.rows) {
    if (!Number.isSafeInteger(record?.id) || !Object.hasOwn(catalogue, record.id)) continue;
    unique(seen, record.id, record);
  }
  const at = time(section.at);
  for (const [id, record] of seen) {
    if (!record) continue;
    const entry = catalogue[id];
    const patch = patchFor(record, entry);
    if (Object.keys(patch).length) propose(rows, kind, entry[0], patch, at, entry[1]);
  }
}

function gearPatch(piece, epic) {
  const patch = {};
  if (epic) patch.quality = 'epic';
  if (integer(piece.enhancement, 0, epic ? 80 : 200)) {
    patch.level = piece.enhancement;
    // Mythic and red share an item ID. At 100 the ID and enhancement alone do
    // not distinguish an ascended piece from a piece that is ready to ascend.
    if (!epic && patch.level < 100) patch.quality = 'mythic';
    if (!epic && patch.level > 100) patch.quality = 'red';
  }
  const minimum = patch.quality === 'red' ? 10 + Math.floor((patch.level - 100) / 20) : 0;
  if (integer(piece.mastery, minimum, epic ? 0 : 20)) patch.mastery = piece.mastery;
  return patch;
}

function equippedSets(section) {
  const equipped = new Map();
  for (const piece of section.rows) {
    if (!Number.isSafeInteger(piece?.id) || !Object.hasOwn(data.heroGear, piece.id) ||
        !Number.isSafeInteger(piece.heroId) || !Object.hasOwn(data.heroes, piece.heroId)) continue;
    const [slot, type, epic] = data.heroGear[piece.id];
    if (data.heroes[piece.heroId][2] !== type || piece.slot !== undefined && piece.slot !== slot) continue;
    let pieces = equipped.get(piece.heroId);
    if (!pieces) equipped.set(piece.heroId, pieces = new Map());
    unique(pieces, slot, gearPatch(piece, epic));
  }
  const at = time(section.at);
  const choices = { inf: [], cav: [], arc: [] };
  for (const id of [...equipped.keys()].sort((a, b) => a - b)) {
    const [, label, type] = data.heroes[id];
    const rows = [];
    const pieces = equipped.get(id);
    for (const [index, slot] of data.slots.entries()) {
      const patch = pieces.get(index + 1);
      if (!patch || !Object.keys(patch).length) continue;
      propose(rows, 'heroGear', `${type}-${slot}`, patch, at, slot[0].toUpperCase() + slot.slice(1), `gear.${slot}`);
    }
    if (rows.length) choices[type].push({ id, label, rows });
  }
  return TROOP_TYPES.filter(type => choices[type].length).map(type => ({ type, choices: choices[type] }));
}

function encodedLevel(id, part, width, encodings) {
  if (!Number.isSafeInteger(id)) return undefined;
  const base = 10 ** width;
  const multiplier = id >= base * 10 ? 10 : 1;
  const position = Math.floor(id / (base * multiplier));
  const remainder = id % (base * multiplier);
  if (position !== part || !encodings.has(base * multiplier + remainder)) return undefined;
  return Math.floor(remainder / multiplier);
}

function addGovernor(rows, section) {
  const slots = new Map();
  for (const piece of section.rows) {
    if (integer(piece?.slot, 1, data.governorPieces.length)) unique(slots, piece.slot, piece);
  }
  const at = time(section.at);
  for (const [slot, piece] of slots) {
    if (!piece) continue;
    const [id, label, labelKey, charmFamily] = data.governorPieces[slot - 1];
    const level = encodedLevel(piece.id, slot, 3, GEAR_IDS);
    if (level !== undefined) propose(rows, 'governorGear', id, level, at, label, labelKey);
    if (!Array.isArray(piece.charms)) continue;
    const charms = new Map();
    for (const charm of piece.charms) {
      if (integer(charm?.slot, 1, 3)) unique(charms, charm.slot, encodedLevel(charm.id, charmFamily, 2, CHARM_IDS));
    }
    for (const [position, charm] of charms) {
      if (charm != null) propose(rows, 'governorCharms', `${id}-${position}`, charm, at, `${label} · Charm ${position}`);
    }
  }
}

function addResearch(rows, section, prefix) {
  const levels = new Map();
  for (const tech of section.rows) {
    if (!Number.isSafeInteger(tech?.id)) continue;
    const id = prefix + tech.id;
    if (!Object.hasOwn(data.research, id)) continue;
    unique(levels, id, integer(tech.level, 0, data.research[id][1]) ? tech.level : null);
  }
  const at = time(section.at);
  for (const [id, level] of levels) {
    if (level !== null) propose(rows, 'research', id, level, at, data.research[id][0]);
  }
}

function addIslandBuffs(rows, section) {
  if (!Array.isArray(section?.buildings) || !section.buildings.length) return;
  // The client starts with no owned skins if the full snapshot omits the list.
  const ownedSkins = section.ownedSkins ?? [];
  if (!Array.isArray(ownedSkins)) return;
  const placed = new Map(), totals = {};
  // An unrecognised contributor can affect any stat, so partial totals are not proposals.
  for (const building of section.buildings) {
    const id = building?.id;
    if (!Number.isSafeInteger(id) || !Object.hasOwn(islandData.buildings, id)) return;
    const rule = islandData.buildings[id];
    if (!rule.length) continue;
    const level = building.level;
    if (!Number.isSafeInteger(level) || !Object.hasOwn(rule[1], level)) return;
    if (!placed.has(id)) placed.set(id, []);
    placed.get(id).push(level);
  }
  const add = effects => {
    for (let i = 0; i < effects.length; i += 2) {
      const key = effects[i];
      totals[key] = (totals[key] ?? 0) + effects[i + 1];
    }
  };
  // GardenHelper.GetEffectiveBuildings takes the highest placed levels within each ID's effect cap.
  for (const [id, levels] of placed) {
    const [cap, effects] = islandData.buildings[id];
    levels.sort((a, b) => b - a);
    for (let i = 0; i < Math.min(cap, levels.length); i++) add(effects[levels[i]]);
  }
  const seen = new Set();
  // GetTotalBuff adds owned scene skins, including ones that are not equipped.
  for (const skin of ownedSkins) {
    const id = skin?.id;
    if (!Number.isSafeInteger(id) || !Object.hasOwn(islandData.skins, id) || seen.has(id)) return;
    seen.add(id);
    const effects = islandData.skins[id];
    if (!Object.keys(effects).length) continue;
    if (!Number.isSafeInteger(skin.level) || !Object.hasOwn(effects, skin.level)) return;
    add(effects[skin.level]);
  }
  const at = time(section.at);
  for (const [id, label] of islandAttributes) {
    propose(rows, 'islandBuffs', id, (totals[id] ?? 0) / islandData.scale, at, ...label);
  }
}

export function projectCapture(account) {
  const rows = [];
  const backpack = snapshot(account, 'backpack');
  const resources = snapshot(account, 'resources');
  const heroes = snapshot(account, 'heroes');
  const masters = snapshot(account, 'masters');
  const heroGear = snapshot(account, 'heroGear');
  const governor = snapshot(account, 'governor');
  const academy = snapshot(account, 'academy');
  const warAcademy = snapshot(account, 'warAcademy');
  if (backpack) addInventory(rows, backpack);
  if (resources) {
    const city = [];
    addInventory(city, resources, data.wallet, WALLET);
    for (const row of city) {
      if (row.id === 'gold') { rows.push(row); continue; }
      if (!backpack) continue;
      const pack = rows.find((r) => r.kind === 'inventory' && r.id === 'pack-' + row.id);
      const total = row.value + (pack ? pack.value : 0);
      if (integer(total, 0, MAX_BALANCE)) rows.push({ ...row, value: total, at: time(Math.max(resources.at ?? 0, backpack.at ?? 0)) ?? row.at });
    }
  }
  if (heroes) addRoster(rows, heroes, 'heroes', data.heroes, heroPatch);
  if (masters) addRoster(rows, masters, 'masters', data.masters, masterPatch);
  if (governor) addGovernor(rows, governor);
  if (academy) addResearch(rows, academy, 'a');
  if (warAcademy) addResearch(rows, warAcademy, 'w');
  addIslandBuffs(rows, account?.sections?.island);
  return { rows, gearSets: heroGear ? equippedSets(heroGear) : [] };
}
