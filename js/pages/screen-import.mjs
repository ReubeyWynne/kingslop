/* One inbox for the site. The queue is durable, the review cursor is per tab,
   and reading never changes which file or input the player is working on. */
import { Alpine, words } from '../alpine.mjs';
import { destinationOf, applyDestination, undoDestination } from '../import-destinations.mjs';

const script = new URL(document.currentScript.src);
const site = new URL('../', script);
const readerUrl = new URL('screen-import-reader.mjs', script);
readerUrl.search = script.search;
const VIEW_KEY = 'bh:import:view';

async function sha256(blob) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
}

function restoreView() {
  try {
    const value = JSON.parse(sessionStorage.getItem(VIEW_KEY));
    if (value && value.views && value.edits) return value;
  } catch (_) { /* Storage is optional. */ }
  return { id: null, views: {}, edits: {}, undo: null };
}
const imageFile = file => file && (/^image\//.test(file.type) ||
  (!file.type && /\.(avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp)$/i.test(file.name)));
const isEditor = target => target?.closest?.('input, textarea, [contenteditable]:not([contenteditable="false"])');
const waiting = entry => entry.status === 'queued' || entry.status === 'reading';
const byTime = (a, b) => a.lastModified - b.lastModified || a.added - b.added;
const uncertain = p => p.value == null || !(p.confidence >= 0.75);
const ledger = () => Alpine.store('ledger').store;
const guest = () => Alpine.store('ledger').guest;

Alpine.store('importInbox', { expanded: false, count: '', reading: false });

  // Every number in the dock is written the way the page's language writes
  // it: 805,510,000 · 805.510.000 · 805 510 000.
  function locale() { return (window.I18N && window.I18N.locale) || 'en-GB'; }
  function number(n, options) { return new Intl.NumberFormat(locale(), options).format(n); }
  // A big count beside its exact box, the way the reader says it: 1.58B, 1,58 Mrd., 15.8億.
  function compact(n) { return number(n, { notation: 'compact', maximumFractionDigits: 2 }); }

  function duration(minutes) {
    var d = Math.floor(minutes / 1440), h = Math.floor(minutes % 1440 / 60), m = minutes % 60;
    return [d && number(d) + 'd', h && number(h) + 'h', (m || (!d && !h)) && number(m) + 'm'].filter(Boolean).join(' ');
  }

  // The review boxes are text rather than type=number, which never groups
  // digits. A box shows its value in the page's format and reads typed numbers
  // back the same way, with or without the separators. Its min, max and step
  // attributes become a custom validity, so the box still refuses what a number
  // box would.
  function places(step) { var tail = String(step || 1).split('.')[1]; return tail ? tail.length : 0; }
  function shown(value, step) { return value === null || value === undefined ? '' : number(value, { maximumFractionDigits: places(step) }); }
  function parse(text) {
    var parts = new Intl.NumberFormat(locale()).formatToParts(1234567.5), sign = function (type) { var hit = parts.filter(function (x) { return x.type === type; })[0]; return hit ? hit.value : null; };
    var group = sign('group'), decimal = sign('decimal') || '.', digits = {};
    for (var i = 0; i < 10; i++) digits[number(i)] = String(i);
    var plain = Array.from(text.trim()).map(function (c) { return digits[c] || c; }).join('').replace(/[\s\u061c\u200e\u200f\u00a0\u202f]/g, '');
    if (group) plain = plain.split(group).join('');
    plain = plain.split(decimal).join('.').replace(/^[\u2212\u2013]/, '-');
    return /^-?\d+(\.\d+)?$/.test(plain) ? Number(plain) : NaN;
  }
  // The box's value: a number, null when empty, undefined when it refuses it.
  function boxValue(input, message) {
    var text = input.value.trim(), n = text === '' ? null : parse(text);
    var min = input.getAttribute('min'), max = input.getAttribute('max'), step = Number(input.getAttribute('step')) || 1;
    var ok = n === null || (isFinite(n) && (min === null || n >= Number(min)) && (max === null || n <= Number(max)) && Math.abs(n / step - Math.round(n / step)) < 1e-9);
    input.setCustomValidity(ok ? '' : message);
    return ok ? n : undefined;
  }

