/* Pet refinement: each tamed pet's six slots (health and lethality per troop), summed across
   pets because the game applies them account-wide. Each slot sits in a band, Common to Legendary,
   whose cap depends on the pet's refinement group (_data/pet_refinement.json, from the client
   tables). A band opens at a pet level. Taming Marks score per mark in KvK. The server rolls the
   slots, so this tracks what the player has and never plans a number of marks. The Pets page
   shows it (js/pages/pet-den.mjs petRefinement), and js/kvk-plan.mjs scores the marks. */
import rules from './event-rules.mjs';
import petPlan from './pet-plan.mjs';
import { REFINE, confirmed } from '../packages/kingshot/ledger/schema.mjs';
import refineData from '../_data/pet_refinement.json' with { type: 'json' };

var TYPES = ['inf', 'cav', 'arc'];
var SLOTS = REFINE;
var MARKS = ['advanced-taming-mark', 'common-taming-mark'];
var REFINE_LEVEL = 10;

// The highest rate any day of `event` pays for one of `id`, with the days that pay it.
function itemRate(event, id) {
  var out = { rate: 0, days: [] };
  rules.days(event).forEach(function (entry) {
    entry.rows.forEach(function (row) {
      (row.items || []).forEach(function (item) {
        if (item.id !== id) return;
        if (item.rate > out.rate) out = { rate: item.rate, days: [entry.day] };
        else if (item.rate === out.rate && !out.days.includes(entry.day)) out.days.push(entry.day);
      });
    });
  });
  return out;
}
/* Refinement: every tamed pet, its slots (null where not read) with each slot's cap and band
   where the cap was read, whether refinement is open (level 10 or more), the highest band its
   level opens and that band's cap, the account totals per troop and stat from the slots read,
   and the marks held with what they score in `event`. */
var BANDS = refineData.bands.map(function (band) { return band.id; });
var GROUP = {};
refineData.groups.forEach(function (group) { group.pets.forEach(function (id) { GROUP[id] = group.caps; }); });
// The band whose cap is `cap` for `pet`, or null when the cap is not one of the pet's.
function bandOf(pet, cap) {
  var caps = GROUP[pet];
  if (!caps) return null;
  var at = caps.findIndex(function (c) { return Math.abs(c - cap) < 0.005; });
  return at === -1 ? null : at;
}
// The highest band that `level` opens: Mythic and Legendary both open at 50.
function topBand(level) {
  var top = null;
  refineData.bands.forEach(function (band, at) { if (level !== null && level >= band.level) top = at; });
  return top;
}
function refinement(snapshot, event) {
  var section = snapshot.pets || { roster: {}, provenance: {} }, saved = section.refine || {};
  var totals = {}, read = 0, open = 0;
  TYPES.forEach(function (t) { totals[t] = { lethality: 0, health: 0 }; });
  var pets = petPlan.PETS.filter(function (pet) { return Object.hasOwn(section.roster, pet.id); }).map(function (pet) {
    var record = section.roster[pet.id], slots = {}, caps = {}, bands = {}, own = saved[pet.id] || {}, count = 0;
    SLOTS.forEach(function (slot) {
      var entry = Object.hasOwn(own, slot) ? own[slot] : null, value = Array.isArray(entry) ? entry[0] : entry, cap = Array.isArray(entry) ? entry[1] : null;
      slots[slot] = value; caps[slot] = cap; bands[slot] = cap === null ? null : bandOf(pet.id, cap);
      if (value !== null) { count += 1; var parts = slot.split('-'); totals[parts[0]][parts[1]] += value; }
    });
    var isOpen = record.level !== null && record.level >= REFINE_LEVEL, top = topBand(record.level);
    if (isOpen) open += 1;
    read += count;
    return { id: pet.id, name: pet.name, generation: pet.generation, level: record.level, open: isOpen, slots: slots, caps: caps, bands: bands, read: count,
      groupCaps: GROUP[pet.id] ? GROUP[pet.id].slice() : null, top: top, topCap: top === null || !GROUP[pet.id] ? null : GROUP[pet.id][top] };
  });
  TYPES.forEach(function (t) { totals[t].lethality = round(totals[t].lethality); totals[t].health = round(totals[t].health); });
  var marks = MARKS.map(function (id) {
    var have = confirmed(snapshot, id), each = itemRate(event, id);
    return { id: id, have: have, rate: each.rate, days: each.days, points: have === null ? null : have * each.rate };
  });
  var points = marks.every(function (m) { return m.points !== null; }) ? marks.reduce(function (sum, m) { return sum + m.points; }, 0) : null;
  return { pets: pets, totals: totals, read: read, open: open, marks: marks, points: points };
}
function round(n) { return Math.round(n * 100) / 100; }

const api = { TYPES: TYPES, SLOTS: SLOTS, MARKS: MARKS, REFINE_LEVEL: REFINE_LEVEL, BANDS: BANDS, bandOf: bandOf, topBand: topBand, itemRate: itemRate, refinement: refinement };
export { TYPES, SLOTS, MARKS, REFINE_LEVEL, BANDS, bandOf, topBand, itemRate, refinement };
export { api as default, api as 'module.exports' };
