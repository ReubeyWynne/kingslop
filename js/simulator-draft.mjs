import { isGuest, memoryStorage, slotStorage } from './save-slots.mjs';

export const DRAFT_KEY = 'bh:sim:v1';
export const DRAFT_CHANGE = 'simulator-draft:change';
export const STARTER_COUNT = '50000';
const guestDraft = memoryStorage();
const draftStorage = () => isGuest() ? guestDraft : slotStorage();

export function readDraft(storage = draftStorage()) {
  const raw = storage.getItem(DRAFT_KEY);
  if (raw === null) return null;
  const draft = JSON.parse(raw);
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('Invalid simulator draft');
  return draft;
}

export function writeDraft(draft, storage = draftStorage()) {
  if (draft === null) storage.removeItem(DRAFT_KEY);
  else storage.setItem(DRAFT_KEY, JSON.stringify(draft));
}

export function notifyDraft() {
  if (typeof globalThis.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    globalThis.dispatchEvent(new CustomEvent(DRAFT_CHANGE));
  }
}