const tr = (key, fallback, vars) => words.t(key, fallback, vars);
const fmt = n => words.fmt(n);
const SCREENS = {
  'overview-resources': ['import.screen.resources', 'Overview · Resources'],
  'overview-speedups': ['import.screen.speedups', 'Overview · Speedups'],
  'backpack-items': ['import.screen.backpack', 'Backpack items'],
  'pet-list': ['import.screen.pets', 'Pet List'],
  'hero-gear': ['import.screen.gear', 'Hero gear'],
  'battle-report': ['import.screen.battle', 'Battle Details'],
  'governor-profile': ['import.screen.governor', 'Governor Profile'],
  'bonus-overview': ['import.screen.overview', 'Bonus Overview']
};
const QUALITY = { epic: ['import.quality.epic', 'epic'], mythic: ['import.quality.mythic', 'mythic'], red: ['import.quality.red', 'red'] };
const STATES = {
  queued: ['import.queued', 'Queued'],
  reading: ['import.reading', 'Reading'],
  review: ['import.ready', 'Ready'],
  unknown: ['import.unsupported', 'Unsupported'],
  empty: ['import.unread', 'Not read'],
  failed: ['import.readFailed', 'Failed'],
  already: ['import.duplicate', 'Duplicate'],
  superseded: ['import.superseded', 'Replaced']
};
const OUTCOMES = {
  unknown: ['import.unknown', 'Screen not recognised.'],
  empty: ['import.empty', 'No values found.'],
  failed: ['import.failed', 'Could not read this image.'],
  already: ['import.already', '{name} was already applied.'],
  superseded: ['import.superseded', 'Replaced']
};
const ERRORS = {
  nothing: ['import.nothing', 'Select a value to save.'],
  invalid: ['import.invalid', 'Check the marked value.'],
  changed: ['import.changed', 'Saved data changed. Check again.'],
  incomplete: ['import.incomplete', 'More values needed.'],
  replace: ['import.replaceReport', 'Replace the current report?'],
  storage: ['gear.saveFailed', 'Could not save.']
};
const screenName = entry => entry && SCREENS[entry.adapter] ? tr(...SCREENS[entry.adapter]) : '';
const waitingName = entry => STATES[entry.status] ? tr(...STATES[entry.status]) : '';

function proposalNote(p, value, entry) {
  const adapter = window.ScreenImport && window.ScreenImport.get(entry.adapter);
  const own = adapter?.note?.(p, value, tr);
  if (own != null) return own;
  if (p.unit === 'minutes') return tr('import.minutesNote', 'minutes{d}', { d: value == null ? '' : ' · ' + duration(value) });
  if (p.unit === 'level') return tr('import.levelNote', 'level');
  if (p.side) return (p.side === 'you' ? tr('import.side.you', 'you') : tr('import.side.foe', 'opponent')) + (p.unit === 'percent' ? ' · %' : '');
  if (p.unit === 'gear-level' || p.unit === 'gear-mastery') {
    const field = p.unit === 'gear-level' ? tr('import.gearLevel', 'enhancement') : tr('import.gearMastery', 'forge mastery');
    const q = QUALITY[p.quality];
    return q && !p.group ? field + ' · ' + tr(...q) : field;
  }
  if (p.unit === 'count' && value >= 1e6) return compact(value);
  return p.note || '';
}

function valueOf(entry, p) {
  const edit = entry.edits[p.id];
  return edit && Object.hasOwn(edit, 'value') ? edit.value : p.value;
}
function included(entry, p, conflicts) {
  const edit = entry.edits[p.id];
  return edit?.include ?? (!uncertain(p) && !conflicts.has(p.id));
}
function needsCheck(entry, p, conflicts) {
  return uncertain(p) || conflicts.has(p.id) || entry.edits[p.id]?.invalid === true;
}

