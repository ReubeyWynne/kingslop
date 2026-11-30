// The capture worker has already reduced this input to Island facts. Carry them
// across one explicit page change without putting the file or account in storage.
const HANDOFF = 'bh:island-copy:open';
export const OPEN_ISLAND_COPY = 'island:open-copy';

export function openIslandCopy(island, url) {
  if (document.documentElement.dataset.page === 'island') {
    return !document.dispatchEvent(new CustomEvent(OPEN_ISLAND_COPY, { detail: island, cancelable: true }));
  }
  const lang = new URLSearchParams(location.search).get('lang');
  if (lang) url.searchParams.set('lang', lang);
  sessionStorage.setItem(HANDOFF, JSON.stringify(island));
  try { location.assign(url.href); }
  catch (error) { sessionStorage.removeItem(HANDOFF); throw error; }
  return true;
}

export function takeIslandCopy() {
  try {
    const text = sessionStorage.getItem(HANDOFF);
    if (!text) return null;
    sessionStorage.removeItem(HANDOFF);
    return JSON.parse(text);
  } catch (_) { return null; }
}
