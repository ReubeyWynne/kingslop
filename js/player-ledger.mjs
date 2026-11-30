import {
  LEGACY, createSnapshot, validateSnapshot as validate, ITEMS, PREFS, TYPES, OVERVIEW_ROWS,
  PIECES, GOVERNOR, HERO, MASTER, PET, REFINE, refineSlot, KVK_TIER, researchKey,
  GOVERNOR_PREFS, TRAINING, TRAINING_PLANS, PRIORITY_ROLES, GOALS, goal, goals, trainingFact,
  copy, same, valid, object, count, timestamp, id, percent, troopId, heroKey, heroShardId,
  heroWidgetId, widgetChestId, buildingLevel, hero, gateLevel, masterRecord, petRecord,
  masterEmblemId, troopKey, PROVENANCE_SOURCES, provenance, piece, kingdomProfile,
  seasonalRecord, IMPORT_SOURCES, governorLevel, researchLevel, captureTarget, confirmed, STATS, kvkPlan
} from '../packages/kingshot/ledger/schema.mjs';
import { applyRecord, undoRecord, captureObservation } from '../packages/kingshot/ledger/imports.mjs';
import { isGuest, slotId, slotKey } from './save-slots.mjs';

const KEY = 'bh:player-ledger:v1';
function empty() { return createSnapshot({ at: new Date().toISOString() }); }
/* Inventory history: every confirmed balance change, kept beside the save so income can be
   learned and projected later. Each entry is { at, id, before, after, source }; `before` is
   null when the balance was unknown. A change to unknown is not a reading and is skipped.
   Entries in the last FULL_DAYS stay whole; older ones fold into one per item per UTC day
   (first `before`, last `after`), and at most MAX_ENTRIES are kept. A history that cannot
   be read or written never blocks a save. */
var HISTORY = 'bh:player-history:v1', FULL_DAYS = 28, MAX_ENTRIES = 8000;
/* The history section of a save file: { schemaVersion: 1, entries }, each entry as recorded.
   Another schema version or a malformed entry rejects the whole file. */
