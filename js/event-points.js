/* One event points table for every calculator: what a plan scores on its best day of KvK prep,
   Strongest Governor and Alliance Brawl. Items spent (Forgehammers, shards, emblems, Truegold)
   and speedup minutes go through forItems; governor gear and charm score gains through
   forGovernor; Pet Advancement score through forPets. Every rate comes
   from the event rules (_data/event_rules.json), so these match the Event Cycle page. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./event-rules.mjs'));
  else root.EventPoints = factory(root.EventRules);
})(typeof window === 'object' ? window : globalThis, function (rules) {
  'use strict';
  var EVENTS = ['prep', 'sg', 'brawl'];
  var NAMES = { prep: ['ks.today.kickerPrep', 'KvK prep'], sg: ['ks.governor.title', 'Strongest Governor'], brawl: ['ks.brawl.title', 'Alliance Brawl'] };
  var EN = { day: 'day {n}', days: 'days {days}', none: 'not scored', unpublished: 'The event scores it, but its points aren’t published.', unknown: 'not known' };

  // A day that pays the same as the best so far joins it, so ties read "days 1, 2, 5".
  function keep(best, day, points, unpublished) {
    if (!best || points !== null && (best.points === null || points > best.points)) {
      best = { day, points, days: [day] };
      if (unpublished !== undefined) best.unpublished = unpublished;
    } else if (points !== null && points === best.points && !best.days.includes(day)) {
      best.days.push(day);
    }
    return best;
  }
  function byEvent(scoreDay) {
    var out = {};
    for (const event of EVENTS) out[event] = rules.days(event).reduce(scoreDay, null);
    return out;
  }
  /* Items spent, { forgehammer: 300, mithril: 10 }, and optionally minutes of speedups used,
     { construction: 600 }: each event's best day, or null when no day of it scores any of them.
     A minute scores at the best speedup row of that day that takes its kind. */
  function forItems(amounts, speedups) {
    var kinds = Object.getOwnPropertyNames(speedups || {});
    return byEvent(function (best, { day, rows }) {
      var points = 0, scores = false;
      for (const item of rules.scoringItems(rows)) {
        if (!Object.hasOwn(amounts, item.id)) continue;
        scores = true; points += (amounts[item.id] || 0) * item.rate;
      }
      for (const kind of kinds) {
        var rate = rules.daySpeedupRate(rows, kind);
        if (rate === null) continue;
        scores = true; points += Math.floor(speedups[kind] || 0) * rate;
      }
      if (!scores) return best;
      if (points > 0) return keep(best, day, points);
      return best || { day, days: [day], points: 0 };
    });
  }
  /* A governor score gain of one kind ('gear' or 'charms'): each event's best day. A day that
     scores the kind without a published rate shows as { day, points: null } only when no day
     of that event has a rate; a gain of null (a level without a published score) gives null
     points on every day that scores. */
  function forGovernor(kind, gain) { return forScore(function (row) { return rules.governorKind(row) === kind; }, gain); }
  // A Pet Advancement score gain (the sum of the Advances' scores): each event's best day.
  function forPets(gain) { return forScore(function (row) { return !!row.scoring && row.scoring.type === 'pet'; }, gain); }
  function forScore(match, gain) {
    return byEvent(function (best, { day, rows }) {
      for (const row of rows) {
        if (!match(row)) continue;
        var rate = rules.rate(row), points = rate === null || gain == null ? null : gain * rate;
        best = keep(best, day, points, rate === null);
      }
      return best;
    });
  }
  // The most any row scores in any event, for a one-line summary above a folded table.
  function most(rows) {
    var top = null;
    rows.forEach(function (row) { EVENTS.forEach(function (event) { var cell = row.cells[event]; if (cell && cell.points !== null && (top === null || cell.points > top)) top = cell.points; }); });
    return top;
  }
  /* rows: [{ label, cells }] → a table: one column per event, the points and the day under them.
     A table always shows the whole figure; only tiles shorten (BH.compact). */
  function table(api, rows, className) {
    function t(key) { return api.tr('gear.points' + key.charAt(0).toUpperCase() + key.slice(1), EN[key]); }
    function el(tag, text, cls) { var node = document.createElement(tag); if (text !== undefined && text !== null) node.textContent = text; if (cls) node.className = cls; return node; }
    var tableNode = el('table', null, 'event-points' + (className ? ' ' + className : '')), head = el('tr'), body = el('tbody'), unpublished = false;
    head.appendChild(el('td'));
    EVENTS.forEach(function (event) { var th = el('th', api.tr(NAMES[event][0], NAMES[event][1])); th.scope = 'col'; head.appendChild(th); });
    var thead = el('thead'); thead.appendChild(head);
    rows.forEach(function (row) {
      var tr = el('tr'), th = el('th', row.label); th.scope = 'row'; tr.appendChild(th);
      EVENTS.forEach(function (event) {
        var cell = row.cells[event], td = el('td');
        if (!cell) { td.textContent = '—'; td.title = t('none'); td.dataset.points = 'none'; }
        else {
          if (cell.points === null) { td.appendChild(el('b', '?')); td.title = cell.unpublished ? t('unpublished') : t('unknown'); td.dataset.points = 'unknown'; if (cell.unpublished) unpublished = true; }
          else {
            var whole = Math.round(cell.points);
            td.appendChild(el('b', api.fmt(whole))); td.dataset.points = String(whole);
          }
          var days = cell.days || [cell.day];
          td.appendChild(el('small', days.length > 1 ? api.fill(t('days'), { days: days.map(function (d) { return api.fmt(d); }).join(', ') }) : api.fill(t('day'), { n: api.fmt(cell.day) })));
        }
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    tableNode.append(thead, body);
    var wrap = el('div', null, 'event-points-wrap'); wrap.appendChild(tableNode);
    if (unpublished) wrap.appendChild(el('p', '? ' + t('unpublished'), 'event-points-note'));
    return wrap;
  }
  return { EVENTS: EVENTS, forItems: forItems, forGovernor: forGovernor, forPets: forPets, most: most, table: table };
});
