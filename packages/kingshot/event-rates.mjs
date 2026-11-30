export function scoringRate(row) {
  const scoring = row.scoring;
  return scoring && Number.isSafeInteger(scoring.rate) && scoring.rate > 0 ? scoring.rate : null;
}

function dayRate(rows, id, speedupKind = null) {
  let best = null;
  for (const row of rows) {
    if (row.items) {
      for (const item of row.items) {
        if (item.id === id && (best === null || item.rate > best)) best = item.rate;
      }
    } else if (speedupKind !== null && row.scoring?.type === 'speedup' && row.scoring.kinds.includes(speedupKind)) {
      const rate = scoringRate(row);
      if (rate !== null && (best === null || rate > best)) best = rate;
    }
  }
  return best;
}

function bestInEvent(days, id, ties) {
  let best = null;
  for (const { day, rows } of days) {
    const rate = dayRate(rows, id);
    if (rate === null) continue;
    if (!best || rate > best.rate) {
      best = { day, rate };
      if (ties) { ties.length = 0; ties.push(day); }
    } else if (ties && rate === best.rate && !ties.includes(day)) {
      ties.push(day);
    }
  }
  return best;
}

// Item rows only. When rates tie, keep the first day in the supplied rules.
export function bestItemRate(days, id) {
  return bestInEvent(days, id);
}

export function bestItemRateDays(days, id) {
  const ties = [];
  const best = bestInEvent(days, id, ties);
  return { rate: best?.rate ?? 0, days: ties };
}

// Inventory labels can also show a published rate per minute for a speed-up kind.
export function topItemRate(events, id) {
  const speedupKind = /^speedup-/.test(id) ? id.slice(8) : null;
  let best = null;
  for (const event of Object.keys(events)) {
    for (const { day, rows } of events[event]) {
      const rate = dayRate(rows, id, speedupKind);
      if (rate && (!best || rate > best.rate)) best = { event, day, rate };
    }
  }
  return best;
}
