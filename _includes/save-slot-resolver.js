(() => {
  const DEFAULT = 'default', ACTIVE = 'bh:active-save-slot:v1';
  const PREFIX = 'bh:save-slot:', SUFFIX = ':meta:v1';
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const metaKey = id => PREFIX + id + SUFFIX;
  function cleanName(value) {
    if (typeof value !== 'string') return null;
    const name = value.trim();
    return name && name.length <= 40 && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(name) ? name : null;
  }
  function name(id) {
    try { return cleanName(JSON.parse(localStorage.getItem(metaKey(id)))?.name); }
    catch { return null; }
  }
  function selection() {
    try {
      const id = sessionStorage.getItem(ACTIVE);
      if (uuid.test(id) && name(id)) return id;
    } catch { /* No tab selection when storage is blocked. */ }
    return DEFAULT;
  }
  const id = selection();
  const key = existing => id === DEFAULT ? existing : `bh:slot:${id}:${existing}`;
  function list() {
    const slots = [{ id: DEFAULT, name: name(DEFAULT) }];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(PREFIX) || !k.endsWith(SUFFIX)) continue;
      const id = k.slice(PREFIX.length, -SUFFIX.length);
      if (!uuid.test(id)) continue;
      const label = name(id);
      if (label) slots.push({ id, name: label });
    }
    return slots;
  }
  function rename(target, value) {
    const name = cleanName(value);
    if (!name || target !== DEFAULT && !uuid.test(target)) throw new Error('invalid-name');
    localStorage.setItem(metaKey(target), JSON.stringify({ name }));
    if (target === id) dispatchEvent(new Event('save-slot:name'));
  }
  function select(next) {
    if (next !== DEFAULT && !(uuid.test(next) && name(next))) throw new Error('invalid-slot');
    sessionStorage.setItem(ACTIVE, next);
  }
  window.SaveSlots = Object.freeze({ id, key, name, list, rename, select, selection, cleanName,
    isDefault: id === DEFAULT,
    create(value) { const next = crypto.randomUUID(); rename(next, value); return next; },
    isCurrent: () => selection() === id,
    storage: Object.freeze({
      getItem: existing => localStorage.getItem(key(existing)),
      setItem: (existing, value) => localStorage.setItem(key(existing), value),
      removeItem: existing => localStorage.removeItem(key(existing))
    })
  });
  addEventListener('storage', event => {
    if (event.key === metaKey(id)) dispatchEvent(new Event('save-slot:name'));
  });
  addEventListener('pageshow', event => {
    if (event.persisted && selection() !== id) location.reload();
  });
})();
