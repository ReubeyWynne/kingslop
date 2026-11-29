/* A Governor Profile places three gear cards on each side of the governor.
   Card and charm appearance identify the levels. Reviewed values go to
   governor gear and charms in the active player ledger. */
(function (root, factory) {
  var deps = typeof module === 'object' && module.exports
    ? [require('../governor-ocr.js'), require('../screen-import-core.js'), require('../../_data/governor.json')]
    : [root.GovernorOCR, root.ScreenImport, root.GovernorData];
  var here = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : null;
  var descriptors = here && new URL('../governor-import-art.bin', here);
  if (descriptors) descriptors.search = new URL(here).search;
  var api = factory(deps[0], deps[1], deps[2], descriptors);
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function (O, S, data, url) {
  'use strict';

  var SLOTS = { hat: 'Hat', amulet: 'Amulet', armour: 'Armour', trousers: 'Trousers', ring: 'Ring', staff: 'Staff' };
  var TIERS = { green: 'Green', blue: 'Blue', purple: 'Purple', gold: 'Gold', red: 'Red' };
  // Read at up to this width; the reader trims the frame and works at GovernorOCR.WIDTH.
  var LARGEST = 2400;
  var descriptors;
  function art() {
    return descriptors || (descriptors = fetch(url).then(function (res) {
      if (!res.ok) throw new Error('Could not load Governor Profile descriptors');
      return res.arrayBuffer();
    }).then(O.decodeDescriptors).catch(function (error) { descriptors = null; throw error; }));
  }

  // The match is calculated in the frame trimmed to the game at 720px wide.
  // Map that back to the original screenshot for the stored evidence.
  function crop(source, result, box, pad) {
    if (!box) return null;
    var frame = result.frame, scale = (frame.x1 - frame.x0) / result.image.width;
    var x = Math.max(0, box.x0 - pad), y = Math.max(0, box.y0 - pad);
    return S.fraction({
      x: frame.x0 + x * scale, y: frame.y0 + y * scale,
      w: (Math.min(result.image.width, box.x1 + pad) - x) * scale,
      h: (Math.min(result.image.height, box.y1 + pad) - y) * scale
    }, source);
  }

  // A gear level as the game names it: Purple T1 2★.
  function gearName(value, tr) {
    if (value === 0) return tr('gov.notCrafted', 'not crafted');
    var row = data.gear.levels[value - 1];
    if (!row) return '';
    return tr('gov.tier.' + row.tier, TIERS[row.tier]) + (row.grade ? ' T' + row.grade : '') + ' ' + row.stars + '★';
  }

  // The order the profile is laid out in: row by row, left card then right.
  var ORDER = [];
  O.LEFT.forEach(function (left, row) { ORDER.push(left, O.RIGHT[row]); });

  var adapter = {
    id: 'governor-profile',
    sourceType: 'governor',
    sheet: 'governor',
    layout: 'pieces',
    probe: function (px) {
      var frame = O.geometry(px);
      if (!frame) return 0;
      return art().then(function (templates) {
        return { score: O.find(px, templates, frame), templates: templates };
      });
    },
    detect: function (p) {
      return p.rows.some(function (row) { return S.label(p, row.text, 'governor-profile', ['Governor Profile']); }) ? 0.93 : 0;
    },
    note: function (p, value, tr) {
      if (p.unit !== 'governor-gear' || value === null || value === undefined) return null;
      return gearName(value, tr);
    },
    read: async function (p, tools, evidence) {
      if (!tools || !tools.bitmap) return [];
      var source = tools.imageData(LARGEST);
      if (!evidence && !O.geometry(tools.pixels) && !O.geometry(source)) return [];
      var result = O.read(source, evidence ? evidence.templates : await art()), out = [];
      if (!result.found) return out;
      ORDER.forEach(function (id, n) {
        var piece = data.gear.pieces.find(function (x) { return x.id === id; }), name = SLOTS[piece.slot], gear = result.gear[id];
        var common = { target: 'sheet', sheet: 'governor', min: 0 };
        out.push(Object.assign({ id: 'gov-' + id, label: name, value: gear.level, confidence: gear.confidence, unit: 'governor-gear', max: data.gear.levels.length, y: n * 4, crop: crop(source, result, gear.box, 0) }, common));
        [1, 2, 3].forEach(function (c) {
          var charm = result.charms[id + '-' + c];
          out.push(Object.assign({ id: 'gov-' + id + '-' + c, label: name + ' · ' + c, named: true, value: charm.level, confidence: charm.confidence, unit: 'level', max: data.charms.levels.length, y: n * 4 + c, crop: crop(source, result, charm.box, 3) }, common));
        });
      });
      return out;
    }
  };

  if (S) S.register(adapter);
  return adapter;
});
