/* Battle report — the Battle Details screen of a battle report. Each Bonus
   Details row ("+30.5%  Infantry Attack  +23.0%") holds your value left of its
   label and the opponent's right of it (the colours only say which is higher).
   The troop counts sit in one row under the six troop icons, yours then
   theirs ("70,500 30,000 49,500 60,000 45,000 45,000"); a "Troops" row gives
   each side's total when the report doesn't split it.

   Proposals target the battle simulator's sheet, not the player save: each
   carries the sheet field's id ('sim-atk-inf', 'sim-foe-n-cav') and
   `sheet: 'battle-report'`. A side's total, when it is all the report gives,
   is 'sim-n-total' or 'sim-foe-n-total'; the simulator shares it out in the
   mix already typed. The row is the cut-out for both of its values. */
(function (root, factory) {
  var deps = typeof module === 'object' && module.exports
    ? [require('../ocr-text.js'), require('../screen-import-core.js')]
    : [root.OcrText, root.ScreenImport];
  var api = factory(deps[0], deps[1]);
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function (T, S) {
  'use strict';

  var TYPES = [{ key: 'inf', block: 'Infantry' }, { key: 'cav', block: 'Cavalry' }, { key: 'arc', block: 'Archer' }];
  var STATS = [{ key: 'atk', id: 'attack', ocr: 'Attack' }, { key: 'let', id: 'lethality', ocr: 'Lethality' },
    { key: 'def', id: 'defense', ocr: 'Defense' }, { key: 'hea', id: 'health', ocr: 'Health' }];
  var TROOPS = 'Troops';

  var MAX_TROOPS = 1e9;
  function counts(text) {
    var plain = T.labelText(text).replace(/\u066c/g, ',').trim();
    var n = /\d/.test(plain) ? T.parseCount(plain) : null;
    return Number.isSafeInteger(n) && n <= MAX_TROOPS ? n : null;
  }

  function statRow(p, r) {
    var hits = T.percentHits(r.text);
    if (!hits.length) return null;
    var candidates = [];
    TYPES.forEach(function (type) {
      STATS.forEach(function (stat) {
        var words = stat.id === 'defense' ? ['Defense', 'Defence'] : [stat.ocr];
        var at = S.statLabel(p, r.text, type.key, stat.id, [type.block], words);
        if (at) candidates.push({ at: at, label: type.block + '|' + stat.ocr });
      });
    });
    if (candidates.length !== 1) return null;
    var candidate = candidates[0], at = candidate.at;
    var left = hits.filter(function (hit) { return hit.index < at.index; });
    var right = hits.filter(function (hit) { return hit.index >= at.index + at.length; });
    function percent(hits) { return hits.length === 1 && hits[0].value >= -100 && hits[0].value <= 100000 ? hits[0].value : null; }
    return { label: candidate.label, left: percent(left), right: percent(right) };
  }
  function statRows(p) { return p.battleStats || (p.battleStats = p.rows.map(function (r) { return statRow(p, r); })); }
  function title(p) { return p.rows.find(function (r) { return S.label(p, r.text, 'battle-report', ['Battle Details']); }); }

  // The troop counts sit in six columns between the report title and bonuses.
  var ICON_CENTRES = [0.12, 0.26, 0.40, 0.60, 0.74, 0.88];
  function iconCounts(p, start, end) {
    if (!start || !p.width) return null;
    var rows = p.rows.filter(function (r) {
      return r.cy > start.cy && (!end || r.cy < end.cy) && r.items.length === ICON_CENTRES.length &&
        r.items.every(function (b, i) { return Math.abs(b.cx / p.width - ICON_CENTRES[i]) <= 0.065 && counts(b.text) !== null; });
    });
    return rows.length === 1 ? rows[0] : null;
  }

  function parseItems(items, page) {
    var p = page || S.page({ items: items }), out = {}, snippets = {};
    var rows = statRows(p), duplicate = new Set();
    function put(label, row, left, right) {
      if (duplicate.has(label)) return;
      if (snippets[label]) {
        if (out['L|' + label] !== (left === null ? undefined : left) || out['R|' + label] !== (right === null ? undefined : right)) {
          duplicate.add(label);
          delete out['L|' + label]; delete out['R|' + label];
        }
        return;
      }
      snippets[label] = row;
      if (left !== null) out['L|' + label] = left;
      if (right !== null) out['R|' + label] = right;
    }
    p.rows.forEach(function (r, i) {
      if (rows[i]) { put(rows[i].label, r, rows[i].left, rows[i].right); return; }
      var at = S.label(p, r.text, 'battle-troops', [TROOPS]);
      if (!at) return;
      var text = T.labelText(r.text), left = text.slice(0, at.index).trim(), right = text.slice(at.index + at.length).trim();
      var l = counts(left), n = counts(right);
      if (left && l === null || right && n === null || l === null && n === null) return;
      put(TROOPS, r, l, n);
    });
    var firstStat = rows.findIndex(Boolean), icons = iconCounts(p, title(p), p.rows[firstStat]);
    if (icons) {
      snippets.icons = icons;
      var values = icons.items.map(function (b) { return counts(b.text); });
      TYPES.forEach(function (type, i) { put(type.block + '|' + TROOPS, icons, values[i], values[i + 3]); });
    }
    return { values: out, snippets: snippets };
  }

  var adapter = {
    id: 'battle-report',
    sourceType: 'battle-report',
    layout: 'table',
    sheet: 'battle-report',
    detect: function (p) {
      var rows = statRows(p), heading = title(p), first = rows.findIndex(Boolean);
      if (heading && (first >= 0 || iconCounts(p, heading))) return 0.88;
      return rows.filter(function (r) { return r && r.left !== null && r.right !== null; }).length >= 2 ? 0.85 : 0;
    },
    read: function (p) {
      var parsed = parseItems(p.items, p), v = parsed.values, out = [];
      // The counts' cut-out reaches up over the troop icons they sit under.
      function crop(label) {
        var r = parsed.snippets[label];
        if (!r || !p.width) return null;
        var y0 = Math.min.apply(null, r.items.map(function (b) { return b.y; })), y1 = Math.max.apply(null, r.items.map(function (b) { return b.y + b.h; }));
        var pad = (y1 - y0) * 0.5, top = Math.max(0, y0 - (r === parsed.snippets.icons ? (y1 - y0) * 5 : pad));
        return { x: 0, y: top, w: p.width, h: Math.min(p.height || Infinity, y1 + pad) - top };
      }
      function add(side, label, id, kind, name, extra) {
        var value = v[side + '|' + label];
        if (value === undefined) return;
        var c = crop(label), row = parsed.snippets[label];
        out.push(Object.assign({
          // Values from one row of the report share its cut-out in review.
          group: row === parsed.snippets.icons ? 'icons' : label,
          target: 'sheet', sheet: 'battle-report', id: id, side: side === 'L' ? 'you' : 'foe', label: name,
          value: kind === 'count' ? Math.round(value) : Math.round(value * 10) / 10, unit: kind === 'count' ? 'count' : 'percent',
          step: kind === 'count' ? 1 : 0.1, min: kind === 'count' ? 0 : -100, max: kind === 'count' ? MAX_TROOPS : 100000, confidence: 0.9, crop: c,
          y: c ? c.y : Infinity, cols: 3
        }, extra));
      }
      function prefix(side) { return side === 'L' ? 'sim-' : 'sim-foe-'; }
      // Counts: all of yours, then all of theirs, three to a line.
      ['L', 'R'].forEach(function (side) {
        TYPES.forEach(function (t) { add(side, t.block + '|' + TROOPS, prefix(side) + 'n-' + t.key, 'count', t.block, { cols: 2 }); });
      });
      // Stats: one line per report row, yours beside theirs.
      TYPES.forEach(function (t) {
        STATS.forEach(function (s) {
          ['L', 'R'].forEach(function (side) { add(side, t.block + '|' + s.ocr, prefix(side) + s.key + '-' + t.key, 'percent', t.block + ' ' + s.ocr, { named: true }); });
        });
      });
      // A total only where the report gives no split for that side.
      ['L', 'R'].forEach(function (side) {
        var split = TYPES.some(function (t) { return v[side + '|' + t.block + '|' + TROOPS] !== undefined; });
        if (!split) add(side, TROOPS, side === 'L' ? 'sim-n-total' : 'sim-foe-n-total', 'count', 'All troops', { named: true });
      });
      return out;
    },
    parseItems: parseItems
  };

  S.register(adapter);
  return adapter;
});