Alpine.data('screenImport', () => {
  const view = restoreView(), urls = new Map();
  let self, queue, queueReady, reader, reading = false, opener = null, done = 0, download = null;
  let focusOnOpen = false;
  let entries = [], activeId = view.id, conflicts = new Map(), added = 0, guestUndo = null;
  const active = () => entries.find(entry => entry.id === activeId);
  const inbox = () => Alpine.store('importInbox');
  const persistView = () => { try { sessionStorage.setItem(VIEW_KEY, JSON.stringify(view)); } catch (_) { /* Per-page UI still works. */ } };
  const viewOf = id => view.views[id] || (view.views[id] = {});
  const say = (key, fallback, vars) => { self.msg = { key, fallback, vars }; };
  const announce = (read, count) => {
    inbox().reading = read;
    inbox().count = count ? fmt(count) : '';
  };

  function refresh(reviewChanged = true) {
    const count = entries.filter(waiting).length;
    if (!count) { done = 0; download = null; }
    announce(count > 0, entries.length);
    self.queueRev++;
    if (reviewChanged) self.rev++;
  }

  function urlOf(blob) {
    if (!blob) return null;
    if (!urls.has(blob)) urls.set(blob, URL.createObjectURL(blob));
    return urls.get(blob);
  }
  function release(blob) {
    const url = urls.get(blob);
    if (url) { URL.revokeObjectURL(url); urls.delete(blob); }
  }
  function save(entry) {
    return queueReady.then(() => queue.put(entry)).then(() => { self.storageLimited = !queue.durable; });
  }

  // Only inventories can supersede one another. A second report or guest sheet
  // is not evidence that the first one's fields are obsolete.
  function laterValues(entry) {
    const latest = new Map();
    if (entry?.status !== 'review' || destinationOf(entry) !== 'inventory') return latest;
    const later = entries.filter(e => e.status === 'review' && destinationOf(e) === 'inventory' && byTime(e, entry) > 0).sort(byTime);
    for (const e of later) {
      for (const p of e.proposals) {
        const v = valueOf(e, p);
        if (v != null && !e.edits[p.id]?.invalid && (e.edits[p.id]?.touched || !uncertain(p))) latest.set(p.id, v);
      }
    }
    return latest;
  }
  function scrollToSelection() {
    const id = activeId;
    self.$nextTick(() => {
      if (id === activeId && self.expanded) self.$refs.body.scrollTop = view.views[id]?.top || 0;
    });
  }
  function select(id, keepScroll = false) {
    const entry = entries.find(e => e.id === id);
    if (!keepScroll) self.rememberScroll();
    activeId = view.id = entry?.id || null;
    self.replacing = false;
    self.msg = null;
    conflicts = laterValues(entry);
    persistView();
    refresh();
    scrollToSelection();
  }
  function open(trigger, focus = true) {
    if (self.expanded) return;
    opener = trigger || document.getElementById('import-launch');
    focusOnOpen = focus;
    inbox().expanded = true;
    scrollToSelection();
  }
  async function forget(entry) {
    const index = entries.indexOf(entry);
    if (index === -1) return;
    entries.splice(index, 1);
    release(entry.thumbnail);
    entry.proposals.forEach(p => release(p.crop));
    delete view.views[entry.id];
    delete view.edits[entry.id];
    if (activeId === entry.id) {
      activeId = null;
      select(entries[Math.min(index, entries.length - 1)]?.id);
    } else { persistView(); refresh(false); }
    await queueReady;
    await queue.remove(entry.id);
  }

  function add(files) {
    const images = Array.from(files || []).filter(imageFile);
    if (!images.length) return;
    open(null, false);
    self.msg = null;
    const now = Date.now();
    const batch = images.map(file => ({
      id: crypto.randomUUID(), hash: null, name: file.name || tr('import.pasted', 'Pasted screenshot'),
      added: added = Math.max(now, added + 1), lastModified: file.lastModified || now,
      blob: file, status: 'queued', proposals: [], edits: {}
    }));
    entries.push(...batch);
    if (!active()) select(batch[0].id); else refresh(false);
    Promise.all(batch.map(save)).then(work);
  }

  function loadReader() {
    if (!reader) reader = import(readerUrl.href).then(({ createImportReader }) => createImportReader({
      onProgress(progress) {
        download = progress.total && progress.loaded >= progress.total ? null : progress;
        self.progressRev++;
      }
    })).catch(error => { reader = null; throw error; });
    return reader;
  }
  async function work() {
    if (reading) return;
    reading = true;
    try {
      let entry;
      while ((entry = entries.find(waiting))) {
        entry.status = 'reading';
        refresh(entry.id === activeId);
        try {
          await save(entry);
          entry.hash ||= await sha256(entry.blob);
          const saved = ledger()?.snapshot();
          const record = saved?.imports.find(r => r.contentHash === entry.hash);
          const duplicate = entries.some(e => e !== entry && e.status === 'review' && e.hash === entry.hash);
          if (duplicate || (record && record.sourceType !== 'bonus-overview')) entry.status = 'already';
          else {
            const selected = saved?.preferences.heroGear.selected;
            const result = await (await loadReader()).read(entry.blob, { selected });
            release(entry.thumbnail);
            Object.assign(entry, result);
          }
        } catch (err) {
          entry.status = 'failed';
          if (err?.thumbnail) { release(entry.thumbnail); entry.thumbnail = err.thumbnail; }
          console.warn('[screen-import]', err?.message || err);
        }
        done++;
        if (entry.id === activeId) conflicts = laterValues(entry);
        refresh(entry.id === activeId);
        await save(entry);
      }
    } finally {
      reading = false;
      refresh(false);
    }
  }

  function removeSuperseded(entry, savedIds) {
    if (destinationOf(entry) !== 'inventory') return;
    const saved = new Set(savedIds);
    for (const earlier of entries) {
      if (earlier.status !== 'review' || earlier === entry || byTime(earlier, entry) >= 0 || destinationOf(earlier) !== 'inventory') continue;
      const remaining = earlier.proposals.filter(p => !saved.has(p.id));
      if (remaining.length === earlier.proposals.length) continue;
      earlier.proposals.forEach(p => { if (saved.has(p.id)) { release(p.crop); delete earlier.edits[p.id]; if (view.edits[earlier.id]) delete view.edits[earlier.id][p.id]; } });
      earlier.proposals = remaining;
      if (!remaining.length) earlier.status = 'superseded';
      void save(earlier);
    }
  }

  function clearSaved(entry, pendingIds) {
    const pending = new Set(pendingIds);
    entry.proposals = entry.proposals.filter(p => {
      if (pending.has(p.id)) return true;
      release(p.crop);
      delete entry.edits[p.id];
      if (view.edits[entry.id]) delete view.edits[entry.id][p.id];
      return false;
    });
    return save(entry);
  }

  return {
    ...words,
    rev: 0, queueRev: 0, progressRev: 0, msg: null, replacing: false, applying: false, storageLimited: false,

    init() {
      self = this;
      document.addEventListener('click', event => {
        const trigger = event.target.closest?.('[data-screen-import]');
        if (!trigger) return;
        event.preventDefault();
        if (trigger.dataset.screenImport === 'toggle' && this.expanded) { this.close(); return; }
        open(trigger, trigger.dataset.screenImport !== 'pick');
        if (trigger.dataset.screenImport === 'pick') this.pick();
      });
      let dragZone = null;
      const endDrag = () => {
        delete document.documentElement.dataset.screenImportDrag;
        if (dragZone) { delete dragZone.dataset.dragging; dragZone = null; }
      };
      document.addEventListener('dragover', event => {
        const transfer = event.dataTransfer;
        if (event.defaultPrevented || isEditor(event.target) || !transfer?.types.includes('Files')) return;
        if (transfer.items.length && !Array.from(transfer.items).some(item => item.kind === 'file' && (!item.type || item.type.startsWith('image/')))) return;
        event.preventDefault();
        transfer.dropEffect = 'copy';
        const zone = event.target.closest?.('[data-screen-import-drop]');
        if (zone !== dragZone) { endDrag(); dragZone = zone; }
        document.documentElement.dataset.screenImportDrag = '';
        if (dragZone) dragZone.dataset.dragging = 'true';
      });
      document.addEventListener('dragleave', event => { if (!event.relatedTarget) endDrag(); });
      document.addEventListener('dragend', endDrag);
      document.addEventListener('drop', event => {
        endDrag();
        if (event.defaultPrevented || isEditor(event.target)) return;
        const files = Array.from(event.dataTransfer?.files || []).filter(imageFile);
        if (!files.length) return;
        event.preventDefault();
        add(files);
      });
      document.addEventListener('paste', event => {
        if (event.defaultPrevented || isEditor(event.target)) return;
        const files = Array.from(event.clipboardData?.files || []).filter(imageFile);
        if (!files.length) return;
        event.preventDefault();
        add(files);
      });
      window.addEventListener('pagehide', () => { this.rememberScroll(); persistView(); });
      queueReady = window.ImportQueue.open().then(async opened => {
        queue = opened;
        const saved = await queue.all();
        const addedSinceOpen = entries;
        entries = saved.filter(e => e.status !== 'applied').concat(addedSinceOpen.filter(e => !saved.some(s => s.id === e.id)));
        for (const entry of entries) {
          added = Math.max(added, entry.added || 0);
          if (view.edits[entry.id]) Object.assign(entry.edits, view.edits[entry.id]);
        }
        entries.sort((a, b) => a.added - b.added || a.id.localeCompare(b.id));
        this.storageLimited = !queue.durable;
        select(active()?.id || entries[0]?.id, true);
      });
      queueReady.then(work);
    },

    get expanded() { return inbox().expanded; },
    syncDock(dock) {
      dock.hidden = !this.expanded;
      if (!dock.hidden && focusOnOpen) {
        focusOnOpen = false;
        this.$refs.heading.focus({ preventScroll: true });
      }
    },
    get hasFiles() { this.queueRev; return entries.length > 0; },
    get reading() { this.queueRev; return entries.some(waiting); },
    get entry() { this.rev; return active(); },
    get reviewing() { return this.entry?.status === 'review'; },
    get screenText() { return screenName(this.entry); },
    get destinationText() {
      if (!this.reviewing) return '';
      if (destinationOf(this.entry) === 'battle-report') return tr('import.simDraft', 'Simulator draft');
      return guest() ? tr('import.guestSheet', 'Guest sheet') : tr('gov.sheet.sourceSame', 'Your save.');
    },
    get files() {
      this.queueRev;
      return entries.map(e => ({ id: e.id, name: e.name, active: e.id === activeId, label: screenName(e) || e.name, state: waitingName(e), status: e.status, src: urlOf(e.thumbnail) }));
    },
    get outcome() {
      const e = this.entry, text = e && OUTCOMES[e.status];
      return text ? tr(...text, { name: e.name }) : '';
    },
    get canRetry() { return this.entry?.status === 'failed'; },
    get canRemove() { return Boolean(this.entry && this.entry.status !== 'reading'); },
    get canUndo() { this.rev; return Boolean(guestUndo || view.undo && (!guest() || view.undo.report)); },
    get layout() { return this.entry?.layout || 'list'; },
    get filter() {
      const entry = this.entry;
      if (entry?.status !== 'review') return 'all';
      return view.views[entry.id]?.filter || (entry.proposals.some(p => needsCheck(entry, p, conflicts)) ? 'doubt' : 'all');
    },
    get canFilter() { return this.reviewing && this.entry.proposals.some(p => needsCheck(this.entry, p, conflicts)); },
    get filterText() {
      if (this.filter === 'doubt') return tr('import.allValues', 'All values');
      const count = this.entry?.proposals.filter(p => needsCheck(this.entry, p, conflicts)).length || 0;
      return tr('import.check', '{n} to check', { n: fmt(count) });
    },
    get bar() {
      this.queueRev; this.progressRev;
      const total = done + entries.filter(waiting).length;
      if (download) return { max: download.total || 1, value: download.total ? download.loaded : null };
      return { max: total || 1, value: total > 1 ? done : null };
    },
    get statusText() {
      this.progressRev;
      if (this.msg) return tr(this.msg.key, this.msg.fallback, this.msg.vars);
      if (this.reading) {
        if (download) {
          const mb = n => number(n / 1e6, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 });
          const vars = { loaded: mb(download.loaded), total: download.total ? mb(download.total) : '' };
          return download.total ? tr('import.downloadingOf', 'Downloading OCR · {loaded} of {total}', vars) : tr('import.downloading', 'Downloading OCR · {loaded}', vars);
        }
        return tr('import.readingOf', 'Reading {i} of {n}', { i: fmt(done + 1), n: fmt(done + entries.filter(waiting).length) });
      }
      if (this.storageLimited) return tr('import.pageOnly', 'Queue lasts on this page only.');
      return '';
    },
    get tiles() {
      const entry = this.entry;
      if (!this.reviewing) return [];
      const rows = [], filtered = this.filter === 'doubt';
      const shownGroups = filtered ? new Set(entry.proposals.filter(p => p.group && needsCheck(entry, p, conflicts)).map(p => p.group)) : null;
      const key = id => entry.id + ':' + id;
      for (let i = 0; i < entry.proposals.length; i++) {
        const p = entry.proposals[i], originalDoubt = needsCheck(entry, p, conflicts), edit = entry.edits[p.id];
        const value = valueOf(entry, p), later = conflicts.get(p.id);
        const state = (edit?.invalid || originalDoubt && !edit?.touched) ? 'doubt' : 'sure';
        if (p.group && entry.proposals[i - 1]?.group !== p.group) {
          const id = 'crop:' + p.group;
          rows.push({ key: key(id), id, groupCrop: true, src: urlOf(p.crop), label: p.groupLabel, state, needsCheck: originalDoubt, hidden: (!p.crop && !p.groupLabel) || (filtered && !shownGroups.has(p.group)) });
        }
        const label = tr('import.item.' + p.id, p.label);
        rows.push({
          key: key(p.id), id: p.id, entryId: entry.id, state, needsCheck: originalDoubt,
          hidden: filtered && !originalDoubt, group: p.group ? 'cell' : null, cols: p.cols,
          src: p.group ? null : urlOf(p.crop), icon: p.icon ? new URL(p.icon, site).href : null,
          label, hideLabel: p.named && Boolean(p.crop), includeLabel: tr('import.include', 'Include') + ': ' + label,
          note: later === undefined ? proposalNote(p, value, entry) : tr('import.newer', 'Newer: {v}', { v: shown(later, p.step) }),
          placeholder: tr('import.unread', 'Not read'), max: p.max, min: p.min ?? 0, step: p.step ?? 1,
          inputMode: places(p.step) || p.min < 0 ? 'decimal' : 'numeric',
          value: edit?.draft ?? shown(value, p.step), include: included(entry, p, conflicts)
        });
      }
      return rows;
    },

    close() {
      if (!this.expanded) return;
      this.rememberScroll();
      persistView();
      inbox().expanded = false;
      this.replacing = false;
      opener?.focus({ preventScroll: true });
    },
    rememberScroll() {
      if (this.expanded && activeId && this.$refs.body) viewOf(activeId).top = this.$refs.body.scrollTop;
    },
    pick() { this.$refs.files.click(); },
    add(input) { const files = Array.from(input.files || []); input.value = ''; add(files); },
    select,
    toggleFilter() {
      if (!activeId) return;
      const state = viewOf(activeId);
      state.filter = this.filter === 'doubt' ? 'all' : 'doubt';
      state.top = 0;
      refresh();
      scrollToSelection();
      persistView();
    },
    syncBox(input, row) {
      if (row.max == null) input.removeAttribute('max'); else input.setAttribute('max', row.max);
      input.setAttribute('min', row.min);
      input.setAttribute('step', row.step);
      if (document.activeElement !== input && input.value !== row.value) input.value = row.value;
      boxValue(input, tr('import.badNumber', 'Check this number.'));
    },
    editBox(node, row, final) {
      const entry = entries.find(e => e.id === row.entryId);
      if (!entry || entry.id !== activeId) return;
      const edit = entry.edits[row.id] || (entry.edits[row.id] = {});
      if (node.dataset.field === 'value') {
        const value = boxValue(node, tr('import.badNumber', 'Check this number.'));
        edit.invalid = value === undefined;
        edit.draft = node.value;
        if (!edit.invalid) {
          edit.value = value;
          if (!edit.picked) edit.include = value !== null;
          if (final) { delete edit.draft; node.value = shown(value, row.step); }
        }
      } else { edit.include = node.checked; edit.picked = true; }
      edit.touched = true;
      const cached = view.edits[entry.id] || (view.edits[entry.id] = {});
      cached[row.id] = edit;
      persistView();
      this.replacing = false;
      this.msg = null;
      refresh();
      if (final) void save(entry);
    },
    retry() {
      const e = active();
      if (e?.status !== 'failed') return;
      this.msg = null;
      e.status = 'queued';
      refresh();
      save(e).then(work);
    },
    discard() { if (this.canRemove && !this.applying) void forget(active()); },
    cancelReplace() { this.replacing = false; this.msg = null; },
    async apply(replace) {
      const entry = active();
      if (!this.reviewing || this.applying || (replace && !this.replacing)) return;
      this.replacing = false;
      const later = laterValues(entry);
      if (entry.proposals.some(p => included(entry, p, conflicts) && later.has(p.id) && later.get(p.id) !== conflicts.get(p.id))) {
        for (const p of entry.proposals) if (later.has(p.id) && later.get(p.id) !== conflicts.get(p.id) && entry.edits[p.id]) entry.edits[p.id].include = false;
        conflicts = later;
        refresh();
        say(...ERRORS.changed);
        return;
      }
      const bad = entry.proposals.find(p => included(entry, p, conflicts) && entry.edits[p.id]?.invalid);
      if (bad) {
        say(...ERRORS.invalid);
        viewOf(entry.id).filter = 'all';
        refresh();
        this.$nextTick(() => this.$root.querySelector(`[data-key="${CSS.escape(bad.id)}"] [data-field="value"]`)?.reportValidity());
        return;
      }
      const selected = entry.proposals.filter(p => included(entry, p, conflicts) && valueOf(entry, p) != null).map(p => ({ ...p, value: valueOf(entry, p) }));
      this.applying = true;
      try {
        const { count, savedIds, pendingIds, undo } = applyDestination(entry, selected, { store: ledger(), replace });
        const report = destinationOf(entry) === 'battle-report';
        if (!report && guest()) guestUndo = undo;
        else { guestUndo = null; view.undo = { value: undo, report }; }
        removeSuperseded(entry, savedIds);
        if (pendingIds?.length) {
          await clearSaved(entry, pendingIds);
          refresh();
          persistView();
        } else await forget(entry);
        say('import.applied', 'Saved {n} values.', { n: fmt(count) });
      } catch (err) {
        if (err?.code === 'replace') this.replacing = true;
        say(...(ERRORS[err?.code] || (err?.code === 'already' ? OUTCOMES.already : ERRORS.invalid)), { name: entry.name });
      } finally { this.applying = false; }
    },
    undo() {
      if (!this.canUndo || this.applying) return;
      try {
        const result = undoDestination(guestUndo || view.undo.value, { store: ledger() });
        if (guestUndo) guestUndo = null; else view.undo = null;
        say(...(result?.skipped ? ERRORS.changed : ['import.undone', 'Undone.']));
        persistView();
        refresh();
      } catch (err) { say(...(ERRORS[err?.code] || ERRORS.changed)); }
    }
  };
});
