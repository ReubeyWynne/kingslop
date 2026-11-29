/* Pet List — the popover from the Pets screen's "Pet List" button: one portrait
   per tamed pet with "Lv. N" across its top. Portraits carry no names, so each
   pet is told by its portrait's colour signature against references taken
   from the owner's screenshot (.dsh/import-fixtures/pet-list.jpg, extracted by
   `node .dsh/import-signatures.cjs pet-list pet-list`). The level is read
   from an enlarged crop of the portrait's top strip.

   Needs the dock's tools: tools.pixels (the shot at 360px wide) and
   tools.readRegions(boxes). */
(function (root, factory) {
  var deps = typeof module === 'object' && module.exports
    ? [require('../ocr-text.js'), require('../screen-import-core.js')]
    : [root.OcrText, root.ScreenImport];
  var api = factory(deps[0], deps[1]);
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function (T, S) {
  'use strict';

  var REFS = [
    // pet-list, tile 0
    { id: 'lion', label: 'Lion', sig: '734743c86fc8ea7853964ea7c85a65412422764fdab85532765c85b75a55523964866755cb9ca8da7e96a64633635cb9643b97febfecc96953954a54646b97a86a86ca7b96964732a54b65748743543543643975632944a5494485a633864a86b9675473394484463385b533622522411422633633532954' },
    // pet-list, tile 1
    { id: 'grizzly-bear', label: 'Grizzly Bear', sig: '855987a87db8854a98a87d84f95d95963754864864c98c97b64e95fa6e95a74421421532a97fcae95fa6fa6e95b86865311db9fecfecea7e95e85d84a75b98ba8dbaecaecada8c74c74a63743976a87b98b98b98b86a53942831742543654654755865854731621842954743654754865854521520732c85' },
    // pet-list, tile 2
    { id: 'moose', label: 'Moose', sig: '2ad38a655864c97754a99a86a752792ad588975da7da7b86b86b86a7565549b678b86b86b86b86b86975754755666a75a75a75a75754854754643866367965964964643321743643633ba928b643854754421532533422987dba2ad433643533532643543a87cb9cba2ad356422432533432a87ba9ba9cba' },
    // pet-list, tile 3
    { id: 'cheetah', label: 'Cheetah', sig: '478344da3fb4863467988ba7da3b83799686fe5fe5a9549abbadcada3eb4876983983983ed7febed8da4d93da3865321210775eedfecdc8da4da3c93865a97875ba9ccaedbca8c94c82a61677a98986a98ba8ba8ba8a7496185129b876865876986dcbba88527429512ad898a98a98ba8cb9875875976963' },
    // pet-list, tile 4
    { id: 'bison', label: 'Bison', sig: '324334224223224324335223224323223223223111112223224223112224112112112211211111212223101213232212644a76a77855312212212111211854d98ea8743b76745423323212111754744d97522a76533222212212344533b86c87ea8c863232122112117c8333743643854643212111111111' },
    // pet-list, tile 5
    { id: 'lynx', label: 'Lynx', sig: '6a7b95fd9ec8b74964d96eb7d96632585642fc7b74311543543963ea6a85685753fdab74753b98baaa75c85ea7897754766edba86865b85a74a53ea7887876ba9edc987a86b85a63963b84675b98866b98865755865965b74b74685865876987ba8b98a87876b969766a7876a98b98a97876a87dbab98edb' },
    // pet-list, tile 6
    { id: 'gray-wolf', label: 'Gray Wolf', sig: 'ccc556556666445444556667445bbbaaa33455655633356677755655699a778556567666456689aaa445556666333222223dddeeecccaaabbbccc666333444aaaeeefeeffffeeeeeeeeccccbbcbbdddeedeeeccceddeeeedd777999666a99aaa888aaadddcccccc767988aaa999999aaa988888a99aaa334' }
  ];
  var MATCH = 0.085, MARGIN = 0.02, MAX_LEVEL = 100;

  function white(d, i) { return d[i] > 238 && d[i + 1] > 234 && d[i + 2] > 226; }

  // The popover is the tallest near-white block on the screen; its portraits
  // are the square non-white runs inside it.
  function findTiles(px) {
    var w = px.width, h = px.height, d = px.data;
    var bands = S.runs(h, w, 0.4, function (y, x) { return white(d, (y * w + x) * 4); }, 2, h);
    var blocks = [];
    bands.forEach(function (b) {
      var last = blocks[blocks.length - 1];
      if (last && b[0] - last[1] < w * 0.2) last[1] = b[1]; else blocks.push(b.slice());
    });
    var block = blocks.filter(function (b) { return b[1] - b[0] > w * 0.25; }).sort(function (a, b) { return (b[1] - b[0]) - (a[1] - a[0]); })[0];
    if (!block) return [];
    var y0 = block[0], y1 = block[1];
    var span = S.runs(w, y1 - y0, 0.2, function (x, j) { return white(d, ((y0 + j) * w + x) * 4); }, w * 0.3, w);
    if (!span.length) return [];
    var x0 = span[0][0], x1 = span[span.length - 1][1], tiles = [];
    S.runs(y1 - y0, x1 - x0, 0.3, function (i, j) { return !white(d, ((y0 + i) * w + x0 + j) * 4); }, w * 0.1, w * 0.2).forEach(function (r) {
      S.runs(x1 - x0, r[1] - r[0], 0.5, function (i, j) { return !white(d, ((y0 + r[0] + j) * w + x0 + i) * 4); }, w * 0.1, w * 0.2).forEach(function (c) {
        tiles.push({ x: x0 + c[0], y: y0 + r[0], w: c[1] - c[0], h: r[1] - r[0] });
      });
    });
    return tiles;
  }

  // The face, below the level label.
  function signature(px, tile) { return S.signature(px, { x: tile.x + tile.w * 0.1, y: tile.y + tile.h * 0.32, w: tile.w * 0.8, h: tile.h * 0.6 }); }
  function identify(sig) { return S.identify(sig, REFS, MATCH, MARGIN); }

  function popover(px, tiles) {
    var rows = new Map();
    tiles.forEach(function (tile) { rows.set(tile.y, (rows.get(tile.y) || 0) + 1); });
    return tiles.some(function (tile) { return tile.y + tile.h > px.height * 0.73; }) &&
      Array.from(rows.values()).some(function (n) { return n === 4; }) &&
      tiles.every(function (tile) {
        var centre = (tile.x + tile.w / 2) / px.width;
        return [0.16, 0.33, 0.50, 0.67].some(function (x) { return Math.abs(centre - x) < 0.045; });
      });
  }
  function matches(px, tools, tiles) {
    var refs = S.refsWith(REFS, tools.art && tools.art.refs && tools.art.refs.pets);
    return S.matchTiles(tiles, function (tile) { return signature(px, tile); }, refs, MATCH, MARGIN);
  }

  // The isolated portrait header has one level, optionally with a known
  // label and the game's upgrade arrow. Two numbers do not identify a level.
  function level(words, aliases) {
    var text = T.labelText(words.join(' ')).replace(/\s*[↑⬆▲]\s*$/, '').trim();
    var labels = (aliases || ['Lv.', 'Lv']).map(function (word) { return T.labelText(word).replace(/[.:\s]+$/, ''); });
    var hit = /([0-9oil|]{1,3})$/.exec(text), digits;
    if (hit) {
      // The level badge's separator is often read as a colon or a dash.
      var before = text.slice(0, hit.index), prefix = before.replace(/[.:\s-]+$/, '').replace(/^ly$/, 'lv');
      if ((!before || labels.indexOf(prefix) !== -1) && /\d/.test(hit[1])) digits = hit[1];
    } else {
      var suffix = /^([0-9oil|]{1,3})\s*([级級])$/.exec(text);
      if (suffix && labels.indexOf(suffix[2]) !== -1 && /\d/.test(suffix[1])) digits = suffix[1];
    }
    var n = digits ? T.parseCount(digits.replace(/i/g, '1')) : null;
    return n !== null && n >= 1 && n <= MAX_LEVEL ? n : null;
  }

  var adapter = {
    id: 'pet-list',
    sourceType: 'pets',
    layout: 'grid',
    detect: function (p) {
      var text = p.rows.map(function (r) { return r.text; }).join(' ');
      return S.label(p, text, 'pet-list', ['Pet List']) &&
        S.label(p, text, 'pet-adventure', ['Adventure']) ? 0.8 : 0;
    },
    probe: function (px, tools) {
      var w = px.width, h = px.height;
      if (h < w * 1.3 || h > w * 3.5) return 0;
      // The portrait grid has a white left gutter just above the bottom buttons.
      var x = Math.round(w * 0.07), hits = 0;
      for (var y = Math.round(h * 0.65); y < h * 0.94; y += 8) if (white(px.data, (y * w + x) * 4)) hits++;
      if (hits < 5) return 0;
      var tiles = findTiles(px);
      if (!popover(px, tiles)) return 0;
      var hit = matches(px, tools || {}, tiles);
      if (tools) tools.pets = hit;
      return !hit.ambiguous && hit.found.length >= 2 && hit.found.every(function (f) { return f.match.dist <= 0.055 && f.match.gap >= 0.025; })
        ? { score: 0.94, found: hit.found } : 0;
    },
    read: function (p, tools, evidence) {
      if (!tools || !tools.pixels || !tools.readRegions) return [];
      var px = tools.pixels, found = evidence ? evidence.found : (tools.pets || matches(px, tools, findTiles(px))).found;
      if (!found.length) return [];
      var aliases = S.labels(p, 'level', ['Lv.', 'Lv']);
      var boxes = found.map(function (f) { var t = f.tile; return S.fraction({ x: t.x + t.w * 0.3, y: t.y, w: t.w * 0.7, h: t.h * 0.3 }, px); });
      return tools.readRegions(boxes).then(function (reads) {
        return found.map(function (f, i) {
          var value = level((reads[i] || []).map(function (it) { return String(it.text || ''); }), aliases);
          return {
            target: 'pet', id: f.match.id, label: f.match.label, value: value, unit: 'level',
            confidence: value === null ? 0 : Math.max(0, 0.95 - f.match.dist * 2), min: 1, max: MAX_LEVEL,
            crop: S.fraction(f.tile, px), note: ''
          };
        });
      });
    },
    findTiles: findTiles, signature: signature, identify: identify, level: level, refs: function () { return REFS.slice(); }
  };

  S.register(adapter);
  return adapter;
});