function validHistory(value) {
  valid(object(value) && value.schemaVersion === 1 && Array.isArray(value.entries) && value.entries.length <= MAX_ENTRIES);
  value.entries.forEach(function (entry) { valid(historyEntry(entry)); });
  return value;
}
function historyEntry(entry) {
  return object(entry) && same(Object.keys(entry).sort(), ['after', 'at', 'before', 'id', 'source']) && timestamp(entry.at) && id(entry.id) && (entry.before === null || count(entry.before)) && count(entry.after) &&
    (entry.source === null || PROVENANCE_SOURCES.includes(entry.source));
}
function create(storage, events, { ledgerKey = KEY, historyKey = HISTORY, migrateLegacy = true, persistLegacy = null } = {}) {
  var listeners = [], current, stored, oldStored;
  function read() {
    var raw = storage.getItem(ledgerKey);
    if (raw !== null) {
      if (current && raw === stored) return current;
      var saved = validate(JSON.parse(raw));
      stored = raw;
      return current = saved;
    }
    var old = migrateLegacy ? storage.getItem(LEGACY) : null;
    if (current && stored === null && old === oldStored) return current;
    if (old === null) { stored = null; oldStored = null; return current = empty(); }
    var input = legacy(JSON.parse(old)), next = empty(), facts = { source: 'legacy', at: next.updatedAt };
    Object.keys(ITEMS).forEach(function (key) { next.inventory[ITEMS[key]] = { amount: input.resources[key], status: 'confirmed', provenance: copy(facts) }; });
    PIECES.forEach(function (key) { next.heroGear.pieces[key] = copy(input.pieces[key]); next.heroGear.provenance[key] = copy(facts); });
    PREFS.forEach(function (key) { if (input[key] !== undefined) next.preferences.heroGear[key] = copy(input[key]); });
    var xp = input.resources.xp, parts = input.parts;
    next.heroGear.parts = parts && count(parts.ten) && count(parts.hundred) && count(parts.remainder) && parts.remainder < 10 && parts.ten * 10 + parts.hundred * 100 + parts.remainder === xp ? copy(parts) : { ten: Math.floor(xp % 100 / 10), hundred: Math.floor(xp / 100), remainder: xp % 10 };
    next.migration = { from: LEGACY, at: next.updatedAt }; next.revision = 1;
    next = validate(next);
    if (persistLegacy && !persistLegacy()) return next;
    var encoded = JSON.stringify(next);
    storage.setItem(ledgerKey, encoded);
    stored = encoded;
    return current = next;
  }
  function readHistory() {
    try {
      var raw = storage.getItem(historyKey), value = raw === null ? null : JSON.parse(raw);
      return value && value.schemaVersion === 1 && Array.isArray(value.entries) ? value : { schemaVersion: 1, entries: [] };
    } catch (cause) { return { schemaVersion: 1, entries: [] }; }
  }
  function fold(entries, now) {
    var cutoff = now - FULL_DAYS * 864e5, out = [], days = {};
    entries.forEach(function (entry) {
      if (Date.parse(entry.at) >= cutoff) { out.push(entry); return; }
      var key = entry.id + '|' + entry.at.slice(0, 10), kept = days[key];
      if (kept) { kept.after = entry.after; kept.at = entry.at; kept.source = entry.source; }
      else { days[key] = Object.assign({}, entry); out.push(days[key]); }
    });
    out.sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
    return out.slice(-MAX_ENTRIES);
  }
  function record(before, after) {
    var changes = [];
    Object.keys(after.inventory).forEach(function (key) {
      var next = after.inventory[key], last = before.inventory[key];
      if (next.status !== 'confirmed') return;
      var was = last && last.status === 'confirmed' ? last.amount : null;
      if (was === next.amount) return;
      changes.push({ at: after.updatedAt, id: key, before: was, after: next.amount, source: next.provenance ? next.provenance.source : null });
    });
    if (!changes.length) return;
    try {
      var log = readHistory();
      log.entries = fold(log.entries.concat(changes), Date.parse(after.updatedAt));
      storage.setItem(historyKey, JSON.stringify(log));
    } catch (cause) { /* the save itself already succeeded */ }
  }
  // Recorded balance changes, oldest first; `key` limits them to one inventory id.
  function history(key) { return readHistory().entries.filter(function (entry) { return key === undefined || entry.id === key; }).map(copy); }
  // A history carried in a save file replaces this one; it is folded and capped like a live one.
  function writeHistory(log) {
    try { storage.setItem(historyKey, JSON.stringify({ schemaVersion: 1, entries: fold(log.entries.map(copy), Date.now()) })); } catch (cause) { /* the save itself already succeeded */ }
  }
  function notify() {
    listeners.slice().forEach(function (listener) { listener(copy(current)); });
    if (events && events.dispatchEvent && typeof CustomEvent === 'function') events.dispatchEvent(new CustomEvent('player-ledger:change', { detail: copy(current) }));
  }
  function snapshot() { current = read(); return copy(current); }
  function commit(next, expected, log, prepared = false) {
    var latest = read();
    if (latest.revision !== expected) throw new Error('Player ledger changed in another tool');
    if (!prepared) {
      next.revision = latest.revision + 1;
      next.updatedAt = new Date().toISOString();
      next = validate(next);
    }
    var encoded = JSON.stringify(next);
    storage.setItem(ledgerKey, encoded);
    stored = encoded;
    current = next;
    if (log) writeHistory(log); else record(latest, next);
    notify();
    return copy(next);
  }
  function transaction(edit, expected) {
    var next = snapshot();
    if (expected !== undefined && next.revision !== expected) throw new Error('Player ledger changed in another tool');
    edit(next);
    return commit(next, next.revision);
  }
  function balance(key) { var entry = snapshot().inventory[key]; return entry ? copy(entry) : { amount: null, status: 'unknown', provenance: null }; }
  function setBalance(key, amount, source) {
    valid(id(key) && (amount === null || count(amount)));
    return transaction(function (next) {
      next.inventory[key] = amount === null ? { amount: null, status: 'unknown', provenance: null } : { amount: amount, status: 'confirmed', provenance: { source: source || 'manual', at: new Date().toISOString() } };
      if (key === ITEMS.xp) next.heroGear.parts = null;
    });
  }
  function setHeroGearPart(key, amount) {
    valid(['ten', 'hundred'].includes(key) && count(amount) && amount <= 1e7);
    return transaction(function (next) {
      var entry = next.inventory[ITEMS.xp], xp = entry && entry.status === 'confirmed' ? entry.amount : 0;
      var parts = next.heroGear.parts || { ten: Math.floor(xp % 100 / 10), hundred: Math.floor(xp / 100), remainder: xp % 10 };
      parts[key] = amount;
      xp = parts.ten * 10 + parts.hundred * 100 + parts.remainder;
      valid(count(xp) && xp <= 1e9);
      next.heroGear.parts = parts;
      next.inventory[ITEMS.xp] = { amount: xp, status: 'confirmed', provenance: { source: 'manual', at: new Date().toISOString() } };
    });
  }
  function combat() {
    var value = snapshot(), section = value.combat || { stats: {}, provenance: {} }, troops = [];
    Object.keys(value.inventory).forEach(function (key) {
      var at = troopKey(key), entry = value.inventory[key];
      if (at && entry.status === 'confirmed') troops.push({ type: at.type, tier: at.tier, tg: at.tg, amount: entry.amount, provenance: copy(entry.provenance) });
    });
    troops.sort(function (a, b) { return TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || b.tier - a.tier || b.tg - a.tg; });
    return { stats: copy(section.stats), provenance: copy(section.provenance), overview: copy(section.overview || {}), overviewProvenance: copy(section.overviewProvenance || {}), troops: troops };
  }
  function setCombat(input, source, expected) {
    input = input || {};
    var stats = input.stats || {}, overview = input.overview || {}, troops = input.troops || [];
    [stats, overview].forEach(function (rows, at) { Object.keys(rows).forEach(function (type) { valid((at ? OVERVIEW_ROWS : TYPES).includes(type) && object(rows[type]) && STATS.every(function (key) { return percent(rows[type][key]); })); }); });
    troops.forEach(function (row) { valid(object(row) && troopKey(troopId(row.type, row.tier, row.tg)) && (row.amount === null || count(row.amount))); });
    return transaction(function (next) {
      var facts = { source: source || 'manual', at: new Date().toISOString() };
      if (!next.combat) next.combat = { stats: {}, provenance: {} };
      Object.keys(stats).forEach(function (type) {
        next.combat.stats[type] = {}; STATS.forEach(function (key) { next.combat.stats[type][key] = stats[type][key]; });
        next.combat.provenance[type] = copy(facts);
      });
      Object.keys(overview).forEach(function (type) {
        if (!next.combat.overview) { next.combat.overview = {}; next.combat.overviewProvenance = {}; }
        next.combat.overview[type] = {}; STATS.forEach(function (key) { next.combat.overview[type][key] = overview[type][key]; });
        next.combat.overviewProvenance[type] = copy(facts);
      });
      troops.forEach(function (row) {
        // A cleared row is forgotten, not stored as unknown: a missing troop key already means unknown.
        if (row.amount === null) delete next.inventory[troopId(row.type, row.tier, row.tg)];
        else next.inventory[troopId(row.type, row.tier, row.tg)] = { amount: row.amount, status: 'confirmed', provenance: copy(facts) };
      });
    }, expected);
  }
  function heroes() {
    var value = snapshot(), section = value.heroes || { roster: {}, provenance: {} }, shards = {}, widgets = {};
    Object.keys(value.inventory).forEach(function (key) {
      var m = /^hero-(shards|widgets)-([a-z][a-z0-9]{0,39})$/.exec(key), entry = value.inventory[key];
      if (m && entry.status === 'confirmed') (m[1] === 'shards' ? shards : widgets)[m[2]] = entry.amount;
    });
    return { roster: copy(section.roster), provenance: copy(section.provenance), shards: shards, widgets: widgets };
  }
  // A record marks the hero as owned (missing fields stay unread); null forgets it, which is the same as not owned.
  function setHero(key, record, source, expected) {
    valid(heroKey(key));
    var next = null;
    if (record !== null) {
      valid(object(record) && Object.keys(record).every(function (field) { return HERO.fields.includes(field); }));
      next = { level: null, stars: null, widget: null, skills: null };
      HERO.fields.forEach(function (field) { if (record[field] !== undefined) next[field] = copy(record[field]); });
      valid(hero(next));
    }
    return transaction(function (value) {
      if (!value.heroes) value.heroes = { roster: {}, provenance: {} };
      if (next === null) { delete value.heroes.roster[key]; delete value.heroes.provenance[key]; return; }
      if (same(value.heroes.roster[key], next)) return;
      value.heroes.roster[key] = next; value.heroes.provenance[key] = { source: source || 'manual', at: new Date().toISOString() };
    }, expected);
  }
  function masters() {
    var value = snapshot(), section = value.masters || { roster: {}, provenance: {} }, emblems = {};
    Object.keys(value.inventory).forEach(function (key) {
      var m = /^master-emblems-([a-z][a-z0-9]{0,39})$/.exec(key), entry = value.inventory[key];
      if (m && entry.status === 'confirmed') emblems[m[1]] = entry.amount;
    });
    return { roster: copy(section.roster), provenance: copy(section.provenance), emblems: emblems };
  }
  // A record marks the master as unlocked (missing fields stay unread); null forgets it, which is the same as locked.
  function setMaster(key, record, source, expected) {
    valid(heroKey(key));
    var next = null;
    if (record !== null) {
      valid(object(record) && Object.keys(record).every(function (field) { return MASTER.fields.includes(field); }));
      next = { affinity: null, ready: false, skills: [null, null, null, null] };
      MASTER.fields.forEach(function (field) { if (record[field] !== undefined) next[field] = copy(record[field]); });
      // A class can only be pending at a gate (10, 20 … 100), so any other level clears it.
      valid(typeof next.ready === 'boolean');
      if (next.ready && !gateLevel(next.affinity)) next.ready = false;
      valid(masterRecord(next));
    }
    return transaction(function (value) {
      if (!value.masters) value.masters = { roster: {}, provenance: {} };
      if (next === null) { delete value.masters.roster[key]; delete value.masters.provenance[key]; return; }
      if (same(value.masters.roster[key], next)) return;
      value.masters.roster[key] = next; value.masters.provenance[key] = { source: source || 'manual', at: new Date().toISOString() };
    }, expected);
  }
  function pets() {
    var section = snapshot().pets || { roster: {}, provenance: {} };
    return { roster: copy(section.roster), provenance: copy(section.provenance), refine: copy(section.refine || {}), refineProvenance: copy(section.refineProvenance || {}) };
  }
  /* A pet's refinement slots ({ 'arc-lethality': 4.69 } or { 'arc-lethality': [4.69, 6.03] }),
     merged over what is saved; a slot set
     to null is forgotten, and null for the whole record forgets every slot. */
  function setPetRefine(key, slots, source, expected) {
    valid(id(key) && (slots === null || object(slots) && Object.keys(slots).every(function (slot) { return REFINE.includes(slot) && (slots[slot] === null || refineSlot(slots[slot])); })));
    return transaction(function (value) {
      if (!value.pets) value.pets = { roster: {}, provenance: {} };
      var section = value.pets, next = slots === null ? {} : Object.assign({}, section.refine && section.refine[key]);
      if (slots !== null) Object.keys(slots).forEach(function (slot) { if (slots[slot] === null) delete next[slot]; else next[slot] = Array.isArray(slots[slot]) ? slots[slot].slice() : slots[slot]; });
      if (same(section.refine && section.refine[key], Object.keys(next).length ? next : undefined)) return;
      if (!section.refine) { section.refine = {}; section.refineProvenance = {}; }
      if (Object.keys(next).length) { section.refine[key] = next; section.refineProvenance[key] = { source: source || 'manual', at: new Date().toISOString() }; }
      else { delete section.refine[key]; delete section.refineProvenance[key]; }
      if (!Object.keys(section.refine).length) { delete section.refine; delete section.refineProvenance; }
    }, expected);
  }
  // KvK priorities: { tiers: { 'hero:amadeus': 1 } }, every absent key Keep up.
  function kvk() { var saved = snapshot().preferences.kvk; return { tiers: copy(saved && saved.tiers ? saved.tiers : {}), plan: copy(saved && saved.plan ? saved.plan : {}) }; }
  function storeKvk(next, part, value) {
    var saved = Object.assign({}, next.preferences.kvk);
    if (value && Object.keys(value).length) saved[part] = value; else delete saved[part];
    if (Object.keys(saved).length) next.preferences.kvk = saved; else delete next.preferences.kvk;
  }
  /* The KvK planner's account settings ({ roles, focus, spending, rallies }); a null field goes
     back to what the save suggests. */
  function setKvkPlan(changes) {
    valid(object(changes));
    return transaction(function (next) {
      var plan = Object.assign({}, next.preferences.kvk && next.preferences.kvk.plan);
      Object.keys(changes).forEach(function (key) { if (changes[key] === null) delete plan[key]; else plan[key] = copy(changes[key]); });
      valid(!Object.keys(plan).length || kvkPlan(plan));
      storeKvk(next, 'plan', plan);
    });
  }
  // One tier: 1 Lead, 2 Keep up (the default, so it is not stored), 3 Spare, 0 Skip; null forgets it.
  function setKvkTier(kind, key, tier) {
    var name = kind + ':' + key;
    valid(KVK_TIER.test(name) && (tier === null || [0, 1, 2, 3].includes(tier)));
    return transaction(function (next) {
      var tiers = Object.assign({}, next.preferences.kvk && next.preferences.kvk.tiers);
      if (tier === null || tier === 2) delete tiers[name]; else tiers[name] = tier;
      storeKvk(next, 'tiers', tiers);
    });
  }
  // A record marks the pet as tamed (missing fields stay unread); null forgets it.
  function setPet(key, record, source, expected) {
    valid(id(key));
    var next = null;
    if (record !== null) {
      valid(object(record) && Object.keys(record).every(function (field) { return PET.fields.includes(field); }));
      next = { level: null, advanced: false };
      PET.fields.forEach(function (field) { if (record[field] !== undefined) next[field] = copy(record[field]); });
      // The Advance only exists at a level cap, so any other level clears it.
      valid(typeof next.advanced === 'boolean');
      if (next.advanced && (next.level === null || next.level % 10 !== 0)) next.advanced = false;
      valid(petRecord(next));
    }
    return transaction(function (value) {
      if (!value.pets) value.pets = { roster: {}, provenance: {} };
      if (next === null) {
        delete value.pets.roster[key]; delete value.pets.provenance[key];
        if (value.pets.refine && Object.hasOwn(value.pets.refine, key)) { delete value.pets.refine[key]; delete value.pets.refineProvenance[key]; if (!Object.keys(value.pets.refine).length) { delete value.pets.refine; delete value.pets.refineProvenance; } }
        return;
      }
      if (same(value.pets.roster[key], next)) return;
      value.pets.roster[key] = next; value.pets.provenance[key] = { source: source || 'manual', at: new Date().toISOString() };
    }, expected);
  }
  function research() {
    var section = snapshot().research || { levels: {}, provenance: {} };
    return { levels: copy(section.levels), provenance: copy(section.provenance), speed: section.speed === undefined ? null : section.speed };
  }
  // Research levels by key ({ a1001: 3 }); null forgets a level, so it reads as unread again.
  function setResearch(levels, source, expected) {
    valid(object(levels) && Object.keys(levels).every(function (key) { return researchKey(key) && (levels[key] === null || researchLevel(levels[key])); }));
    return transaction(function (value) {
      if (!value.research) value.research = { levels: {}, provenance: {} };
      var at = new Date().toISOString();
      Object.keys(levels).forEach(function (key) {
        if (levels[key] === null) { delete value.research.levels[key]; delete value.research.provenance[key]; return; }
        if (value.research.levels[key] === levels[key]) return;
        value.research.levels[key] = levels[key]; value.research.provenance[key] = { source: source || 'manual', at: at };
      });
    }, expected);
  }
  // The research speed (%) as the game shows it; null forgets it.
  function setResearchSpeed(speed, expected) {
    valid(speed === null || percent(speed));
    return transaction(function (value) {
      if (!value.research) value.research = { levels: {}, provenance: {} };
      if (speed === null) delete value.research.speed; else value.research.speed = speed;
    }, expected);
  }
  function islandBuffs() {
    var section = read().island;
    return section ? copy(section) : { buffs: {}, provenance: {} };
  }
  function buildings() {
    var section = snapshot().buildings || { levels: {}, provenance: {} };
    return { levels: copy(section.levels), provenance: copy(section.provenance) };
  }
  // A level records the building; null forgets it, which is the same as not counted yet.
  function setBuilding(key, level, source, expected) {
    valid(id(key) && (level === null || buildingLevel(level)));
    return transaction(function (value) {
      if (!value.buildings) value.buildings = { levels: {}, provenance: {} };
      if (level === null) { delete value.buildings.levels[key]; delete value.buildings.provenance[key]; return; }
      if (value.buildings.levels[key] === level) return;
      value.buildings.levels[key] = level; value.buildings.provenance[key] = { source: source || 'manual', at: new Date().toISOString() };
    }, expected);
  }
  // Several levels in one write, as when every building is set to the same level.
  function setBuildings(levels, source, expected) {
    valid(object(levels) && Object.keys(levels).every(function (key) { return id(key) && (levels[key] === null || buildingLevel(levels[key])); }));
    return transaction(function (value) {
      if (!value.buildings) value.buildings = { levels: {}, provenance: {} };
      var facts = { source: source || 'manual', at: new Date().toISOString() };
      Object.keys(levels).forEach(function (key) {
        if (levels[key] === null) { delete value.buildings.levels[key]; delete value.buildings.provenance[key]; }
        else if (value.buildings.levels[key] !== levels[key]) { value.buildings.levels[key] = levels[key]; value.buildings.provenance[key] = copy(facts); }
      });
    }, expected);
  }
  // Upgrade priorities: tiers {building: 1 lead, 2 keep up, 3 spare, 0 skip} and a tie-break order.
  function setBuildingPriorities(change) {
    valid(object(change) && Object.keys(change).every(function (key) { return key === 'tiers' || key === 'order'; }));
    return transaction(function (next) {
      var current = Object.assign({}, next.preferences.buildings);
      if (change.tiers) current.tiers = Object.assign({}, current.tiers, change.tiers);
      if (change.order) current.order = change.order.slice();
      next.preferences.buildings = current;
    });
  }
  // The account's part in its alliance, which the upgrade priority page orders by; null forgets it.
  function priority() { var saved = snapshot().preferences.priority || {}; return { role: saved.role || null, goals: copy(saved.goals || []) }; }
  // Each part of preferences.priority is absent when unset, and the section when both are.
  function writePriority(next, key, value) {
    var section = Object.assign({}, next.preferences.priority);
    if (value === null) delete section[key]; else section[key] = value;
    if (Object.keys(section).length) next.preferences.priority = section; else delete next.preferences.priority;
  }
  function setPriorityRole(role) {
    valid(role === null || PRIORITY_ROLES.includes(role));
    return transaction(function (next) { writePriority(next, 'role', role); });
  }
  // The whole goal list, in the player's order; an empty list forgets it.
  function setPriorityGoals(list, expected) {
    valid(goals(list));
    return transaction(function (next) { writePriority(next, 'goals', list.length ? copy(list) : null); }, expected);
  }
  function seasonal(occurrence) {
    valid(id(occurrence));
    return copy((snapshot().seasonal || {})[occurrence] || null);
  }
  function setSeasonal(occurrence, record, expected) {
    valid(id(occurrence) && (record === null || seasonalRecord(record)));
    return transaction(function (value) {
      value.seasonal = Object.assign({}, value.seasonal);
      if (record === null) delete value.seasonal[occurrence]; else value.seasonal[occurrence] = copy(record);
      if (!Object.keys(value.seasonal).length) delete value.seasonal;
    }, expected);
  }
  function kingdom() {
    return copy(snapshot().preferences.kingdom || { position: null, generation: null, truegold: null, warAcademy: null });
  }
  function setKingdom(profile, expected) {
    valid(kingdomProfile(profile));
    return transaction(function (value) { value.preferences.kingdom = copy(profile); }, expected);
  }
  function training() {
    var value = snapshot(), section = value.training || { facts: {}, provenance: {} };
    var plans = value.preferences.training || {};
    return { facts: copy(section.facts), provenance: copy(section.provenance), buff: Boolean(plans.buff), position: plans.position || null, highKing: Boolean(plans.highKing), mobilize: Boolean(plans.mobilize) };
  }
  // A value records the fact; null forgets it, which is the same as not counted yet.
  function setTraining(key, fact, source, expected) {
    valid(TRAINING.includes(key) && (fact === null || trainingFact(key, fact)));
    return transaction(function (value) {
      if (!value.training) value.training = { facts: {}, provenance: {} };
      if (fact === null) { delete value.training.facts[key]; delete value.training.provenance[key]; return; }
      if (value.training.facts[key] === fact) return;
      value.training.facts[key] = fact; value.training.provenance[key] = { source: source || 'manual', at: new Date().toISOString() };
    }, expected);
  }
  // Plans, not facts: the 3,000-gem capacity buff, your castle position, the High King and Mobilize. null or false turns one off.
  function setTrainingPlan(key, plan) {
    valid(Object.hasOwn(TRAINING_PLANS, key) && (plan === null || plan === false || TRAINING_PLANS[key].includes(plan)));
    return transaction(function (value) {
      var plans = Object.assign({}, value.preferences.training);
      if (plan === null || plan === false) delete plans[key]; else plans[key] = plan;
      if (Object.keys(plans).length) value.preferences.training = plans; else delete value.preferences.training;
    });
  }
  function setTrainingBuff(on) { valid(typeof on === 'boolean'); return setTrainingPlan('buff', on); }
  function governorSpec(kind) { valid(Object.hasOwn(GOVERNOR, kind)); return GOVERNOR[kind]; }
  function governor(kind, known) {
    var spec = governorSpec(kind), section = (known || snapshot())[spec.section], levels = {};
    spec.ids.forEach(function (id) { levels[id] = section.status === 'tracked' && Object.hasOwn(section[spec.field], id) ? section[spec.field][id].level : null; });
    return levels;
  }
  function governorLevels(spec, levels) { valid(object(levels) && Object.keys(levels).every(function (id) { return spec.ids.includes(id) && (levels[id] === null || governorLevel(spec, levels[id])); })); }
  function writeGovernor(next, spec, levels, facts) {
    var section = next[spec.section];
    if (section.status !== 'tracked') { section.status = 'tracked'; section[spec.field] = {}; section.provenance = {}; }
    Object.keys(levels).forEach(function (id) {
      if (levels[id] === null) { delete section[spec.field][id]; delete section.provenance[id]; }
      else if (!Object.hasOwn(section[spec.field], id) || section[spec.field][id].level !== levels[id]) { section[spec.field][id] = { level: levels[id] }; section.provenance[id] = copy(facts); }
    });
  }
  function setGovernor(kind, levels, source) {
    var spec = governorSpec(kind);
    governorLevels(spec, levels);
    return transaction(function (next) { writeGovernor(next, spec, levels, { source: source || 'manual', at: new Date().toISOString() }); });
  }
  /* Upgrades made in game: the new levels and what the bag holds after them, in one write,
     so the save never shows the levels without the spend. */
  function applyGovernor(kind, levels, balances, source) {
    var spec = governorSpec(kind);
    governorLevels(spec, levels);
    valid(object(balances) && Object.keys(balances).every(function (key) { return id(key) && (balances[key] === null || count(balances[key])); }));
    return transaction(function (next) {
      var facts = { source: source || 'plan', at: new Date().toISOString() };
      writeGovernor(next, spec, levels, facts);
      Object.keys(balances).forEach(function (key) {
        next.inventory[key] = balances[key] === null ? { amount: null, status: 'unknown', provenance: null } : { amount: balances[key], status: 'confirmed', provenance: copy(facts) };
      });
    });
  }
  function setGovernorPreference(key, value) {
    valid(Object.hasOwn(GOVERNOR_PREFS, key));
    return transaction(function (next) { next.preferences.governor = Object.assign({}, next.preferences.governor); if (value === undefined) delete next.preferences.governor[key]; else next.preferences.governor[key] = value; });
  }
  function resetGovernor(expected) {
    return transaction(function (next) {
      var blank = empty();
      next.governorGear = blank.governorGear; next.governorCharms = blank.governorCharms; delete next.preferences.governor;
    }, expected);
  }
  function legacy(input, engine) {
    valid(object(input) && input.version === 1 && object(input.pieces) && object(input.resources));
    PIECES.forEach(function (key) { valid(piece(input.pieces[key]) && input.pieces[key].quality !== null && input.pieces[key].level !== null && input.pieces[key].mastery !== null); });
    Object.keys(ITEMS).forEach(function (key) { valid(count(input.resources[key])); });
    var normal = engine ? engine.normaliseState(input) : copy(input);
    normal.parts = input.parts || null;
    return normal;
  }
  function project(value, engine) {
    var result = engine.normaliseState(Object.assign(engine.defaults(), value.preferences.heroGear));
    Object.keys(value.heroGear.pieces).forEach(function (key) { result.pieces[key] = engine.normalisePiece(value.heroGear.pieces[key]); });
    Object.keys(ITEMS).forEach(function (key) { var entry = value.inventory[ITEMS[key]]; result.resources[key] = entry && entry.status === 'confirmed' ? entry.amount : 0; });
    var xp = result.resources.xp;
    result.parts = value.heroGear.parts || { ten: Math.floor(xp % 100 / 10), hundred: Math.floor(xp / 100), remainder: xp % 10 };
    return result;
  }
  function writeHeroGear(input, engine, options) {
    options = options || {};
    var next = snapshot(), before = project(next, engine), normal = engine.normaliseState(input), at = new Date().toISOString();
    var source = options.source || 'manual';
    if (options.expectedRevision !== undefined && options.expectedRevision !== next.revision) throw new Error('Player ledger changed in another tool');
    var facts = { source: source, at: at };
    Object.keys(ITEMS).forEach(function (key) {
      if (options.all || options.resource === key || normal.resources[key] !== before.resources[key]) next.inventory[ITEMS[key]] = { amount: normal.resources[key], status: 'confirmed', provenance: copy(facts) };
    });
    var xpEntry = next.inventory[ITEMS.xp];
    if (xpEntry && xpEntry.status === 'confirmed') {
      var xp = xpEntry.amount, supplied = input.parts;
      next.heroGear.parts = supplied && count(supplied.ten) && count(supplied.hundred) && count(supplied.remainder) && supplied.remainder < 10 && supplied.ten * 10 + supplied.hundred * 100 + supplied.remainder === xp ? copy(supplied) : { ten: Math.floor(xp % 100 / 10), hundred: Math.floor(xp / 100), remainder: xp % 10 };
    }
    PIECES.forEach(function (key) {
      if (options.all || options.piece === key || !same(normal.pieces[key], before.pieces[key])) { next.heroGear.pieces[key] = copy(normal.pieces[key]); next.heroGear.provenance[key] = copy(facts); }
    });
    PREFS.forEach(function (key) { next.preferences.heroGear[key] = copy(normal[key]); });
    if (options.records) options.records.forEach(function (record) {
      if (next.imports.some(function (old) { return old.contentHash === record.contentHash; })) throw new Error('Screenshot already confirmed');
      next.imports.push(copy(record));
      Object.keys(record.itemDelta).forEach(function (key) { next.heroGear.pieces[key] = copy(record.itemDelta[key].after); next.heroGear.provenance[key] = { source: 'screenshot', at: at, importId: record.id }; });
    });
    return commit(next, next.revision);
  }
  // A capture or Bonus Overview can add unconfirmed rows to an existing import.
  function applyImport(record, expected, reversible) {
    const previous = snapshot();
    const at = record?.sourceType === 'capture' ? record.at : new Date().toISOString();
    const change = applyRecord(previous, record, { expected, reversible: !!reversible, at });
    const saved = commit(change.snapshot, previous.revision, null, true);
    return reversible ? change.receipt : saved;
  }
  function undoImport(undo) {
    const previous = snapshot();
    const { snapshot: next, restored, skipped, balances, source } = undoRecord(previous, undo, { at: new Date().toISOString() });
    // Drop the balance history entries for the facts actually restored.
    var log;
    if (balances.size) {
      log = readHistory();
      log.entries = log.entries.filter(function (entry) {
        var delta = balances.get(entry.id);
        return !delta || entry.at !== undo.at || entry.source !== source || entry.before !== delta.before || entry.after !== delta.after;
      });
    }
    commit(next, previous.revision, log, true);
    return { count: restored, skipped };
  }
  function migrate() { return snapshot(); }
  // The whole save with its inventory history, as exported; importJSON restores both, so undo can too.
  function backup() { var out = snapshot(); out.history = { schemaVersion: 1, entries: readHistory().entries.filter(historyEntry) }; return out; }
  function importJSON(input, engine, expected) {
    var data = typeof input === 'string' ? JSON.parse(input) : input;
    if (data && data.format === 'kingshot-player') {
      // The file's history travels beside the save, never inside it. Files exported before it
      // was included have none: the local history is kept and the import recorded as a change.
      var save = Object.assign({}, data), log = save.history;
      delete save.history;
      if (log !== undefined) validHistory(log);
      var next = validate(save), old = snapshot();
      if (expected !== undefined && expected !== old.revision) throw new Error('Player ledger changed in another tool');
      return commit(next, old.revision, log);
    }
    return writeHeroGear(legacy(data, engine), engine, { all: true, source: 'file', expectedRevision: expected });
  }
  if (events && events.addEventListener) events.addEventListener('storage', function (event) {
    if (event.key === ledgerKey && (!event.storageArea || event.storageArea === storage)) { try { current = read(); notify(); } catch (error) { if (events.dispatchEvent && typeof CustomEvent === 'function') events.dispatchEvent(new CustomEvent('player-ledger:error', { detail: error.message })); } }
  });
  return { seasonal: seasonal, setSeasonal: setSeasonal, kingdom: kingdom, setKingdom: setKingdom, snapshot: snapshot, balance: balance, setBalance: setBalance, setHeroGearPart: setHeroGearPart, combat: combat, setCombat: setCombat, heroes: heroes, setHero: setHero, masters: masters, setMaster: setMaster, pets: pets, setPet: setPet, setPetRefine: setPetRefine, kvk: kvk, setKvkTier: setKvkTier, setKvkPlan: setKvkPlan, research: research, setResearch: setResearch, setResearchSpeed: setResearchSpeed, islandBuffs: islandBuffs, buildings: buildings, setBuilding: setBuilding, setBuildings: setBuildings, setBuildingPriorities: setBuildingPriorities, priority: priority, setPriorityRole: setPriorityRole, setPriorityGoals: setPriorityGoals, training: training, setTraining: setTraining, setTrainingPlan: setTrainingPlan, setTrainingBuff: setTrainingBuff, governor: governor, setGovernor: setGovernor, applyGovernor: applyGovernor, setGovernorPreference: setGovernorPreference, resetGovernor: resetGovernor, subscribe: function (listener) { listeners.push(listener); return function () { listeners = listeners.filter(function (item) { return item !== listener; }); }; }, migrate: migrate, heroGear: function (engine) { return project(snapshot(), engine); }, writeHeroGear: writeHeroGear, applyImport: applyImport, undoImport: undoImport, importJSON: importJSON, history: history, backup: backup, exportJSON: function () { return JSON.stringify(backup(), null, 2); } };
}

