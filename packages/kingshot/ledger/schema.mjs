// This literal is part of the snapshot's migration marker, not a storage lookup.
const LEGACY = 'bh:hero-gear:v1';
const ITEMS = { xp: 'hero-gear-xp', hammers: 'forgehammer', mythic: 'spare-mythic-gear', mithril: 'mithril' };
const PREFS = ['included', 'weights', 'profile', 'reforge', 'hammerReforge', 'troop', 'mode', 'view', 'selected', 'goal', 'target', 'targetMastery'];
const TYPES = ['inf', 'cav', 'arc'], STATS = ['attack', 'lethality', 'defense', 'health'];
// The Bonus Overview also has a Squads' row that adds to every troop type.
const OVERVIEW_ROWS = ['squads'].concat(TYPES);
const PIECES = ['inf', 'cav', 'arc'].flatMap(function (troop) { return ['helm', 'gloves', 'chest', 'boots'].map(function (slot) { return troop + '-' + slot; }); });
// Governor equipment is tracked by level index: 0 is not crafted (or no charm), then one step per tier star or charm level.
const GOVERNOR = {
  gear: { section: 'governorGear', field: 'pieces', max: 58, ids: ['inf', 'cav', 'arc'].flatMap(function (troop) { return [troop + '-1', troop + '-2']; }) },
  charms: { section: 'governorCharms', field: 'slots', max: 22, ids: ['inf', 'cav', 'arc'].flatMap(function (troop) { return ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3'].map(function (slot) { return troop + '-' + slot; }); }) }
};
// Heroes you own: level, star index (6 × stars + tier, as in _data/heroes.json), widget level and Expedition skill levels.
// Unread fields stay null. Per-hero shards are ordinary inventory balances keyed hero-shards-{hero}.
const HERO = { fields: ['level', 'stars', 'widget', 'skills'], level: 200, stars: 30, widget: 10, skill: 5, skills: 3 };
/* Masters you have unlocked: affinity level (0–100), whether the affinity bar is full and the
   next class waits on emblems (only at levels 9, 19 … 99), and the four skill levels (0 for not
   learned yet; null for unread). Per-master emblems are inventory balances keyed
   master-emblems-{master}; general-master-emblem is the wildcard any master can use. `research`
   is the Special Research level (0–1000, open from Kindred Soul); it is optional, and a record
   without it has not had it read. */
const MASTER = { fields: ['affinity', 'ready', 'skills', 'research'], optional: ['research'], affinity: 100, skill: 20, skills: 4, research: 1000 };
/* Pets you have tamed: level (1–100, null for unread) and whether the Advance at that level is done
   (only at levels 10, 20 … 100, where the level cap breaks). The skill level is the number of Advances. */
const PET = { fields: ['level', 'advanced'], level: 100 };
/* Pet refinement: each pet's six slots, rolled with Taming Marks from pet level 10, as the
   Refine screen shows them: the percentage alone, or [percentage, cap] when the cap after the
   slash was read too (the cap names the slot's band). A slot not read is absent. */
const REFINE = ['inf-lethality', 'inf-health', 'cav-lethality', 'cav-health', 'arc-lethality', 'arc-health'];
function refineValue(value) { return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 && Math.abs(Math.round(value * 100) - value * 100) < 1e-6; }
function refineSlot(value) { return refineValue(value) || Array.isArray(value) && value.length === 2 && refineValue(value[0]) && refineValue(value[1]) && value[1] > 0 && value[0] <= value[1]; }
function refineRecord(value) { return object(value) && Object.keys(value).length > 0 && Object.keys(value).every(function (key) { return REFINE.includes(key) && refineSlot(value[key]); }); }
/* KvK priorities: a tier for each hero, master and pet, keyed kind:id. 1 Lead, 2 Keep up,
   3 Spare, 0 Skip; an absent key is Keep up. */
const KVK_TIER = /^(?:hero|master|pet):[a-z][a-z0-9-]{0,39}$/;
/* Research: each Academy (a…) or War Academy (w…) research's level, keyed as in
   _data/research.json, 0 for not started; an absent key is unread. `speed` is the research speed
   (%) the game shows, absent until given. */
const RESEARCH = { level: 100 };
/* Mystic Trial: each room's best cleared stage, as the game's stage id (room × 10000 + n,
   room 1 Coliseum … 6 Radiant Spire), 0 for none cleared; an absent room is unread. */
const MYSTIC_ROOMS = ['coliseum', 'forest', 'crystal', 'nexus', 'molten', 'spire'];
function mysticKey(value) { return MYSTIC_ROOMS.includes(value); }
function mysticStage(value) { return Number.isSafeInteger(value) && value >= 0 && value <= 99999; }
function researchKey(value) { return typeof value === 'string' && /^[aw][0-9]{4,6}$/.test(value); }
function islandBuffKey(value) { return typeof value === 'string' && /^[0-9]{5}$/.test(value); }
const GOVERNOR_PREFS = { goal: ['stats', 'score'], focus: ['all', 'inf', 'cav', 'arc'], profile: ['bear', 'growth', 'combat', 'gen4', 'garrison', 'equal', 'custom', 'score', 'even', 'defence'], weights: /^(?:10|\d(?:\.\d)?):(?:10|\d(?:\.\d)?):(?:10|\d(?:\.\d)?)$/, gearTarget: 58, charmTarget: 22, goals: /^[0-9a-zA-Z.]{24}$/, budget: ['1', '1.5', '2', '3', '5'] };
// Training facts: the Bonus Overview training speed (%) without temporary buffs, troops per batch in one camp, and the highest tier each camp trains.
const TRAINING = ['speed', 'capacity', 'inf', 'cav', 'arc'];
/* Training plans: the capacity buff, the castle position you hold (Noble Advisor or Chief
   Minister, never both), whether your kingdom holds the High King, and whether your king uses
   Mobilize on event days. Each is absent when off. */
const TRAINING_PLANS = { buff: [true], position: ['advisor', 'minister'], highKing: [true], mobilize: [true] };
const PRIORITY_ROLES = ['lead', 'joiner', 'farm'];
/* The KvK planner's account settings, each absent until the player changes it from what the save
   suggests: the roles they play, a focus (more Bear, as the save reads, or back towards PvP), how
   spending will change, and how many Bear rallies they split their troops over. */
const KVK_PLAN = { roles: ['bear', 'rally', 'garrison', 'joiner'], focus: ['bear', 'save', 'pvp'], spending: ['less', 'same', 'more'] };
function kvkPlan(plan) {
  return object(plan) && Object.keys(plan).length > 0 && Object.keys(plan).every(function (key) {
    const value = plan[key];
    if (key === 'roles') return Array.isArray(value) && new Set(value).size === value.length && value.every(function (role) { return KVK_PLAN.roles.includes(role); });
    if (key === 'focus' || key === 'spending') return KVK_PLAN[key].includes(value);
    if (key === 'rallies') return Number.isInteger(value) && value >= 1 && value <= 20;
    return false;
  });
}
/* Upgrade goals the player sets: a kind, the thing it targets and the level wanted. Building
   targets use the game's level ids; heroes the star index (6 × stars + tier); hero gear its
   enhancement level; governor gear and charms their level index; pets their level; masters
   their affinity. One goal per target. */
const GOALS = { max: 20, kinds: { building: null, hero: 30, 'hero-gear': 200, 'governor-gear': 58, 'governor-charm': 22, pet: 100, master: 100 } };
function goal(value) {
  if (!(object(value) && same(Object.keys(value).sort(), ['kind', 'level', 'target']) && Object.hasOwn(GOALS.kinds, value.kind))) return false;
  if (value.kind === 'building') return id(value.target) && buildingLevel(value.level) && value.level !== '0';
  const target = value.kind === 'hero' ? heroKey(value.target) : value.kind === 'hero-gear' ? PIECES.includes(value.target)
    : value.kind === 'governor-gear' ? GOVERNOR.gear.ids.includes(value.target) : value.kind === 'governor-charm' ? GOVERNOR.charms.ids.includes(value.target) : id(value.target);
  return target && Number.isSafeInteger(value.level) && value.level >= 1 && value.level <= GOALS.kinds[value.kind];
}
function goals(list) {
  return Array.isArray(list) && list.length <= GOALS.max && list.every(goal) && new Set(list.map(function (g) { return g.kind + '|' + g.target; })).size === list.length;
}
function trainingFact(key, value) { return key === 'speed' ? percent(value) : key === 'capacity' ? count(value) && value >= 1 : Number.isSafeInteger(value) && value >= 1 && value <= 11; }
function copy(value) { return JSON.parse(JSON.stringify(value)); }
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function valid(ok) { if (!ok) throw new Error('Invalid player ledger'); }
function object(value) { return value && typeof value === 'object' && !Array.isArray(value); }
// Resources run to hundreds of billions and beyond; specific fields cap themselves lower.
function count(value) { return Number.isSafeInteger(value) && value >= 0 && value <= 1e15; }
function timestamp(value) { return typeof value === 'string' && Number.isFinite(Date.parse(value)); }
function isoTimestamp(value) { return timestamp(value) && new Date(value).toISOString() === value; }
function id(value) { return typeof value === 'string' && /^[a-z][a-z0-9-]{0,79}$/.test(value); }
function percent(value) { return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100000; }
function troopId(type, tier, tg) { return 'troop-' + type + '-t' + tier + '-tg' + tg; }
function heroKey(value) { return typeof value === 'string' && /^[a-z][a-z0-9]{0,39}$/.test(value); }
function heroShardId(hero) { return 'hero-shards-' + hero; }
// Widgets are hero-specific items, so each hero with a widget keeps its own unspent count.
function heroWidgetId(hero) { return 'hero-widgets-' + hero; }
// Choose-a-hero widget chests open into any widget hero of their generation.
function widgetChestId(generation) { return 'hero-widget-chest-gen' + generation; }
// Building levels use the game's ids: 0 (not built), 1…30, 30-1…30-4, TG 1, TG1-1…TG1-4, … TG 10.
function buildingLevel(value) { return typeof value === 'string' && /^(?:0|[1-9]|[12][0-9]|30|30-[1-4]|TG [1-9]|TG 10|TG[1-9]-[1-4])$/.test(value); }
function upTo(value, max, min) { return value === null || count(value) && value >= (min || 0) && value <= max; }
function hero(value) {
  return object(value) && same(Object.keys(value).sort(), HERO.fields.slice().sort()) && upTo(value.level, HERO.level, 1) && upTo(value.stars, HERO.stars) && upTo(value.widget, HERO.widget) &&
    (value.skills === null || Array.isArray(value.skills) && value.skills.length >= 1 && value.skills.length <= HERO.skills && value.skills.every(function (level) { return upTo(level, HERO.skill, 1); }));
}
function gateLevel(affinity) { return affinity !== null && affinity >= 10 && affinity % 10 === 0; }
// Saves from before the class gate moved marked a full bar at 9, 19 … 99. The game lets the level
// reach 10, 20 … 100 with the class still pending, so that is where those records now stand.
function upgradeMasters(value) {
  const roster = object(value) && object(value.masters) && object(value.masters.roster) ? value.masters.roster : null;
  if (!roster) return value;
  const stale = Object.keys(roster).filter(function (key) { const r = roster[key]; return object(r) && r.ready === true && count(r.affinity) && r.affinity % 10 === 9 && r.affinity < 100; });
  if (!stale.length) return value;
  value = copy(value);
  stale.forEach(function (key) { value.masters.roster[key].affinity += 1; });
  return value;
}
function masterRecord(value) {
  const required = MASTER.fields.filter(function (field) { return !MASTER.optional.includes(field); });
  return object(value) && same(Object.keys(value).filter(function (field) { return !MASTER.optional.includes(field); }).sort(), required.slice().sort()) &&
    Object.keys(value).every(function (field) { return MASTER.fields.includes(field); }) &&
    (value.research === undefined || upTo(value.research, MASTER.research)) && upTo(value.affinity, MASTER.affinity) && typeof value.ready === 'boolean' &&
    (!value.ready || value.affinity !== null && value.affinity >= 10 && value.affinity % 10 === 0) &&
    Array.isArray(value.skills) && value.skills.length === MASTER.skills && value.skills.every(function (level) { return upTo(level, MASTER.skill); });
}
function petRecord(value) {
  return object(value) && same(Object.keys(value).sort(), PET.fields.slice().sort()) && upTo(value.level, PET.level, 1) && typeof value.advanced === 'boolean' &&
    (!value.advanced || value.level !== null && value.level % 10 === 0);
}
function masterEmblemId(master) { return 'master-emblems-' + master; }
function troopKey(key) {
  const m = /^troop-(inf|cav|arc)-t([1-9]|1[01])-tg([0-5])$/.exec(key);
  return m ? { type: m[1], tier: +m[2], tg: +m[3] } : null;
}
const PROVENANCE_SOURCES = ['manual', 'legacy', 'screenshot', 'plan', 'reset', 'file', 'capture'];
const CAPTURE_IMPORT_ID = /^capture-[a-f0-9]{40}-[0-9a-z]+$/;
function provenance(value) {
  if (!(object(value) && PROVENANCE_SOURCES.includes(value.source) && timestamp(value.at) && (value.importId === undefined || id(value.importId)))) return false;
  return value.source !== 'capture' || isoTimestamp(value.at) && typeof value.importId === 'string' && CAPTURE_IMPORT_ID.test(value.importId) &&
    Object.keys(value).every(function (key) { return ['source', 'at', 'importId', 'observedAt'].includes(key); }) &&
    (value.observedAt === undefined || isoTimestamp(value.observedAt));
}
function piece(value) {
  return object(value) && (value.quality === null || ['epic', 'mythic', 'red'].includes(value.quality)) && (value.level === null || count(value.level) && value.level <= (value.quality === 'epic' ? 80 : value.quality === 'mythic' ? 100 : 200)) && (value.mastery === null || count(value.mastery) && value.mastery <= 20) && (value.quality !== 'epic' || value.mastery === null || value.mastery === 0) && (value.quality !== 'red' || (value.level === null || value.level >= 100) && (value.mastery === null || value.mastery >= (value.level === null || value.level < 120 ? 10 : 10 + Math.floor((value.level - 100) / 20))));
}
function kingdomProfile(value) {
  return object(value) && same(Object.keys(value).sort(), ['generation', 'position', 'truegold', 'warAcademy']) &&
    (value.position === null || id(value.position)) && (value.generation === null || Number.isInteger(value.generation) && value.generation >= 1 && value.generation <= 99) &&
    (value.truegold === null || [0, 3, 5, 8, 10].includes(value.truegold)) && (value.warAcademy === null || typeof value.warAcademy === 'boolean');
}
const SEASONAL_COUNTS = ['points', 'candy', 'todayPoints', 'gatheringCollected', 'beastsCollected', 'topUpPoints'];
const SEASONAL_LIMITS = { daysLeft: 8, doorDaysLeft: 7, kingdomDay: 10000, pity: 39, pumpkinRemaining: 10, witchRemaining: 15, townCenter: 30 };
function seasonalRecord(value) {
  if (!object(value)) return false;
  const fields = SEASONAL_COUNTS.concat(Object.keys(SEASONAL_LIMITS), ['packs', 'tracks', 'claimedPass', 'missions']);
  if (!same(Object.keys(value).filter(function (key) { return key !== 'passVariant' && key !== 'doorsDoneToday'; }).sort(), fields.sort())) return false;
  if (value.doorsDoneToday !== undefined && typeof value.doorsDoneToday !== 'boolean') return false;
  if (value.passVariant !== undefined && value.passVariant !== null && ![1, 2, 3, 65, 66].includes(value.passVariant)) return false;
  if (!SEASONAL_COUNTS.every(function (key) { return upTo(value[key], 10000000); })) return false;
  if (!Object.keys(SEASONAL_LIMITS).every(function (key) { return upTo(value[key], SEASONAL_LIMITS[key], ['kingdomDay', 'townCenter', 'pumpkinRemaining'].includes(key) ? 1 : 0); })) return false;
  if (!Array.isArray(value.packs) || value.packs.length !== 7 || !value.packs.every(function (n, i) { return upTo(n, i === 6 ? 3 : 1); })) return false;
  if (!Array.isArray(value.tracks) || value.tracks.length !== 2 || !value.tracks.every(function (n) { return n === null || typeof n === 'boolean'; })) return false;
  return Array.isArray(value.claimedPass) && value.claimedPass.length === 3 && value.claimedPass.every(function (n) { return upTo(n, 21); }) &&
    Array.isArray(value.missions) && value.missions.length === 7 && value.missions.every(function (n) { return upTo(n, 5); });
}
function createSnapshot({ at }) {
  valid(timestamp(at));
  return { format: 'kingshot-player', schemaVersion: 1, revision: 0, updatedAt: at, inventory: {}, heroGear: { pieces: {}, provenance: {}, parts: null }, governorGear: { status: 'unsupported', pieces: {} }, governorCharms: { status: 'unsupported', slots: {} }, combat: { stats: {}, provenance: {} }, imports: [], preferences: { heroGear: {} }, migration: null };
}
// An import records the before/after values of the facts that it supplied.
const IMPORT_SOURCES = ['hero-gear', 'backpack', 'pets', 'governor', 'bonus-overview', 'capture'];
const IMPORT_DELTAS = ['inventoryDelta', 'itemDelta', 'petDelta', 'petRefineDelta', 'governorGearDelta', 'governorCharmsDelta', 'overviewDelta', 'heroesDelta', 'mastersDelta', 'researchDelta', 'islandBuffsDelta', 'mysticDelta'];
const GEAR_FIELDS = ['quality', 'level', 'mastery'];
function governorLevel(spec, value) { return count(value) && value <= spec.max; }
function researchLevel(value) { return count(value) && value <= RESEARCH.level; }
const CAPTURE_SPECS = {
  inventory: { delta: 'inventoryDelta', key: id, value: count },
  heroGear: {
    delta: 'itemDelta', key: function (key) { return PIECES.includes(key); }, value: piece,
    fields: GEAR_FIELDS, blank: { quality: null, level: null, mastery: null }
  },
  governorGear: {
    delta: 'governorGearDelta', key: function (key) { return GOVERNOR.gear.ids.includes(key); },
    value: function (value) { return governorLevel(GOVERNOR.gear, value); }
  },
  governorCharms: {
    delta: 'governorCharmsDelta', key: function (key) { return GOVERNOR.charms.ids.includes(key); },
    value: function (value) { return governorLevel(GOVERNOR.charms, value); }
  },
  heroes: {
    delta: 'heroesDelta', key: heroKey, value: hero, fields: HERO.fields,
    blank: { level: null, stars: null, widget: null, skills: null }, slots: HERO.skills
  },
  masters: {
    delta: 'mastersDelta', key: heroKey, value: masterRecord, fields: MASTER.fields,
    blank: { affinity: null, ready: false, skills: Array(MASTER.skills).fill(null) }, slots: MASTER.skills
  },
  pets: {
    delta: 'petDelta', key: id, value: petRecord, fields: PET.fields, blank: { level: null, advanced: false }
  },
  // Refinement in effect, slot by slot; a capture carries the percentages without the band caps.
  petRefine: { delta: 'petRefineDelta', key: id, value: refineRecord, fields: REFINE, blank: {} },
  research: { delta: 'researchDelta', key: researchKey, value: researchLevel },
  islandBuffs: { delta: 'islandBuffsDelta', key: islandBuffKey, value: percent },
  mystic: { delta: 'mysticDelta', key: mysticKey, value: mysticStage }
};
const CAPTURE_BY_DELTA = Object.fromEntries(Object.values(CAPTURE_SPECS).map(function (spec) { return [spec.delta, spec]; }));
const IMPORT_HEADER = ['id', 'sourceType', 'at', 'contentHash', 'confirmation'];
function captureTarget(kind, key) {
  const spec = typeof kind === 'string' && Object.hasOwn(CAPTURE_SPECS, kind) && CAPTURE_SPECS[kind];
  return spec && spec.key(key) ? spec.delta : null;
}
function captureValue(spec, value) {
  if (!spec.value(value)) return false;
  if (!spec.fields) return true;
  if (!Object.keys(value).every(function (key) { return spec.fields.includes(key); }) ||
      spec === CAPTURE_SPECS.heroGear && !GEAR_FIELDS.every(function (key) { return Object.hasOwn(value, key); })) return false;
  if (!Array.isArray(value.skills)) return true;
  const slots = Object.keys(value.skills);
  return slots.length === value.skills.length && slots.every(function (key, i) { return key === String(i); });
}
function captureChanged(spec, before, after) {
  if (!spec.fields) return before !== after;
  let changed = false;
  for (const field of spec.fields) {
    const last = before && before[field], value = after[field];
    if (field === 'skills') {
      for (let i = 0; i < spec.slots; i++) {
        const oldLevel = last && last[i], level = value && value[i];
        if (oldLevel != null && level == null) return false;
        if (level != null && level !== oldLevel) changed = true;
      }
    } else {
      if (last != null && value == null) return false;
      if (value != null && value !== last) changed = true;
    }
  }
  return changed;
}
function captureEqual(spec, left, right) {
  return left === right || left !== null && right !== null && spec.fields &&
    spec.fields.every(function (field) { return same(left[field], right[field]); });
}
function captureDelta(spec, delta) {
  return object(delta) && Object.keys(delta).every(function (key) { return ['before', 'after', 'observedAt'].includes(key); }) &&
    (delta.before === null || captureValue(spec, delta.before)) && captureValue(spec, delta.after) &&
    (delta.observedAt === undefined || isoTimestamp(delta.observedAt)) && captureChanged(spec, delta.before, delta.after);
}
function captureRecord(record) {
  return typeof record.contentHash === 'string' && CAPTURE_IMPORT_ID.test(record.id) && record.id.startsWith('capture-' + record.contentHash.slice(0, 40) + '-') &&
    isoTimestamp(record.at) && Object.keys(record).length > IMPORT_HEADER.length &&
    Object.keys(record).every(function (kind) {
      if (IMPORT_HEADER.includes(kind)) return true;
      if (!Object.hasOwn(CAPTURE_BY_DELTA, kind) || !object(record[kind])) return false;
      const spec = CAPTURE_BY_DELTA[kind], keys = Object.keys(record[kind]);
      return keys.length && keys.every(function (key) { return spec.key(key) && captureDelta(spec, record[kind][key]); });
    });
}
function overviewRow(row) {
  return object(row) && Object.keys(row).length === STATS.length && STATS.every(function (key) { return percent(row[key]); });
}
function importError(code, message) { return Object.assign(new Error(message), { code: code }); }
function importRecord(record) {
  if (!(object(record) && id(record.id) && IMPORT_SOURCES.includes(record.sourceType) && timestamp(record.at) && /^[a-f0-9]{64}$/.test(record.contentHash) && record.confirmation === 'confirmed')) return false;
  if (record.sourceType === 'capture') return captureRecord(record);
  if (['heroesDelta', 'mastersDelta', 'researchDelta', 'islandBuffsDelta', 'petRefineDelta', 'mysticDelta'].some(function (kind) { return Object.hasOwn(record, kind); })) return false;
  const gear = record.itemDelta === undefined ? {} : record.itemDelta, stock = record.inventoryDelta === undefined ? {} : record.inventoryDelta, pets = record.petDelta === undefined ? {} : record.petDelta;
  if (!object(gear) || !object(stock) || !object(pets) || (record.sourceType === 'hero-gear' && !object(record.itemDelta))) return false;
  const petLevel = function (level) { return count(level) && level >= 1 && level <= PET.level; };
  if (!Object.keys(pets).every(function (key) { const delta = pets[key]; return id(key) && object(delta) && (delta.before === null || petLevel(delta.before)) && petLevel(delta.after); })) return false;
  if (!Object.keys(gear).every(function (key) { const delta = gear[key]; return PIECES.includes(key) && object(delta) && (delta.before === null || piece(delta.before)) && piece(delta.after); }) ||
      !Object.keys(stock).every(function (key) { const delta = stock[key]; return id(key) && object(delta) && (delta.before === null || count(delta.before)) && count(delta.after); })) return false;
  return ['gear', 'charms'].every(function (kind) {
    const delta = record[kind === 'gear' ? 'governorGearDelta' : 'governorCharmsDelta'], spec = GOVERNOR[kind];
    const level = function (n) { return governorLevel(spec, n); };
    return delta === undefined || record.sourceType === 'governor' && object(delta) && Object.keys(delta).every(function (key) {
      const change = delta[key];
      return spec.ids.includes(key) && object(change) && (change.before === null || level(change.before)) && level(change.after);
    });
  }) && (record.overviewDelta === undefined || record.sourceType === 'bonus-overview' && object(record.overviewDelta) &&
    Object.keys(record.overviewDelta).every(function (key) {
      const change = record.overviewDelta[key];
      return OVERVIEW_ROWS.includes(key) && object(change) && (change.before === null || overviewRow(change.before)) && overviewRow(change.after);
    }));
}
function validateSnapshot(snapshot) {
  const value = upgradeMasters(snapshot);
  valid(object(value) && value.format === 'kingshot-player' && value.schemaVersion === 1 && Number.isSafeInteger(value.revision) && value.revision >= 0 && timestamp(value.updatedAt));
  valid(object(value.inventory) && Object.keys(value.inventory).length <= 500);
  Object.keys(value.inventory).forEach(function (key) {
    const entry = value.inventory[key];
    valid(id(key) && object(entry));
    valid(entry.status === 'confirmed' ? count(entry.amount) && provenance(entry.provenance) : ['unknown', 'unsupported'].includes(entry.status) && entry.amount === null && entry.provenance === null);
  });
  valid(object(value.heroGear) && object(value.heroGear.pieces) && object(value.heroGear.provenance));
  Object.keys(value.heroGear.pieces).forEach(function (key) { valid(PIECES.includes(key) && piece(value.heroGear.pieces[key]) && provenance(value.heroGear.provenance[key])); });
  Object.keys(value.heroGear.provenance).forEach(function (key) { valid(Object.hasOwn(value.heroGear.pieces, key)); });
  const parts = value.heroGear.parts, xp = value.inventory[ITEMS.xp];
  if (parts !== null) valid(object(parts) && count(parts.ten) && count(parts.hundred) && count(parts.remainder) && parts.remainder < 10 && xp && xp.status === 'confirmed' && parts.ten * 10 + parts.hundred * 100 + parts.remainder === xp.amount);
  Object.keys(GOVERNOR).forEach(function (kind) {
    const spec = GOVERNOR[kind], section = value[spec.section];
    valid(object(section) && ['unsupported', 'tracked'].includes(section.status) && object(section[spec.field]));
    const keys = Object.keys(section[spec.field]);
    if (section.status === 'unsupported') return valid(!keys.length && section.provenance === undefined);
    valid(object(section.provenance) && same(Object.keys(section.provenance).sort(), keys.slice().sort()));
    keys.forEach(function (key) { const item = section[spec.field][key]; valid(spec.ids.includes(key) && object(item) && Object.keys(item).length === 1 && count(item.level) && item.level <= spec.max && provenance(section.provenance[key])); });
  });
  if (value.combat !== undefined) {
    valid(object(value.combat) && object(value.combat.stats) && object(value.combat.provenance));
    Object.keys(value.combat.stats).forEach(function (type) {
      const row = value.combat.stats[type];
      valid(OVERVIEW_ROWS.includes(type) && object(row) && Object.keys(row).length === STATS.length && STATS.every(function (key) { return percent(row[key]); }) && provenance(value.combat.provenance[type]));
    });
    Object.keys(value.combat.provenance).forEach(function (type) { valid(Object.hasOwn(value.combat.stats, type)); });
    // The Bonus Overview (stats before any hero is seated) sits beside the report's Bonus Details.
    if (value.combat.overview !== undefined || value.combat.overviewProvenance !== undefined) {
      valid(object(value.combat.overview) && object(value.combat.overviewProvenance) && same(Object.keys(value.combat.overview).sort(), Object.keys(value.combat.overviewProvenance).sort()));
      Object.keys(value.combat.overview).forEach(function (type) {
        const row = value.combat.overview[type];
        valid(OVERVIEW_ROWS.includes(type) && overviewRow(row) && provenance(value.combat.overviewProvenance[type]));
      });
    }
  }
  if (value.heroes !== undefined) {
    valid(object(value.heroes) && object(value.heroes.roster) && object(value.heroes.provenance) && same(Object.keys(value.heroes.roster).sort(), Object.keys(value.heroes.provenance).sort()));
    Object.keys(value.heroes.roster).forEach(function (key) { valid(heroKey(key) && hero(value.heroes.roster[key]) && provenance(value.heroes.provenance[key])); });
  }
  if (value.buildings !== undefined) {
    valid(object(value.buildings) && object(value.buildings.levels) && object(value.buildings.provenance) && same(Object.keys(value.buildings.levels).sort(), Object.keys(value.buildings.provenance).sort()));
    Object.keys(value.buildings.levels).forEach(function (key) { valid(id(key) && buildingLevel(value.buildings.levels[key]) && provenance(value.buildings.provenance[key])); });
  }
  if (value.masters !== undefined) {
    valid(object(value.masters) && object(value.masters.roster) && object(value.masters.provenance) && same(Object.keys(value.masters.roster).sort(), Object.keys(value.masters.provenance).sort()));
    Object.keys(value.masters.roster).forEach(function (key) { valid(heroKey(key) && masterRecord(value.masters.roster[key]) && provenance(value.masters.provenance[key])); });
  }
  if (value.pets !== undefined) {
    valid(object(value.pets) && object(value.pets.roster) && object(value.pets.provenance) && same(Object.keys(value.pets.roster).sort(), Object.keys(value.pets.provenance).sort()));
    Object.keys(value.pets.roster).forEach(function (key) { valid(id(key) && petRecord(value.pets.roster[key]) && provenance(value.pets.provenance[key])); });
    valid(Object.keys(value.pets).every(function (key) { return ['roster', 'provenance', 'refine', 'refineProvenance'].includes(key); }));
    if (value.pets.refine !== undefined || value.pets.refineProvenance !== undefined) {
      valid(object(value.pets.refine) && object(value.pets.refineProvenance) && same(Object.keys(value.pets.refine).sort(), Object.keys(value.pets.refineProvenance).sort()));
      Object.keys(value.pets.refine).forEach(function (key) { valid(id(key) && refineRecord(value.pets.refine[key]) && provenance(value.pets.refineProvenance[key])); });
    }
  }
  if (value.research !== undefined) {
    const research = value.research;
    valid(object(research) && Object.keys(research).every(function (key) { return key === 'levels' || key === 'provenance' || key === 'speed'; }) &&
      object(research.levels) && object(research.provenance) && same(Object.keys(research.levels).sort(), Object.keys(research.provenance).sort()));
    Object.keys(research.levels).forEach(function (key) { valid(researchKey(key) && researchLevel(research.levels[key]) && provenance(research.provenance[key])); });
    if (research.speed !== undefined) valid(percent(research.speed));
  }
  if (value.mystic !== undefined) {
    const mystic = value.mystic;
    valid(object(mystic) && same(Object.keys(mystic).sort(), ['provenance', 'stages']) && object(mystic.stages) && object(mystic.provenance) &&
      same(Object.keys(mystic.stages).sort(), Object.keys(mystic.provenance).sort()));
    Object.keys(mystic.stages).forEach(function (key) { valid(mysticKey(key) && mysticStage(mystic.stages[key]) && provenance(mystic.provenance[key])); });
  }
  if (value.island !== undefined) {
    const island = value.island;
    valid(object(island) && Object.keys(island).every(function (key) { return key === 'buffs' || key === 'provenance'; }) &&
      object(island.buffs) && object(island.provenance) && same(Object.keys(island.buffs).sort(), Object.keys(island.provenance).sort()));
    Object.keys(island.buffs).forEach(function (key) { valid(islandBuffKey(key) && percent(island.buffs[key]) && provenance(island.provenance[key])); });
  }
  if (value.training !== undefined) {
    valid(object(value.training) && object(value.training.facts) && object(value.training.provenance) && same(Object.keys(value.training.facts).sort(), Object.keys(value.training.provenance).sort()));
    Object.keys(value.training.facts).forEach(function (key) { valid(TRAINING.includes(key) && trainingFact(key, value.training.facts[key]) && provenance(value.training.provenance[key])); });
  }
  if (value.seasonal !== undefined) {
    valid(object(value.seasonal) && Object.keys(value.seasonal).length <= 24);
    Object.keys(value.seasonal).forEach(function (key) { valid(id(key) && seasonalRecord(value.seasonal[key])); });
  }
  valid(object(value.preferences) && object(value.preferences.heroGear));
  if (value.preferences.kingdom !== undefined) valid(kingdomProfile(value.preferences.kingdom));
  if (value.preferences.training !== undefined) valid(object(value.preferences.training) && Object.keys(value.preferences.training).every(function (key) { return Object.hasOwn(TRAINING_PLANS, key) && TRAINING_PLANS[key].includes(value.preferences.training[key]); }));
  valid(Object.keys(value.preferences).every(function (key) { return key === 'heroGear' || key === 'governor' || key === 'training' || key === 'kingdom' || key === 'buildings' || key === 'priority' || key === 'kvk'; }) && Object.keys(value.preferences.heroGear).every(function (key) { return PREFS.includes(key); }));
  if (value.preferences.governor !== undefined) {
    const gov = value.preferences.governor;
    valid(object(gov) && Object.keys(gov).every(function (key) { return Object.hasOwn(GOVERNOR_PREFS, key); }));
    Object.keys(gov).forEach(function (key) { const rule = GOVERNOR_PREFS[key]; valid(Array.isArray(rule) ? rule.includes(gov[key]) : rule instanceof RegExp ? typeof gov[key] === 'string' && rule.test(gov[key]) : count(gov[key]) && gov[key] <= rule); });
  }
  if (value.preferences.buildings !== undefined) {
    const order = value.preferences.buildings;
    valid(object(order) && Object.keys(order).every(function (key) { return key === 'tiers' || key === 'order'; }));
    if (order.tiers !== undefined) valid(object(order.tiers) && Object.keys(order.tiers).every(function (key) { return id(key) && [0, 1, 2, 3].includes(order.tiers[key]); }));
    if (order.order !== undefined) valid(Array.isArray(order.order) && order.order.length <= 50 && order.order.every(id) && new Set(order.order).size === order.order.length);
  }
  if (value.preferences.priority !== undefined) {
    const priority = value.preferences.priority;
    valid(object(priority) && Object.keys(priority).length && Object.keys(priority).every(function (key) { return key === 'role' || key === 'goals'; }));
    if (priority.role !== undefined) valid(PRIORITY_ROLES.includes(priority.role));
    if (priority.goals !== undefined) valid(goals(priority.goals) && priority.goals.length);
  }
  if (value.preferences.kvk !== undefined) {
    const kvk = value.preferences.kvk;
    valid(object(kvk) && Object.keys(kvk).length && Object.keys(kvk).every(function (key) { return key === 'tiers' || key === 'plan'; }));
    if (kvk.tiers !== undefined) valid(object(kvk.tiers) && Object.keys(kvk.tiers).length && Object.keys(kvk.tiers).length <= 200 &&
      Object.keys(kvk.tiers).every(function (key) { return KVK_TIER.test(key) && [0, 1, 3].includes(kvk.tiers[key]); }));
    if (kvk.plan !== undefined) valid(kvkPlan(kvk.plan));
  }
  const prefs = value.preferences.heroGear;
  if (prefs.included !== undefined) valid(object(prefs.included) && ['inf', 'cav', 'arc'].every(function (key) { return typeof prefs.included[key] === 'boolean'; }));
  if (prefs.weights !== undefined) valid(object(prefs.weights) && ['inf', 'cav', 'arc'].every(function (key) { return Array.isArray(prefs.weights[key]) && prefs.weights[key].length === 2 && prefs.weights[key].every(function (n) { return Number.isFinite(n) && n >= 0 && n <= 100; }); }));
  ['profile', 'troop', 'mode', 'view', 'selected', 'goal'].forEach(function (key) { if (prefs[key] !== undefined) valid(typeof prefs[key] === 'string' && prefs[key].length <= 80); });
  if (prefs.reforge !== undefined) valid(typeof prefs.reforge === 'boolean');
  if (prefs.hammerReforge !== undefined) valid(typeof prefs.hammerReforge === 'boolean');
  if (prefs.target !== undefined) valid(count(prefs.target) && prefs.target <= 200);
  if (prefs.targetMastery !== undefined) valid(count(prefs.targetMastery) && prefs.targetMastery <= 20);
  valid(Array.isArray(value.imports) && value.imports.length <= 1000);
  const hashes = new Set(), ids = new Set();
  value.imports.forEach(function (record) {
    valid(importRecord(record) && !ids.has(record.id) && !hashes.has(record.contentHash));
    ids.add(record.id); hashes.add(record.contentHash);
  });
  valid(value.migration === null || object(value.migration) && value.migration.from === LEGACY && timestamp(value.migration.at));
  return copy(value);
}
/* The one inventory rule every calculator reads by: a confirmed amount, or null when the
   balance is unknown, unsupported or missing. Never infer a confirmed zero from an absent entry. */
function confirmed(snapshot, id) {
  const inventory = snapshot && snapshot.inventory, entry = inventory && Object.hasOwn(inventory, id) ? inventory[id] : null;
  return entry && entry.status === 'confirmed' ? entry.amount : null;
}

// Public specifications describe snapshot fields. Do not let callers change the
// same tables that validation and import review use.
function freezeSpec(value) {
  for (const child of Object.values(value)) {
    if (child && typeof child === 'object') freezeSpec(child);
  }
  return Object.freeze(value);
}

const HERO_GEAR = freezeSpec({ pieces: PIECES, preferences: PREFS });
for (const spec of [ITEMS, TYPES, STATS, GOVERNOR, HERO, MASTER, PET, REFINE, TRAINING, GOALS, IMPORT_SOURCES]) freezeSpec(spec);

// Validate inputs before a caller edits a draft, including nulls that forget a
// field and therefore would leave nothing for validateSnapshot to check.
const snapshotInput = Object.freeze({
  id,
  count,
  timestamp,
  percentage: percent,
  inventory(key, amount) { return id(key) && (amount === null || count(amount)); },
  provenanceSource(source) { return PROVENANCE_SOURCES.includes(source); },
  combat(stats, overview, troops) {
    if (![stats, overview].every(function (rows, at) {
      return Object.keys(rows).every(function (type) {
        return (at ? OVERVIEW_ROWS : TYPES).includes(type) && object(rows[type]) &&
          STATS.every(function (key) { return percent(rows[type][key]); });
      });
    })) return false;
    let validTroops = true;
    troops.forEach(function (row) {
      validTroops = validTroops && object(row) && troopKey(troopId(row.type, row.tier, row.tg)) !== null &&
        (row.amount === null || count(row.amount));
    });
    return Boolean(validTroops);
  },
  heroKey,
  kvkPlan,
  hero,
  master: masterRecord,
  masterGate: gateLevel,
  pet: petRecord,
  petRefinement(key, slots) {
    return id(key) && (slots === null || object(slots) && Object.keys(slots).every(function (slot) {
      return REFINE.includes(slot) && (slots[slot] === null || refineSlot(slots[slot]));
    }));
  },
  kvkTier(key, tier) { return KVK_TIER.test(key) && (tier === null || [0, 1, 2, 3].includes(tier)); },
  researchLevels(levels) {
    return object(levels) && Object.keys(levels).every(function (key) {
      return researchKey(key) && (levels[key] === null || researchLevel(levels[key]));
    });
  },
  building(key, level) { return id(key) && (level === null || buildingLevel(level)); },
  priorityRole(role) { return role === null || PRIORITY_ROLES.includes(role); },
  goals,
  kingdom: kingdomProfile,
  trainingFact(key, fact) { return TRAINING.includes(key) && (fact === null || trainingFact(key, fact)); },
  trainingPlan(key, plan) { return Object.hasOwn(TRAINING_PLANS, key) && (plan === null || plan === false || TRAINING_PLANS[key].includes(plan)); },
  governorLevels(spec, levels) {
    return object(levels) && Object.keys(levels).every(function (key) {
      return spec.ids.includes(key) && (levels[key] === null || governorLevel(spec, levels[key]));
    });
  },
  governorPreference(key) { return Object.hasOwn(GOVERNOR_PREFS, key); },
  heroGearPiece: piece
});

export {
  createSnapshot, validateSnapshot, snapshotInput, confirmed,
  ITEMS, HERO_GEAR, TYPES, STATS, GOVERNOR, HERO, MASTER, PET, REFINE, TRAINING, GOALS, IMPORT_SOURCES,
  troopId, troopKey, heroShardId, heroWidgetId, widgetChestId, masterEmblemId, buildingLevel, goal, seasonalRecord,
  CAPTURE_BY_DELTA, CAPTURE_SPECS, CAPTURE_IMPORT_ID, IMPORT_DELTAS, captureTarget, captureValue, captureChanged,
  captureEqual, copy, count, gateLevel, id, importError, importRecord, object, same, timestamp, valid
};
