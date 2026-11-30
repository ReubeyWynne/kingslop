// Each candidate buys whole steps, paying from its own balance before taking from the pool.
// Maximise the pieces consumed, then minimise the pieces taken from the pool.
export function allocateSharedSteps(pool, candidates) {
  let need = 0;
  const picks = candidates.map(({ totals, own, shared }) => {
    let steps = 0;
    while (steps + 1 < totals.length && totals[steps + 1] <= own) steps++;
    if (shared && steps + 1 < totals.length) need += totals[totals.length - 1] - own;
    return { steps, general: 0 };
  });
  const cap = Math.min(pool, need);
  if (cap <= 0) return picks;
  if (cap === need) {
    candidates.forEach(({ totals, own, shared }, at) => {
      const pick = picks[at];
      if (!shared || pick.steps === totals.length - 1) return;
      pick.steps = totals.length - 1;
      pick.general = totals[pick.steps] - own;
    });
    return picks;
  }

  // best[g] is the extra pieces consumed using exactly g general pieces. -1 is unreachable.
  let best = new Float64Array(cap + 1).fill(-1), next = new Float64Array(cap + 1);
  const choices = [];
  best[0] = 0;
  candidates.forEach(({ totals, own, shared }, at) => {
    const start = picks[at].steps;
    if (!shared || start + 1 === totals.length || totals[start + 1] - own > cap) return;
    const choice = new Uint32Array(cap + 1);
    next.set(best);
    for (let used = 0; used <= cap; used++) {
      if (best[used] < 0) continue;
      for (let step = start + 1; step < totals.length; step++) {
        const spent = used + totals[step] - own;
        if (spent > cap) break;
        const gain = best[used] + totals[step] - totals[start];
        if (gain > next[spent]) { next[spent] = gain; choice[spent] = step; }
      }
    }
    choices.push({ at, choice });
    const previous = best;
    best = next;
    next = previous;
  });
  let used = 0;
  for (let g = 1; g <= cap; g++) if (best[g] > best[used]) used = g;
  for (let i = choices.length - 1; i >= 0; i--) {
    const { at, choice } = choices[i], steps = choice[used];
    if (!steps) continue;
    const { totals, own } = candidates[at], general = totals[steps] - own;
    picks[at].steps = steps;
    picks[at].general = general;
    used -= general;
  }
  return picks;
}
