/* Hero gear — a hero's overview (four gear tiles in two columns, each with its
   enhancement across the top and forge mastery along the bottom) or one
   piece's detail screen. The overview is known by its tile frames before any
   reading (HeroGearOCR.detect), so the dock skips the whole-screen read and
   each tile's two labels are read on their own, on the WASM engine: they are
   tiny crops, where the GPU path gains nothing and fails most. A detail
   screen is read as words (HeroGearOCR.parse).

   Each piece gives two proposals, enhancement and forge mastery, grouped
   under its tile so the review shows the piece once with both values. A red
   piece's level is shown as its +N; one whose last digit hides under the upgrade arrow
   is flagged for a look. A troop the badge didn't settle falls
   back to the piece last chosen on the hero gear page, flagged for a look.
   Needs the reader's decoded bitmap, tile evidence and readWasm(canvas). */
(function (root, factory) {
  var deps = typeof module === 'object' && module.exports
    ? [require('../hero-gear-ocr.js'), require('../screen-import-core.js')]
    : [root.HeroGearOCR, root.ScreenImport];
  var api = factory(deps[0], deps[1]);
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function (G, S) {
  'use strict';

  var TROOPS = { inf: 'Infantry', cav: 'Cavalry', arc: 'Archer' };
  var SLOTS = { helm: 'Helm', gloves: 'Gloves', chest: 'Chest', boots: 'Boots' };
  var QUALITY = { epic: 'epic', mythic: 'mythic', red: 'red' };

  // Hero overviews are portrait shots; detect() finds the four framed tiles.
  function overview(px) { return px && px.height >= px.width * 1.2 && px.height <= px.width * 3.5 ? G.detect(px) : null; }

  function proposals(piece, i, guessed) {
    var id = piece.troop + '-' + piece.slot, red = piece.quality === 'red';
    var label = TROOPS[piece.troop] + ' ' + SLOTS[piece.slot];
    var sure = piece.failed || guessed || !piece.quality ? 0.5 : 0.95;
    var level = piece.level === null || piece.level === undefined ? null : piece.level - (red ? 100 : 0);
    var mastery = piece.mastery === null || piece.mastery === undefined ? null : piece.mastery;
    var masteryMin = red ? 10 + Math.floor((level || 0) / 20) : 0, masteryMax = piece.quality === 'epic' ? 0 : 20;
    var common = { target: 'gear', piece: id, quality: piece.quality || null, label: label, named: true, crop: piece.crop || null, group: id, groupLabel: label + (QUALITY[piece.quality] ? ' · ' + QUALITY[piece.quality] : '') };
    return [
      Object.assign({ id: 'gear-' + id + '-level', field: 'level', value: level, max: piece.quality === 'epic' ? 80 : 100, unit: 'gear-level', confidence: level === null ? 0 : piece.levelClipped ? 0.5 : sure, y: i * 2 }, common),
      Object.assign({ id: 'gear-' + id + '-mastery', field: 'mastery', value: mastery, min: masteryMin, max: masteryMax, unit: 'gear-mastery', confidence: mastery === null ? 0 : sure, y: i * 2 + 1 }, common)
    ];
  }

  var adapter = {
    id: 'hero-gear',
    sourceType: 'hero-gear',
    layout: 'gear',
    probe: function (px) {
      var tiles = overview(px);
      return tiles ? { score: 0.9, tiles: tiles } : 0;
    },
    // A detail screen names its slot and prints a level.
    detect: function (p) {
      var g = p.heroGear = G.parse(p.items, p.art && p.art.labels);
      return g.slot && g.level !== null ? 0.7 : 0;
    },
    read: async function (p, tools, evidence) {
      var chosen = tools && tools.selected ? String(tools.selected).split('-') : [], pieces;
      if (evidence && tools.bitmap) pieces = await G.overview(tools.bitmap, tools.pixels, evidence.tiles, tools.readWasm);
      else {
        var detail = p.heroGear || G.parse(p.items, p.art && p.art.labels);
        if (detail.rows.length && p.width) detail.crop = S.rowCrop(detail.rows, p.width);
        pieces = [detail];
      }
      return pieces.flatMap(function (piece, i) {
        var guessed = !piece.troop || !piece.slot;
        piece = Object.assign({}, piece, { troop: piece.troop || chosen[0], slot: piece.slot || chosen[1] });
        return TROOPS[piece.troop] && SLOTS[piece.slot] ? proposals(piece, i, guessed) : [];
      });
    }
  };

  S.register(adapter);
  return adapter;
});
