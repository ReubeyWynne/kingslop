export function slotKey(key) { return globalThis.SaveSlots?.key(key) ?? key; }
export function slotStorage() { return globalThis.SaveSlots?.storage ?? globalThis.localStorage; }
export function slotId() { return globalThis.SaveSlots?.id ?? 'default'; }
export function slotIsCurrent() { return globalThis.SaveSlots?.isCurrent() ?? true; }
export function slotName() {
  return globalThis.SaveSlots?.name(slotId()) ?? globalThis.I18N?.tr('saveSlots.default', 'Your save') ?? 'Your save';
}
export function isGuest() {
  return globalThis.PageSheet?.current?.guest === true || new URLSearchParams(globalThis.location?.search).has('guest');
}

export function memoryStorage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: key => { data.delete(key); }
  };
}