// The exports as one object: the default export, what the page's classic scripts read as
// window.PlayerLedger and what require() returns to the CommonJS checks.
const api = { KEY: KEY, LEGACY_KEY: LEGACY, confirmed: confirmed, ITEMS: copy(ITEMS), GOVERNOR: copy(GOVERNOR), TROOP_TYPES: TYPES.slice(), TRAINING: TRAINING.slice(), COMBAT_STATS: STATS.slice(), HERO: copy(HERO), MASTER: copy(MASTER), PET: copy(PET), REFINE: REFINE.slice(), troopId: troopId, masterEmblemId: masterEmblemId, heroShardId: heroShardId, heroWidgetId: heroWidgetId, widgetChestId: widgetChestId, buildingLevel: buildingLevel, IMPORT_SOURCES: IMPORT_SOURCES.slice(), empty: empty, seasonalRecord: seasonalRecord, validate: validate, validHistory: validHistory, HISTORY_KEY: HISTORY, GOALS: copy(GOALS), goal: goal, create: create };
const exportedITEMS = api.ITEMS;
const exportedGOVERNOR = api.GOVERNOR;
const exportedTROOP_TYPES = api.TROOP_TYPES;
const exportedTRAINING = api.TRAINING;
const exportedCOMBAT_STATS = api.COMBAT_STATS;
const exportedHERO = api.HERO;
const exportedMASTER = api.MASTER;
const exportedPET = api.PET;
const exportedIMPORT_SOURCES = api.IMPORT_SOURCES;
const exportedGOALS = api.GOALS;
// In the browser, the one ledger every script on the page shares, read from this device.
if (typeof window === 'object') {
  let instance;
  api.shared = function () {
    if (!instance) instance = api.create(globalThis.localStorage, globalThis, {
      ledgerKey: slotKey(KEY), historyKey: slotKey(HISTORY), migrateLegacy: slotId() === 'default',
      persistLegacy: () => !isGuest()
    });
    return instance;
  };
  // The ledger the page reads and writes: your save, or a guest sheet's copy once the page has
  // chosen one with use(store) (a store, or a function that makes it).
  let chosen;
  api.use = function (store) { chosen = store; };
  api.current = function () { return chosen === undefined ? api.shared() : typeof chosen === 'function' ? chosen() : chosen; };
}
export { KEY, LEGACY as LEGACY_KEY, confirmed, exportedITEMS as ITEMS, exportedGOVERNOR as GOVERNOR,
  exportedTROOP_TYPES as TROOP_TYPES, exportedTRAINING as TRAINING,
  exportedCOMBAT_STATS as COMBAT_STATS, exportedHERO as HERO, exportedMASTER as MASTER,
  exportedPET as PET, troopId, masterEmblemId, heroShardId, heroWidgetId, widgetChestId,
  buildingLevel, exportedIMPORT_SOURCES as IMPORT_SOURCES, empty, seasonalRecord, validate,
  validHistory, HISTORY as HISTORY_KEY, exportedGOALS as GOALS, goal, create };
export { captureTarget, captureObservation };
export { api as default, api as 'module.exports' };
