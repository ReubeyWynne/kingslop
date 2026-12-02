import EventRules from './event-rules.mjs';

export function pointsWords(prefix, english, findMissing, values, other = (_, id) => id) {
  const t = (api, key) => api.tr(prefix + key, english[key]);
  const fill = (api, key, replacements) => api.fill(t(api, key), replacements);
  const missing = (api, need) => {
    const key = 'missing.' + need.kind;
    const replacements = values(api, need);
    return replacements ? fill(api, key, replacements) : t(api, key);
  };
  function names(api, ids) {
    const labels = ids.slice(0, 3).map(id => {
      const need = findMissing(id);
      if (need) return missing(api, need);
      const item = EventRules.data.items.find(entry => entry.id === id);
      return item ? api.tr(item.key, item.label) : other(api, id);
    });
    if (ids.length > 3) labels.push(fill(api, 'more', { n: api.fmt(ids.length - 3) }));
    return labels.join(', ');
  }
  return { t, fill, missing, names };
}
