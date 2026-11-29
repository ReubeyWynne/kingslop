/* Overview: Resources & Speedups — the backpack's summary popup (the chart
   button beside "Backpack"). Pure text rows, readable at the detector's 800px:

     Resources tab   "Bread 207.60M 597.91M"           (Items, In Stock)
     Speedups tab    "General Speedup 17 day(s)20 hr(s)1 min(s)"

   The right-hand In Stock column is already the total (bag items included),
   so each resource takes that figure, and the Items column, where it reads, is
   what of it sits in packs (pack-bread ...). Gold has no items. Speedups become
   minutes per kind. */
(function (root, factory) {
  var deps = typeof module === 'object' && module.exports
    ? [require('../ocr-text.js'), require('../screen-import-core.js')]
    : [root.OcrText, root.ScreenImport];
  var api = factory(deps[0], deps[1]);
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function (T, S) {
  'use strict';

  var RESOURCES = [
    { id: 'bread', words: ['Bread'] },
    { id: 'wood', words: ['Wood'] },
    { id: 'stone', words: ['Stone'] },
    { id: 'iron', words: ['Iron'] }
  ];
  // Gold, read by its English name: the mined labels do not carry it yet.
  var GOLD = [{ id: 'gold', words: ['Gold'] }];
  // Checked in order: "Soldier Training Speedup" must not fall to a looser match.
  var SPEEDUPS = [
    { id: 'speedup-training', words: ['Training'] },
    { id: 'speedup-healing', words: ['Healing'] },
    { id: 'speedup-construction', words: ['Construction'] },
    { id: 'speedup-research', words: ['Research'] },
    { id: 'speedup-learning', words: ['Learning'] },
    { id: 'speedup-general', words: ['General'] }
  ];

  // The Latin/CJK model can substitute simplified characters in a Japanese
  // heading. Only normalise these lookalikes in the two Overview headers.
  function headingForm(text) {
    return T.labelText(text).replace(/資/g, '资').replace(/統/g, '统')
      .replace(/計/g, '计').replace(/[総總稔]/g, '总').replace(/[\sと]/g, '');
  }
  function headingLabel(page, text, key, defaults) {
    if (S.label(page, text, key, defaults)) return true;
    var form = headingForm(text);
    return /[\p{Script=Han}]/u.test(form) &&
      S.labels(page, key, defaults).some(function (label) { return headingForm(label) === form; });
  }

  // Use the mined icon only when the layout identifies two numeric columns
  // in an Overview row but OCR cannot read that row's label.
  var preparedIcons = new WeakMap();
  function resourceIcon(page, row, pixels) {
    var art = page.art && page.art.resourceIcons;
    if (!pixels || !art) return null;
    var refs = preparedIcons.get(art);
    if (!refs) {
      refs = RESOURCES.map(function (spec) {
        var samples = [], hex = art[spec.id] || '';
        if (!/^[\da-f]{2048}$/.test(hex)) return null;
        for (var i = 0; i < 256; i++) {
          var at = i * 8;
          if (parseInt(hex.slice(at + 6, at + 8), 16) > 231) {
            samples.push([i % 16 + 0.5, (i >> 4) + 0.5, parseInt(hex.slice(at, at + 2), 16),
              parseInt(hex.slice(at + 2, at + 4), 16), parseInt(hex.slice(at + 4, at + 6), 16)]);
          }
        }
        return samples.length ? { spec: spec, samples: samples } : null;
      }).filter(Boolean);
      preparedIcons.set(art, refs);
    }
    if (refs.length !== RESOURCES.length) return null;
    var w = pixels.width, h = pixels.height, cy = Math.round(row.cy * h / page.height);
    var data = pixels.data, step = Math.max(1, Math.round(w / 180)), dy = Math.max(1, Math.round(w * 0.009));
    var ranked = refs.map(function (ref) {
      var best = Infinity, samples = ref.samples;
      for (var cx = Math.round(w * 0.095); cx <= w * 0.16; cx += step) {
        for (var y = cy - dy; y <= cy + dy; y += step) {
          for (var size = Math.round(w * 0.068); size <= w * 0.105; size += step) {
            if (y - size / 2 < 0 || y + size / 2 >= h) continue;
            var diff = 0, scale = size / 16, x0 = cx - size / 2, y0 = y - size / 2;
            for (var sample of samples) {
              var k = (Math.floor(y0 + sample[1] * scale) * w + Math.floor(x0 + sample[0] * scale)) * 4;
              diff += Math.abs(data[k] - sample[2]) + Math.abs(data[k + 1] - sample[3]) + Math.abs(data[k + 2] - sample[4]);
            }
            best = Math.min(best, diff / (3 * samples.length));
          }
        }
      }
      return { spec: ref.spec, best: best };
    }).sort(function (a, b) { return a.best - b.best; });
    return ranked[0].best <= 24 && ranked[1].best - ranked[0].best >= 10 ? ranked[0].spec : null;
  }

  function title(p) {
    return p.rows.find(function (r) {
      return r.items.some(function (box) { return headingLabel(p, box.text, 'overview-resources', ['Overview: Resources & Speedups']); }) ||
        headingLabel(p, r.text, 'overview-resources', ['Overview: Resources & Speedups']) ||
        ['Overview', 'Resources', 'Speedups'].every(function (word) { return T.labelMatch(r.text, [word]); });
    });
  }
  function stock(p, heading) {
    return p.boxes.find(function (b) {
      return b.cy > heading.cy && b.cx > p.width * 0.6 && headingLabel(p, b.text, 'overview-stock', ['In Stock', 'Stock']);
    });
  }
  function labelled(p, row, specs) {
    var hits = specs.filter(function (spec) { return S.label(p, row.text, spec.id, spec.words); });
    return hits.length === 1 ? hits[0] : null;
  }
  function proposal(spec, row, page, value, unit) {
    return { target: 'inventory', id: spec.id, value: value, min: 0, max: 1e15,
      confidence: value === null ? 0 : 0.9, label: spec.words[0], crop: S.rowCrop(row, page.width), note: '', unit: unit };
  }
  function distinct(rows) {
    var all = new Map();
    rows.forEach(function (row) {
      if (!all.has(row.id)) all.set(row.id, row);
      else { all.get(row.id).value = null; all.get(row.id).confidence = 0; }
    });
    return Array.from(all.values());
  }
  function durations(p, heading) {
    var aliases = ['day', 'hour', 'minute', 'second'].map(function (unit) { return S.labels(p, 'duration-' + unit, []); });
    return p.rows.flatMap(function (r, i) {
      if (r.cy <= heading.cy) return [];
      var spec = labelled(p, r, SPEEDUPS);
      if (!spec) return [];
      var text = r.items.filter(function (b) { return b.cx >= p.width * 0.55; }).map(function (b) { return b.text; }).join(' ');
      var next = p.rows[i + 1], evidence = [r];
      if (next && next.items.every(function (b) { return b.cx < p.width * 0.55; }) &&
          S.label(p, next.text, 'overview-speedups', ['Speedup', 'Speedups'])) evidence.push(next);
      return [proposal(spec, evidence, p, T.gameDuration(text, aliases), 'minutes')];
    });
  }

  var resources = {
    id: 'overview-resources',
    sourceType: 'backpack',
    detect: function (p) {
      var heading = title(p);
      return heading && stock(p, heading) ? 0.95 : 0;
    },
    read: function (p, tools) {
      var heading = title(p), total = heading && stock(p, heading);
      if (!total) return [];
      return distinct(p.rows.flatMap(function (row) {
        if (row.cy <= total.cy) return [];
        var spec = labelled(p, row, RESOURCES) || labelled(p, row, GOLD);
        // The column heading establishes which value is the total, including
        // when OCR drops the Items value. A lone Items value is never reused.
        var figures = row.items.filter(function (box) { return Math.abs(box.cx - total.cx) <= p.width * 0.13; })
          .map(function (box) { return T.parseShort(box.text); }).filter(function (n) { return n !== null && n <= 1e15; });
        if (!spec && figures.length === 1 && row.items.some(function (box) { return box.cx >= p.width * 0.35 && box.cx < total.cx - p.width * 0.13 && T.parseShort(box.text) !== null; })) {
          spec = resourceIcon(p, row, tools && tools.pixels);
        }
        if (!spec) return [];
        var out = [proposal(spec, [row], p, figures.length === 1 ? figures[0] : null, 'count')];
        var items = row.items.filter(function (box) { return box.cx >= p.width * 0.35 && box.cx < total.cx - p.width * 0.13; })
          .map(function (box) { return T.parseShort(box.text); }).filter(function (n) { return n !== null && n <= 1e15; });
        if (spec.id !== 'gold' && items.length === 1) out.push(proposal({ id: 'pack-' + spec.id, words: [spec.words[0] + ' (items)'] }, [row], p, items[0], 'count'));
        return out;
      }));
    }
  };

  var speedups = {
    id: 'overview-speedups',
    sourceType: 'backpack',
    detect: function (p) {
      var heading = title(p);
      return heading && !stock(p, heading) && durations(p, heading).some(function (row) { return row.value !== null; }) ? 0.95 : 0;
    },
    read: function (p) {
      var heading = title(p);
      return heading ? distinct(durations(p, heading)) : [];
    }
  };

  S.register(resources);
  S.register(speedups);
  return { resources: resources, speedups: speedups };
});
