/* Bonus Overview — the city's Bonus Overview popup, Military section. Plain
   text rows, one value each, readable at the detector's 800px:

     "Squads' Attack 162.4%"      applies to every troop type
     "Infantry Lethality 205.2%"  one troop type only

   The popup scrolls, so one shot rarely holds all sixteen rows; each shot
   offers only the rows it shows. The other Military rows (march queue,
   capacities, speeds) are left alone.

   Proposals target the Heroes page's lead finder sheet (`sheet:
   'bonus-overview'`), keyed 'ov-{squads|inf|cav|arc}-{stat}'. The page writes
   them into its Bonus Overview table and saves whole rows to the player save. */
(function (root, factory) {
  var deps = typeof module === 'object' && module.exports
    ? [require('../ocr-text.js'), require('../screen-import-core.js')]
    : [root.OcrText, root.ScreenImport];
  var api = factory(deps[0], deps[1]);
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function (T, S) {
  'use strict';

  var ROWS = [
    { key: 'squads', words: ['Squads', 'Squad'], label: 'Squads\'' },
    { key: 'inf', words: ['Infantry'], label: 'Infantry' },
    { key: 'cav', words: ['Cavalry'], label: 'Cavalry' },
    { key: 'arc', words: ['Archer', 'Archers'], label: 'Archer' }
  ];
  var STATS = [
    { key: 'attack', words: ['Attack'], label: 'Attack' },
    { key: 'defense', words: ['Defense', 'Defence'], label: 'Defense' },
    { key: 'lethality', words: ['Lethality'], label: 'Lethality' },
    { key: 'health', words: ['Health'], label: 'Health' }
  ];
  function titled(p) { return p.rows.some(function (r) { return S.label(p, r.text, 'bonus-overview', ['Bonus Overview']); }); }
  function row(p, r) {
    var hits = T.percentHits(r.text), candidates = [];
    if (hits.length !== 1 || hits[0].value < 0 || hits[0].value > 100000) return null;
    ROWS.forEach(function (who) {
      STATS.forEach(function (stat) {
        if (S.statLabel(p, r.text, who.key, stat.key, who.words, stat.words)) candidates.push({ who: who, stat: stat, value: hits[0].value });
      });
    });
    return candidates.length === 1 ? candidates[0] : null;
  }

  var adapter = {
    id: 'bonus-overview',
    sourceType: 'bonus-overview',
    layout: 'table',
    sheet: 'bonus-overview',
    // Above the battle report's 0.85: both have "Infantry Attack 218.5%" rows.
    detect: function (p) {
      var hits = p.bonusOverview = p.rows.map(function (r) { return row(p, r); });
      if (titled(p)) return 0.95;
      return hits.some(function (hit) { return hit && hit.who.key === 'squads'; }) ? 0.9 : 0;
    },
    read: function (p) {
      var seen = new Map(), out = [];
      p.rows.forEach(function (r, i) {
        var at = p.bonusOverview ? p.bonusOverview[i] : row(p, r);
        if (!at) return;
        var id = 'ov-' + at.who.key + '-' + at.stat.key, value = at.value;
        if (seen.has(id)) {
          if (seen.get(id).value !== value) { seen.get(id).value = null; seen.get(id).confidence = 0; }
          return;
        }
        var crop = S.rowCrop([r], p.width);
        out.push({
          target: 'sheet', sheet: 'bonus-overview', id: id, label: at.who.label + ' ' + at.stat.label,
          value: Math.round(value * 10) / 10, unit: 'percent', step: 0.1, min: 0, max: 100000,
          confidence: 0.9, crop: crop, y: crop.y, group: id, cols: 1
        });
        seen.set(id, out[out.length - 1]);
      });
      return out;
    }
  };

  S.register(adapter);
  return adapter;
});
