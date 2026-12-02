/* Backpack tiles — the item grid on any Backpack tab. The tiles carry no names,
   only an icon and a count, so items are told apart by their icons: each full
   tile's icon is sampled into a small colour signature and compared with
   references taken from the owner's screenshots (.dsh/import-fixtures/,
   extracted by .dsh/import-signatures.cjs). Only the event items the Town
   Centre bag tracks have references; every other tile is passed over quietly.
   Counts are too small to read at the detector's 800px, so the matched tiles'
   count corners are cut from the original image and read once more, enlarged,
   keeping only the counts' white glyphs.

   Signatures and matching are the core's (js/screen-import-core.js).
   Needs the dock's tools: tools.pixels (the shot at 360px wide, ImageData-like)
   and tools.readRegions(boxes) → Promise<items per box>, boxes as fractions of
   the image. */
(function (root, factory) {
  var deps = typeof module === 'object' && module.exports
    ? [require('../ocr-text.js'), require('../screen-import-core.js')]
    : [root.OcrText, root.ScreenImport];
  var api = factory(deps[0], deps[1]);
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function (T, S) {
  'use strict';

  // The panel the tiles sit on, and how far a pixel must be from it to count
  // as tile. Sampled from 1440px phone captures; tolerant of JPEG noise.
  var PANEL = [221, 203, 183], OFF_PANEL = 45;

  // Icon signatures (ScreenImport.signature): 10 × 8 cells of mean RGB, one hex digit per
  // channel, row by row. Extracted from the fixtures by
  // `node .dsh/import-signatures.cjs backpack-items …`; the comment names the tile they came from.
  // A widget chest also has a `mark`: the signature of its season digit (mark() below), from the same tile.
  var REFS = [
    // other-a2, tile 14
    { id: 'masters-manuscript', label: "Master's Manuscript", sig: 'd82d82d82862a84a71b71d82d82d82d82d82d8245757a986da2b92a72c72e83e83a7346b47c57d68caa6db3cb5e93e9356746b997a9679b69fbb6ca3e9497546b789986cb3dd469e6ae983b7355646b78aba4cb579c59d7bda73752a8377657c57d68c58f58d58bc84651764971a82986779a969aa555ea5' },
    // other-a2, tile 22
    { id: 'advanced-taming-mark', label: 'Advanced Taming Mark', sig: 'd82d72864987765853a62d82d82d82d82a63a86a86a86986876853d82d82d83975a86b84b84a73a84865b72e83a63876b96db7c94da5da5974863e93963655974db9b84db8da4db8974c83a73655975db7a83eb8c93db8976a74c84545765a84a83db6b94a85876964ea5544655865754753754765544753' },
    // other-a2, tile 23
    { id: 'common-taming-mark', label: 'Common Taming Mark', sig: '37b37b37b37b37b37a36836837b37b38c38c38c37946766667777737b38c38c38c36966767777799a99936838c39c37a667777889aaa99999966738b39d468668999bcc9aaabbaab88847938b56777899adde99abbcabc99a468479677999889acd89a9ac78a78956838b45677778856757868a678788467' },
    // other-a2, tile 29
    { id: 'mithril', label: 'Mithril', sig: 'd82d82d82d82d82986cddabb877d82d82d82d82b72963deeacc9ac9abc72e83e83b74bbc9acbcdabbabc998d83e93e93b97aab9ab8ab9bcacbaa9c83e94e93ba9bccbddaccbddacbabac83e94975aab89948a9bb8bd7bd477e94ea48774897896ac9bc9cd8abb84ea4ea567769a58a79aacdacd975ea5fa5' },
    // other-a2, tile 30
    { id: 'forgehammer', label: 'Forgehammer', sig: 'd82d82986ddcedda97b72d82d82d82d82b72ba9a96ccceedcbaa74d82d82e83a86aa8db4cb5ddcedcdcb864d83c83bbab97eb4ec5ca5bb9ccb665653c83987dcbba7c93a97edc998433443e94b83876ddcccbeedccb655443543ea4ea4a63864cbaddc998443443b73fa5d94a74c85532776555443653ea5' },
    // other-a3, tile 1
    { id: 'mythic-hero-shard', label: 'Mythic hero shard', sig: 'd82d82d82b62b62b61d82d82d82d82d82d82b72ea7fc9ea5b73b62b72d82e83e83b62ea6eb6eb6eb5ea5d84d82e93e93962d94eb5eb5eb5ea5c84d83e93a62b72ea4ea4ea5ea4ea4b62c83b73e93ea4ea4ea4ea4ea4ea4e94c84b62d83ea3ea3ea3ea3e93d83c95d94c84842d82e93e93e93d84852b84fa5' },
    // other-a3, tile 2
    { id: 'epic-hero-shard', label: 'Epic hero shard', sig: '76d76d76c65a66a65a76c76d76d76d87d87d66bcbfdcfb9e87c76b66b87d87d87d76bcafcafcafc9fb9f98d76b87d87d549a8eb9fb9fb9fb8f98d77c87c65a86cb8fb8fb8fb8fa8f75c77c76ba7fa7fa7fa7fa7fa7fa7f97e87c65b96e96e96e96e96e96e86e98d87c77b43886e86e86e86e87e54876b98e' },
    // other-a3, tile 3
    { id: 'rare-hero-shard', label: 'Rare hero shard', sig: '37b37b37b37a37a26937b37b37b37b38c38c37a9debef8cf59c48a37a38c38c38c48b8cf9df8cf8cf7cf6be37b39c39c2686be7cf7cf7cf7cf6bd38b38c37a48b7cf7cf7cf7cf7cf48c38b38b6bf6cf6cf6cf6cf6cf6cf6bf49b37a5ae6bf6bf6bf6bf5bf5ae6bd49b38b2575ae5bf5bf5bf6be36837a4ad' },
    // resources-a, tile 0
    { id: 'truegold', label: 'Truegold', sig: 'd82d82d72a62852751751851961d82d82a62862a74b85ca6dc8963852c72b73b85b83b83b84c94c95ca5ca6a84a73864975b96edbfecfdafc8ca6a74a74975864974dc9fd9ec8eb7c96a74963b96864864cb8ec9ec8da6b95b73a73864b97753b96ec8eb7ca6b96b84b84653ca7b96a85da7da6b95a84b84' },
    // other-d1, tile 8
    { id: 'hero-widget-chest-gen1', label: 'Gen 1 widget chest', sig: 'c71973b94568679ee789946cdc5c82852457ee78bc48fcb8dc937faa9b9455627dab8bc89bcba9fe8bcbccbcb646938f689ed6ec6ed6ca7a98a99a7446938d755657657548337555987b85766567754653975642853a85997877b74854c95a74874743862b96998a86d95976976a86766b88bbc8ce78b98a',
      mark: 'c71c71d71d71c71c71d71d71d71c71d71d71d71d71d71c71c71d71d71d71d71b61a61951851b93a93983851b62741642753a84cb6ca5da4ec5dd7997643654556446764ee8ff8ff8ff8ff865435925b25a369864ed7ff8ff8ff845826b26b36c38d479864ed7ff8ff825a25b27d38f38e3ae469975ed8dc7' },
    // other-d1, tile 7
    { id: 'hero-widget-chest-gen2', label: 'Gen 2 widget chest', sig: 'a94763aa566756aee79aa36cdc5b83b92543a8368848fbb9dd847f9a9b94a71752c818859bcbb9fe8ccbddbcc735828e578ed6dc6ec6ba798798897456938d755a85658657779775bbbd84765567974973875776973cb8cb9c83b74754ba5973863877863a97999b96a95766556a96b85b88bcc8ce68b88a',
      mark: 'd71d71d71d71d71d71d71d71d71d71b71c71d71d71d71c71c71b71c71c71aa4984752641652884a94aa5aa5873884cc6995221763ba5884774cc6ff7982541221335433a95cb6542a82ec4ea2ea2d92210258431740d92ea2972a60e90e91420641e91e90d81a60850b81761444135961c92c92c92c92c92' },
    // other-d1, tile 6
    { id: 'hero-widget-chest-gen3', label: 'Gen 3 widget chest', sig: '994763aa556756aed79aa36ccb5c93b92433b8267848fba9dd837f999ba4a71752b719969bcba9fe8ccbdcbdc735828e579ed6dc6ed6b96a86988a7446838d755643853656961c91b91d83666557853961851862c91eb2a72b82754766874a72a84b84b72c82988b96963975976b94a74966bcc9ce68b88a',
      mark: 'd71d71d71d71d71d71d71d71d71d71c71c71d71d71c71c71b71b71c71d71a94763641741863994aa5aa5994752a95cc6221221aa5994774994ee7dc6762220333347212862b93c92ec3a82ea2ea2741124135541862872d92ea2c70e90950111961961751851d91d91a71542146135862c92c92c92a71641' }
  ];
  var MATCH = 0.085, MARGIN = 0.02;

  function off(d, i) { return Math.abs(d[i] - PANEL[0]) + Math.abs(d[i + 1] - PANEL[1]) + Math.abs(d[i + 2] - PANEL[2]) > OFF_PANEL; }

  // Whole tiles only: a row cut by the scroll edge is shorter than a tile and
  // is left for the overlapping screenshot to supply.
  function findTiles(px) {
    var w = px.width, h = px.height, d = px.data, x0 = Math.round(w * 0.06), x1 = Math.round(w * 0.94);
    var rows = S.runs(h, x1 - x0, 0.12, function (y, j) { return off(d, (y * w + x0 + j) * 4); }, w * 0.17, w * 0.23);
    var tiles = [];
    rows.forEach(function (r) {
      var cols = S.runs(w, r[1] - r[0], 0.3, function (x, j) { return off(d, ((r[0] + j) * w + x) * 4); }, w * 0.15, w * 0.25);
      cols.forEach(function (c) { tiles.push({ x: c[0], y: r[0], w: c[1] - c[0], h: r[1] - r[0] }); });
    });
    return tiles;
  }

  // The icon's middle, clear of the count (bottom right) and of the
  // denomination or timer labels some tiles print across the top.
  function signature(px, tile) {
    return S.signature(px, { x: tile.x + tile.w * 0.14, y: tile.y + tile.h * 0.16, w: tile.w * 0.72, h: tile.h * 0.5 });
  }
  function identify(sig) { return S.identify(sig, REFS, MATCH, MARGIN); }
  var fraction = S.fraction;

  function grid(px, tiles) {
    var w = px.width, rows = new Map();
    tiles.forEach(function (tile) {
      if (!rows.has(tile.y)) rows.set(tile.y, []);
      rows.get(tile.y).push(tile);
    });
    return Array.from(rows.values()).filter(function (row) {
      if (row.length !== 4) return false;
      return row.every(function (tile, i) {
        var cx = (tile.x + tile.w / 2) / w, gap = Math.round(tile.x + tile.w + w * 0.02);
        return Math.abs(cx - (0.15 + i * 0.234)) <= 0.035 &&
          !off(px.data, (Math.round(tile.y + tile.h / 2) * w + gap) * 4);
      });
    }).length >= 2;
  }

  // The chest art is similar across generations. The season mark (S2, S3)
  // at the top left of the tile tells them apart: its digit area is compared
  // on its own. In the original icon signature the mark's top is cut off and
  // the S2 and S3 captures differ by only 0.006 there; the digit area alone
  // separates them by 0.06.
  var MARK = 0.05, MARK_GAP = 0.03;
  function mark(px, tile) {
    return S.signature(px, { x: tile.x + tile.w * 0.19, y: tile.y + tile.h * 0.1, w: tile.w * 0.18, h: tile.h * 0.24 });
  }
  function matches(px, tools, tiles) {
    var refs = S.refsWith(REFS, tools.art && tools.art.refs && tools.art.refs.backpack);
    var chests = refs.filter(function (ref) { return /^hero-widget-chest-gen\d+$/.test(ref.id) && ref.mark; })
      .map(function (ref) { return { id: ref.id, label: ref.label, sig: ref.mark }; });
    var scanned = S.matchTiles(tiles, function (tile) { return signature(px, tile); }, refs, MATCH, MARGIN);
    var found = scanned.found.filter(function (f) {
      if (!/^hero-widget-chest-gen\d+$/.test(f.match.id)) return true;
      var seen = S.identify(mark(px, f.tile), chests, MARK, MARK_GAP);
      return seen && seen.id === f.match.id;
    });
    return { found: found, ambiguous: scanned.ambiguous || found.length !== scanned.found.length };
  }

  function count(words) {
    // Specks at the icon's edge can read as a small "1" beside the count. Count
    // digits share one height, so a numeric word under 60% of the tallest is dropped.
    var tallest = Math.max.apply(null, words.map(function (b) { return b.h; }).concat(0));
    words = words.filter(function (b) { return b.h >= tallest * 0.6 || !/\d/.test(T.normalise(b.text)); });
    var first = words.find(function (b) { return /\d/.test(T.normalise(b.text)); });
    if (!first) return null;
    // Ignore an isolated mark from the icon only when it is clearly
    // separated from all the numeric text to its right.
    words = words.filter(function (b) { return first.x - b.x - b.w <= Math.max(b.h, first.h) * 0.75; });
    for (var i = 1; i < words.length; i++) {
      var a = words[i - 1], b = words[i], height = Math.max(a.h, b.h);
      if (Math.abs(a.cy - b.cy) > height * 0.4 || b.x - a.x - a.w > height * 0.5) return null;
    }
    var text = T.normalise(words.map(function (it) { return it.text; }).join(' ')).replace(/\u066c/g, ',').replace(/ *([,.;:']) */g, '$1');
    var value = /\d/.test(text) ? T.parseCount(text) : null;
    return Number.isSafeInteger(value) && value <= 1e15 ? value : null;
  }

  var adapter = {
    id: 'backpack-items',
    sourceType: 'backpack',
    layout: 'grid',
    detect: function (p) {
      var text = p.rows.map(function (r) { return r.text; }).join(' ');
      if (S.label(p, text, 'overview-resources', ['Overview'])) return 0;
      return S.label(p, text, 'backpack-items', ['Backpack']) &&
        S.label(p, text, 'overview-speedups', ['Speedups']) && S.label(p, text, 'backpack-other', ['Other']) ? 0.8 : 0;
    },
    probe: function (px, tools) {
      var w = px.width, h = px.height;
      if (h < w * 1.3 || h > w * 3.5) return 0;
      // The middle gutter exposes the beige panel between the two inner columns.
      var x = Math.floor(w / 2), hits = 0;
      for (var y = Math.round(w * 0.35); y < h; y += 12) if (!off(px.data, (y * w + x) * 4)) hits++;
      if (hits < 8) return 0;
      var tiles = findTiles(px);
      if (!grid(px, tiles)) return 0;
      var hit = matches(px, tools || {}, tiles);
      if (tools) tools.backpack = hit;
      return !hit.ambiguous && hit.found.length && hit.found.every(function (f) { return f.match.dist <= 0.05 && f.match.gap >= 0.025; })
        ? { score: 0.92, found: hit.found } : 0;
    },
    read: function (p, tools, evidence) {
      if (!tools || !tools.pixels || !tools.readRegions) return [];
      var px = tools.pixels, found = evidence ? evidence.found : (tools.backpack || matches(px, tools, findTiles(px))).found;
      if (!found.length) return [];
      var boxes = found.map(function (f) {
        var t = f.tile;
        var box = fraction({ x: t.x + t.w * 0.28, y: t.y + t.h * 0.64, w: t.w * 0.74, h: t.h * 0.34 }, px);
        box.ink = 'white';
        return box;
      });
      return tools.readRegions(boxes).then(function (reads) {
        return found.map(function (f, i) {
          var value = count(reads[i] || []);
          return {
            target: 'inventory', id: f.match.id, label: f.match.label, value: value,
            confidence: value === null ? 0 : Math.max(0, 0.95 - f.match.dist * 2), min: 0, max: 1e15,
            crop: fraction(f.tile, px), note: ''
          };
        });
      });
    },
    findTiles: findTiles, signature: signature, identify: identify, refs: function () { return REFS.slice(); }
  };

  S.register(adapter);
  return adapter;
});
