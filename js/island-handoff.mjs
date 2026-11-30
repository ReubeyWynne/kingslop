import { isGuest, slotId, slotIsCurrent, slotKey } from './save-slots.mjs';

// The capture worker has already reduced this input to Island facts. Carry them
// across one explicit page change without putting the file or account in storage.
const HANDOFF = 'bh:island-copy:open';
export const OPEN_ISLAND_COPY = 'island:open-copy';

export function canAdoptIsland(id = slotId()) {
  return id === slotId() && slotIsCurrent() && !isGuest();
}

export function openIslandCopy(island, url) {
  const copy = { slotId: slotId(), island };
  if (!canAdoptIsland(copy.slotId)) return false;
  if (document.documentElement.dataset.page === 'island') {
    return !document.dispatchEvent(new CustomEvent(OPEN_ISLAND_COPY, { detail: copy, cancelable: true }));
  }
  const lang = new URLSearchParams(location.search).get('lang');
  if (lang) url.searchParams.set('lang', lang);
  const key = slotKey(HANDOFF);
  sessionStorage.setItem(key, JSON.stringify(copy));
  try { location.assign(url.href); }
  catch (error) { sessionStorage.removeItem(key); throw error; }
  return true;
}

export function takeIslandCopy() {
  try {
    const key = slotKey(HANDOFF), text = sessionStorage.getItem(key);
    if (!text) return null;
    sessionStorage.removeItem(key);
    const copy = JSON.parse(text);
    return typeof copy?.slotId === 'string' && canAdoptIsland(copy.slotId) ? copy : null;
  } catch (_) { return null; }
}
