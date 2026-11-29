/* screen-import-core.js — the adapter registry behind the shared screenshot
   import (SCREENSHOT-IMPORT.md). Pure: no DOM, no worker. Adapters register
   here; the dock reads a file once, builds a `page` and asks `route` which
   adapter claims it.

   page     = { items, rows, width, height }   (coordinates in the read's preview)
   adapter  = { id, sourceType, detect(page) → 0..1, probe?(pixels, tools) → score or evidence,
                read(page, tools, evidence?) → proposals | Promise<proposals> }
   proposal = { target: 'inventory' | 'pet' | 'gear' | 'sheet', id, value | null,
                confidence 0..1, crop: { x, y, w, h } | Blob, label, note,
                y?, max?, min?, step?, side?, group?, cols?, named? }
   Proposals sharing a group were read from one row: review shows its
   cut-out once, with the values side by side under it, each cols sixths
   wide in the 'table' layout. named says the cut-out already names the
   value, so its label is left to screen readers.
   A 'gear' proposal also carries piece ('inf-helm'), field ('level' or
   'mastery') and quality; a red piece's level is shown as its +N. A 'sheet'
   proposal names the page sheet it fills (sheet: 'battle-report') and the
   field's id; it never reaches the player save. */
(function (root, factory) {
  var api = factory(root.OcrText || (typeof require === 'function' ? require('./ocr-text.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScreenImport = api;
})(typeof window !== 'undefined' ? window : globalThis, function (T) {
  'use strict';

  var adapters = [];

  // Below this, a value is shown as needing a look in review.
  var DOUBT = 0.75;

  function register(adapter) {
    if (!adapter || !adapter.id || typeof adapter.detect !== 'function' || typeof adapter.read !== 'function') throw new Error('Invalid screen adapter');
    adapters = adapters.filter(function (a) { return a.id !== adapter.id; });
    adapters.push(adapter);
    return adapter;
  }

  function page(read) {
    var boxes = T.boxes(read.items);
    return { items: read.items || [], boxes: boxes, rows: T.rows(boxes), width: read.width || 0, height: read.height || 0, art: read.art || null };
  }

  function labels(page, key, defaults) {
    var aliases = page.art && page.art.labels && page.art.labels[key];
    return Array.isArray(aliases) ? defaults.concat(aliases) : defaults;
  }
  function label(page, text, key, defaults) { return T.labelMatch(text, labels(page, key, defaults)); }
  function statLabel(page, text, troop, stat, troopWords, statWords) {
    var phrase = label(page, text, 'ov-' + troop + '-' + stat, []);
    if (phrase) return phrase;
    var who = label(page, text, 'troop-' + troop, troopWords), what = label(page, text, 'stat-' + stat, statWords);
    if (!who || !what) return null;
    var left = who.index < what.index ? who : what, right = left === who ? what : who;
    if (left.index + left.length > right.index) return null;
    var gap = T.labelText(text).slice(left.index + left.length, right.index);
    return /^[\s.'’\u2010-\u2013-]*$/.test(gap) ? { index: left.index, length: right.index + right.length - left.index } : null;
  }

  // The adapter that claims this page most strongly, or null when none is sure.
  function route(p) {
    var best = null, score = 0.5;
    adapters.forEach(function (a) {
      var s = 0;
      try { s = Number(a.detect(p)) || 0; } catch (e) { s = 0; }
      if (s > score) { best = a; score = s; }
    });
    return best ? { adapter: best, score: score } : null;
  }

  // Pixel probes return either a score or the evidence the adapter can reuse
  // to read the claimed regions. Close scores call for the whole-screen read.
  function probe(pixels, tools) {
    var scores = adapters.map(function (a) {
      if (typeof a.probe !== 'function') return 0;
      try { return a.probe(pixels, tools); } catch (e) { return 0; }
    });
    function best(list) {
      var top = null, next = 0;
      list.forEach(function (evidence, i) {
        var score = Number(evidence && typeof evidence === 'object' ? evidence.score : evidence) || 0;
        if (score > (top ? top.score : 0)) {
          next = top ? top.score : 0;
          top = { adapter: adapters[i], score: score, evidence: evidence };
        } else if (score > next) next = score;
      });
      return top && top.score > 0.5 && top.score - next >= 0.04 ? top : null;
    }
    if (!scores.some(function (s) { return s && typeof s.then === 'function'; })) return best(scores);
    return Promise.all(scores.map(function (s) { return Promise.resolve(s).catch(function () { return 0; }); })).then(best);
  }

  // The bounds of a row's words, padded a little, as the cut-out for review.
  function rowCrop(rows, width) {
    var items = [].concat.apply([], rows.map(function (r) { return r.items; }));
    var y0 = Math.min.apply(null, items.map(function (b) { return b.y; }));
    var y1 = Math.max.apply(null, items.map(function (b) { return b.y + b.h; }));
    var pad = Math.round((y1 - y0) * 0.3);
    var top = Math.max(0, y0 - pad);
    return { x: 0, y: top, w: width, h: y1 + pad - top };
  }

  // Icons and portraits carry no text, so screens that show them are told
  // apart by colour: `area` (pixels of an ImageData-like `px`) is sampled as
  // a GRID_W × GRID_H grid of mean RGB, one hex digit per channel, row by row.
  var GRID_W = 10, GRID_H = 8;
  function signature(px, area) {
    var w = px.width, d = px.data, out = [];
    for (var gy = 0; gy < GRID_H; gy++) for (var gx = 0; gx < GRID_W; gx++) {
      var sx = Math.floor(area.x + area.w * gx / GRID_W), ex = Math.max(sx + 1, Math.floor(area.x + area.w * (gx + 1) / GRID_W));
      var sy = Math.floor(area.y + area.h * gy / GRID_H), ey = Math.max(sy + 1, Math.floor(area.y + area.h * (gy + 1) / GRID_H));
      var sum = [0, 0, 0], n = 0;
      for (var y = sy; y < ey; y++) for (var x = sx; x < ex; x++) { var i = (y * w + x) * 4; sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; n++; }
      out.push(Math.round(sum[0] / n / 17), Math.round(sum[1] / n / 17), Math.round(sum[2] / n / 17));
    }
    return out.map(function (v) { return v.toString(16); }).join('');
  }
  function distance(a, b) {
    if (a.length !== b.length) return Infinity;
    var total = 0;
    for (var i = 0; i < a.length; i++) {
      var x = a.charCodeAt(i), y = b.charCodeAt(i);
      total += Math.abs((x > 57 ? x - 87 : x - 48) - (y > 57 ? y - 87 : y - 48));
    }
    return total / a.length / 15;
  }
  // The closest reference ({ id, label, sig }), if it is within `match` and
  // clearly closer (by `margin`) than the next-closest id.
  function identify(sig, refs, match, margin) {
    var best = Object.create(null);
    refs.forEach(function (ref) {
      var dist = distance(sig, ref.sig);
      if (!best[ref.id] || dist < best[ref.id].dist) best[ref.id] = { id: ref.id, label: ref.label, dist: dist };
    });
    var ranked = Object.keys(best).map(function (id) { return best[id]; }).sort(function (a, b) { return a.dist - b.dist; });
    if (!ranked.length || ranked[0].dist > match) return null;
    var gap = ranked[1] ? ranked[1].dist - ranked[0].dist : Infinity;
    if (gap < margin) return null;
    ranked[0].gap = gap;
    return ranked[0];
  }

  // Fixture references govern known IDs. Only additional IDs may come from
  // the generated manifest, and only when it contains screen-format signatures.
  function refsWith(fixture, entries) {
    if (!Array.isArray(entries)) return fixture;
    var ids = new Set(fixture.map(function (ref) { return ref.id; }));
    return fixture.concat(entries.filter(function (ref) {
      return ref && typeof ref.id === 'string' && !ids.has(ref.id) && typeof ref.label === 'string' && /^[a-f0-9]{240}$/.test(ref.sig);
    }));
  }
  function matchTiles(tiles, signatureOf, refs, match, margin) {
    var counts = new Map(), found = [], ambiguous = false;
    tiles.forEach(function (tile) {
      var hit = identify(signatureOf(tile), refs, match, 0);
      if (!hit) return;
      if (hit.gap < margin) { ambiguous = true; return; }
      counts.set(hit.id, (counts.get(hit.id) || 0) + 1);
      found.push({ tile: tile, match: hit });
    });
    var unique = found.filter(function (f) { return counts.get(f.match.id) === 1; });
    return { found: unique, ambiguous: ambiguous || unique.length !== found.length };
  }

  // Runs along one axis where more than `share` of the cross-section hits;
  // only runs between `min` and `max` long are kept.
  function runs(count, length, share, hit, min, max) {
    var out = [], start = -1;
    for (var i = 0; i <= count; i++) {
      var n = 0;
      if (i < count) for (var j = 0; j < length; j++) if (hit(i, j)) n++;
      var on = i < count && n / length > share;
      if (on && start < 0) start = i;
      if (!on && start >= 0) { if (i - start >= min && i - start <= max) out.push([start, i]); start = -1; }
    }
    return out;
  }

  function fraction(box, px) { return { x: box.x / px.width, y: box.y / px.height, w: box.w / px.width, h: box.h / px.height, unit: 'fraction' }; }

  return {
    register: register, route: route, probe: probe, page: page, rowCrop: rowCrop, DOUBT: DOUBT, label: label, labels: labels, statLabel: statLabel,
    signature: signature, identify: identify, runs: runs, fraction: fraction, refsWith: refsWith, matchTiles: matchTiles,
    adapters: function () { return adapters.slice(); },
    get: function (id) { return adapters.filter(function (a) { return a.id === id; })[0] || null; }
  };
});
