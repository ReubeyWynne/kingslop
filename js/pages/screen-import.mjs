/* One inbox. Screenshots resume across pages; captures stay in memory.
   Reading never changes which file or input the player is working on. */
import { Alpine, words } from '../alpine.mjs';
import { destinationOf, applyDestination, undoDestination } from '../import-destinations.mjs';
import { applyCapture, reviewCapture } from '../capture-destinations.mjs';
import { openIslandCopy } from '../island-handoff.mjs';
import { slotId, slotIsCurrent, slotKey } from '../save-slots.mjs';

const script = new URL(document.currentScript.src);
const site = new URL('../', script);
const readerUrl = new URL('screen-import-reader.mjs', script);
readerUrl.search = script.search;
const VIEW_KEY = 'bh:import:view';
const QUEUE_DB = 'bh-screen-import';
const CAPTURE_LIMIT_MIB = 256;

async function sha256(blob) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
}

function matchesUndo(undo, scope) {
  return undo?.scope?.slotId === scope.slotId && undo.scope.kind === scope.kind &&
    (undo.target === 'ledger' || undo.target === 'report') && undo.value?.type === undo.target;
}

function restoreView(key, scope) {
  if (scope.kind === 'save') try {
    const value = JSON.parse(sessionStorage.getItem(key));
    if (value && value.views && value.edits) return { ...value, undo: matchesUndo(value.undo, scope) ? value.undo : null };
  } catch (_) { /* Storage is optional. */ }
  return { id: null, views: {}, edits: {}, undo: null };
}
const imageFile = file => file && (/^image\//.test(file.type) ||
  (!file.type && /\.(avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp)$/i.test(file.name)));
const captureType = type => /^application\/(?:vnd\.tcpdump\.pcap|x-pcap(?:ng)?)$/i.test(type);
const captureFile = file => file && (/\.(?:pcap|pcapng)$/i.test(file.name) || captureType(file.type));
const importFile = file => captureFile(file) || imageFile(file);
const isCapture = entry => entry?.kind === 'capture';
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
const CAPTURE_OUTCOMES = {
  noData: ['import.capture.noData', 'No supported account data.'],
  login: ['import.capture.login', 'Include the game login in the capture.'],
  tooLarge: ['import.capture.limit', 'Capture is over {n} MiB.'],
  failed: ['import.capture.failed', 'Could not read this capture.']
};
const CAPTURE_GROUPS = {
  inventory: ['import.screen.backpack', 'Backpack items'],
  heroGear: ['import.screen.gear', 'Hero gear'],
  governor: ['import.screen.governor', 'Governor Profile'],
  heroes: ['nav.heroes', 'Heroes'],
  masters: ['masters.title', 'Masters'],
  research: ['research.title', 'Research'],
  islandBuffs: ['import.island.buffs', 'Island buffs']
};
const CAPTURE_FIELDS = {
  level: ['directory.level', 'Level'],
  mastery: ['import.gearMastery', 'Forge mastery'],
  stars: ['directory.stars', 'Stars'],
  widget: ['directory.widgetLevel', 'Widget level'],
  affinity: ['masters.affinity', 'Affinity level'],
  research: ['masters.research', 'Special Research level']
};

function captureValue(row, value) {
  if (value == null) return '—';
  if (row.kind === 'islandBuffs') return number(value / 100, { style: 'percent', maximumFractionDigits: 2 });
  if (typeof value === 'number') return row.kind === 'inventory' && row.id.startsWith('speedup-') ? duration(value) : fmt(value);
  const parts = [];
  for (const key of Object.keys(row.value)) {
    if (JSON.stringify(row.value[key]) === JSON.stringify(row.before?.[key])) continue;
    const v = value[key];
    if (v == null) continue;
    if (key === 'quality' && QUALITY[v]) parts.push(tr(...QUALITY[v]));
    else if (key === 'ready') {
      if (value.affinity >= 10 && value.affinity % 10 === 0) parts.push(v ? tr('import.capture.pending', 'Class pending') : tr('import.capture.classPaid', 'Class paid'));
    } else if (key === 'skills') {
      for (let i = 0; i < v.length; i++) {
        if (v[i] != null && row.value.skills[i] !== row.before?.skills?.[i]) {
          parts.push(tr('directory.skillLevel', 'Skill {n}', { n: fmt(i + 1) }) + ': ' + fmt(v[i]));
        }
      }
    } else if (CAPTURE_FIELDS[key]) {
      const label = key === 'level' && row.kind === 'heroGear' ? tr('import.gearLevel', 'enhancement') : tr(...CAPTURE_FIELDS[key]);
      const display = key === 'stars' ? fmt(Math.floor(v / 6)) + (v % 6 ? '.' + fmt(v % 6) : '') + '★' : fmt(v);
      parts.push(label + ': ' + display);
    }
  }
  return parts.join(' · ') || '—';
}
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
  const scope = { slotId: slotId(), kind: guest() ? 'guest' : 'save' };
  const viewKey = slotKey(VIEW_KEY), database = slotKey(QUEUE_DB);
  const view = restoreView(viewKey, scope), urls = new Map();
  let self, queue, queueReady, reader, reading = false, opener = null, done = 0, download = null;
  let focusOnOpen = false;
  let entries = [], activeId = view.id, conflicts = new Map(), added = 0;
  const active = () => entries.find(entry => entry.id === activeId);
  const inbox = () => Alpine.store('importInbox');
  const persistView = () => {
    if (scope.kind === 'save') try { sessionStorage.setItem(viewKey, JSON.stringify(view)); } catch (_) { /* Per-page UI still works. */ }
  };
  const rememberUndo = value => { view.undo = { scope, target: value.type, value }; persistView(); };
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
    if (isCapture(entry)) return Promise.resolve();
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
  const capturedAccount = entry => entry?.capture?.accounts.find(account => account.id === entry.capture.accountId);

  function buildCaptureReview(entry, changedSet) {
    const state = entry.capture, account = capturedAccount(entry);
    const store = ledger(), snapshot = Alpine.store('ledger').snapshot;
    const destination = state.review?.destination;
    const keep = changedSet && destination?.slotId === scope.slotId && destination.store === store && destination.revision === snapshot?.revision;
    const previousKeys = keep ? new Set(state.review.rows.map(row => row.key)) : null;
    if (!keep) state.confirmed = false;
    state.review = null;
    const next = new Set();
    if (account?.hash && snapshot && store) {
      const rows = account.rows.slice();
      for (const group of account.gearSets) {
        const choice = group.choices.find(option => String(option.id) === state.gear[group.type]);
        if (choice) rows.push(...choice.rows);
      }
      state.review = reviewCapture(rows, snapshot, account.hash, account.legacyHash, { slotId: scope.slotId, revision: snapshot.revision, store });
      for (const row of state.review.rows) {
        const unaffected = previousKeys?.has(row.key) && !(row.kind === 'heroGear' && row.id.startsWith(changedSet + '-'));
        if (unaffected ? state.selected.has(row.key) : !row.conflict) next.add(row.key);
      }
    }
    state.selected = next;
  }

  function chooseAccount(entry, id) {
    const state = entry.capture;
    state.accountId = id;
    state.gear = {};
    for (const group of capturedAccount(entry)?.gearSets || []) {
      if (group.choices.length === 1) state.gear[group.type] = String(group.choices[0].id);
    }
    buildCaptureReview(entry);
  }

  function readCaptureFile(entry) {
    return new Promise((resolve, reject) => {
      const worker = new Worker(self.$root.dataset.captureWorker);
      const finish = (result, failed) => {
        if (!entry.cancel) return;
        worker.terminate();
        entry.cancel = null;
        download = null;
        self.progressRev++;
        if (failed) reject(result); else resolve(result);
      };
      entry.cancel = () => finish({ code: 'cancelled' }, true);
      worker.addEventListener('message', ({ data }) => {
        if (!entry.cancel) return;
        if (data.type === 'progress') {
          download = { kind: 'capture', loaded: data.loaded, total: entry.blob.size };
          self.progressRev++;
        } else finish(data, data.type !== 'result');
      });
      worker.addEventListener('error', event => { event.preventDefault(); finish(null, true); });
      worker.addEventListener('messageerror', () => finish(null, true));
      try { worker.postMessage(entry.blob); }
      catch (_) { finish(null, true); }
    });
  }

  async function readCaptureEntry(entry) {
    try {
      if (entry.blob.size > CAPTURE_LIMIT_MIB * 1024 * 1024) {
        entry.status = 'failed';
        entry.outcome = 'tooLarge';
        return;
      }
      const result = await readCaptureFile(entry);
      if (!result.accounts.length) {
        entry.status = 'empty';
        entry.outcome = result.warnings.some(code => code === 'unattributed' || code === 'encrypted') ? 'login' : 'noData';
        return;
      }
      entry.capture = { accounts: result.accounts, top: 0, openGroups: new Set(), partial: result.warnings.length > 0 };
      entry.status = 'review';
      chooseAccount(entry, result.accounts.length === 1 ? result.accounts[0].id : '');
    } catch (error) {
      entry.status = 'failed';
      entry.outcome = error?.code === 'tooLarge' ? 'tooLarge' : 'failed';
    } finally { entry.blob = null; }
  }

  function scrollToSelection() {
    const id = activeId;
    self.$nextTick(() => {
      const entry = active();
      if (id === activeId && self.expanded) self.$refs.body.scrollTop = (isCapture(entry) ? entry.capture?.top : view.views[id]?.top) || 0;
    });
  }
  function select(id, keepScroll = false) {
    const entry = entries.find(e => e.id === id);
    if (!keepScroll) self.rememberScroll();
    activeId = entry?.id || null;
    if (!isCapture(entry)) view.id = activeId;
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
    entry.cancel?.();
    if (isCapture(entry)) entry.blob = null;
    release(entry.thumbnail);
    entry.proposals.forEach(p => release(p.crop));
    delete view.views[entry.id];
    delete view.edits[entry.id];
    if (activeId === entry.id) {
      activeId = null;
      select(entries[Math.min(index, entries.length - 1)]?.id);
    } else { persistView(); refresh(false); }
    if (isCapture(entry)) return;
    await queueReady;
    await queue.remove(entry.id);
  }

  function add(files) {
    const inputs = Array.from(files || []).filter(importFile);
    if (!inputs.length) return;
    open(null, false);
    self.msg = null;
    const now = Date.now();
    const batch = inputs.map(file => ({
      id: crypto.randomUUID(), hash: null, name: file.name || tr('import.pasted', 'Pasted screenshot'),
      kind: captureFile(file) ? 'capture' : 'image',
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
        if (isCapture(entry)) {
          await readCaptureEntry(entry);
          if (entries.includes(entry)) {
            done++;
            refresh(entry.id === activeId);
          }
          continue;
        }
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

  async function saveCapture(entry) {
    const state = entry.capture, account = capturedAccount(entry), store = ledger();
    if (!self.canSaveCapture) return;
    self.applying = true;
    try {
      const { count, undo } = applyCapture(state.review, [...state.selected], { store, hash: account.hash, slotId: slotId() });
      rememberUndo(undo);
      if (state.accounts.some(account => account.island)) {
        buildCaptureReview(entry);
        self.rev++;
      } else await forget(entry);
      say('import.applied', 'Saved {n} values.', { n: fmt(count) });
    } catch (error) {
      if (error?.code === 'changed' || error?.code === 'already') {
        buildCaptureReview(entry);
        self.rev++;
      }
      say(...(ERRORS[error?.code] || (error?.code === 'already' ? OUTCOMES.already : ERRORS.invalid)), { name: entry.name });
    } finally { self.applying = false; }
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
        if (transfer.items.length && !Array.from(transfer.items).some(item => item.kind === 'file' &&
          (!item.type || item.type.startsWith('image/') || item.type === 'application/octet-stream' || captureType(item.type)))) return;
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
        const files = Array.from(event.dataTransfer?.files || []).filter(importFile);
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
      window.addEventListener('pagehide', () => {
        this.rememberScroll();
        // A page can be kept alive in the back-forward cache after navigation.
        for (const entry of entries.filter(isCapture)) {
          entry.cancel?.();
          entry.blob = null;
          entry.capture = null;
        }
        const count = entries.length;
        entries = entries.filter(entry => !isCapture(entry));
        if (entries.length !== count) {
          if (!active()) select(entries.find(entry => entry.id === view.id)?.id || entries[0]?.id, true);
          else refresh(false);
        }
        persistView();
      });
      const opening = scope.kind === 'guest' ? Promise.resolve(window.ImportQueue.memory()) : window.ImportQueue.open(database);
      queueReady = opening.then(async opened => {
        queue = opened;
        const saved = await queue.all();
        const addedSinceOpen = entries;
        entries = saved.filter(e => e.status !== 'applied' && !isCapture(e)).concat(addedSinceOpen.filter(e => !saved.some(s => s.id === e.id)));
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
    get guestInbox() { return scope.kind === 'guest'; },
    get guestWithoutSheet() { return this.guestInbox && !globalThis.PageSheet?.current; },
    loadMine() {
      const url = new URL(location.href);
      url.searchParams.delete('guest');
      location.assign(url.href);
    },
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
    get reviewingShot() { return this.reviewing && !isCapture(this.entry); },
    get reviewingCapture() { return this.reviewing && isCapture(this.entry); },
    get screenText() { return screenName(this.entry); },
    get destinationText() {
      if (!this.reviewing) return '';
      this.rev;
      const target = guest() ? tr('import.guestSheet', 'Guest sheet') : Alpine.store('saveSlot').name;
      return destinationOf(this.entry) === 'battle-report' ? `${tr('import.simDraft', 'Simulator draft')} · ${target}` : target;
    },
    get files() {
      this.queueRev;
      return entries.map(e => ({
        id: e.id, name: e.name, active: e.id === activeId, label: screenName(e) || e.name,
        state: waitingName(e), status: e.status, src: urlOf(e.thumbnail), capture: isCapture(e)
      }));
    },
    get outcome() {
      const e = this.entry;
      if (isCapture(e)) {
        const message = CAPTURE_OUTCOMES[e.outcome];
        return message ? tr(...message, { n: fmt(CAPTURE_LIMIT_MIB) }) : '';
      }
      const text = e && OUTCOMES[e.status];
      return text ? tr(...text, { name: e.name }) : '';
    },
    get canRetry() { return this.entry?.status === 'failed' && !isCapture(this.entry); },
    get canRemove() { return Boolean(this.entry && (this.entry.status !== 'reading' || isCapture(this.entry))); },
    get canUndo() { this.rev; return matchesUndo(view.undo, scope); },
    get captureAccounts() {
      const state = this.entry?.capture;
      return state?.accounts.map((account, index) => ({
        id: account.id,
        label: (account.name || tr('import.capture.accountNumber', 'Account {n}', { n: fmt(index + 1) })) +
          (account.kingdom ? ' · #' + fmt(account.kingdom) : '')
      })) || [];
    },
    get captureAccount() { return this.captureAccounts.find(account => account.id === this.entry?.capture?.accountId); },
    get captureTime() {
      const at = capturedAccount(this.entry)?.at;
      if (at == null || !Number.isFinite(new Date(at).getTime())) return '';
      return new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(at);
    },
    get captureSets() {
      return (capturedAccount(this.entry)?.gearSets || []).filter(group => group.choices.length > 1).map(group => ({
        ...group, current: this.entry.capture.gear[group.type] || '',
        label: tr('import.capture.gearSet', '{type} gear', { type: tr('gear.' + group.type, group.type) })
      }));
    },
    get captureHasChanges() { return Boolean(this.entry?.capture?.review?.rows.length); },
    get captureIsland() {
      const island = capturedAccount(this.entry)?.island;
      if (!island) return null;
      return { placed: fmt(island.buildings.length), stacks: fmt(island.warehouse.length) };
    },
    showIslandCopy() {
      const island = capturedAccount(this.entry)?.island;
      if (!island || this.applying) return;
      if (this.guestInbox || !slotIsCurrent()) {
        if (this.guestInbox) say('import.island.guest', 'Load mine to open an Island copy you can adopt.');
        else say(...ERRORS.changed);
        return;
      }
      try {
        if (openIslandCopy(island, new URL('island/', site))) this.close();
        else say(...ERRORS.invalid);
      } catch (_) { say(...ERRORS.storage); }
    },
    get captureGroups() {
      const state = this.entry?.capture, groups = new Map();
      for (const row of state?.review?.rows || []) {
        const key = row.kind.startsWith('governor') ? 'governor' : row.kind;
        if (!groups.has(key)) groups.set(key, { key, total: 0, checked: 0, rows: [], open: state.openGroups.has(key) });
        const group = groups.get(key), checked = state.selected.has(row.key);
        group.total++;
        if (checked) group.checked++;
        if (!group.open) continue;
        group.rows.push({
          key: row.key, label: row.labelKey ? tr(row.labelKey, row.label) : row.label,
          before: captureValue(row, row.before), after: captureValue(row, row.value),
          icon: row.icon ? new URL(row.icon, site).href : null,
          checked, conflict: row.conflict
        });
      }
      return Object.keys(CAPTURE_GROUPS).filter(key => groups.has(key)).map(key => {
        const group = groups.get(key);
        return { ...group, label: tr(...CAPTURE_GROUPS[key]), count: fmt(group.checked) + '/' + fmt(group.total) };
      });
    },
    get captureConfirmLabel() {
      return tr('import.capture.confirm', 'Confirm destination: {sheet}', { sheet: this.destinationText });
    },
    get captureRevisionChanged() {
      const state = this.entry?.capture;
      const destination = state?.review?.destination;
      return !!destination && (!slotIsCurrent() || destination.slotId !== slotId() || destination.store !== ledger() || destination.revision !== Alpine.store('ledger').snapshot?.revision);
    },
    get canSaveCapture() {
      const state = this.entry?.capture;
      return Boolean(state?.confirmed && state.review && state.selected.size && !this.captureRevisionChanged);
    },
    chooseCaptureAccount(id) {
      if (!this.reviewingCapture || this.applying) return;
      chooseAccount(active(), id);
      this.msg = null;
      this.rev++;
    },
    chooseCaptureSet(type, id) {
      if (!this.reviewingCapture || this.applying) return;
      const entry = active();
      entry.capture.gear[type] = id;
      buildCaptureReview(entry, type);
      this.msg = null;
      this.rev++;
    },
    toggleCaptureGroup(key, open) {
      const state = this.entry?.capture;
      if (!state || state.openGroups.has(key) === open) return;
      if (open) state.openGroups.add(key); else state.openGroups.delete(key);
      this.rev++;
    },
    toggleCaptureValue(key, checked) {
      if (!this.reviewingCapture || this.applying) return;
      const selected = active().capture.selected;
      if (checked) selected.add(key); else selected.delete(key);
      this.rev++;
    },
    confirmCaptureTarget(checked) {
      if (!this.reviewingCapture || this.applying) return;
      active().capture.confirmed = checked && !this.captureRevisionChanged;
      this.rev++;
    },
    refreshCapture() {
      if (!this.reviewingCapture || this.applying) return;
      buildCaptureReview(active());
      this.rev++;
    },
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
      if (this.replacing) return `${tr(...ERRORS.replace)} ${this.destinationText}`;
      this.progressRev;
      if (this.msg) return tr(this.msg.key, this.msg.fallback, this.msg.vars);
      if (this.reading) {
        if (download) {
          const mb = n => number(n / 1e6, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 });
          const vars = { loaded: mb(download.loaded), total: download.total ? mb(download.total) : '' };
          if (download.kind === 'capture') return tr('import.capture.reading', 'Reading capture · {loaded} of {total}', vars);
          return download.total ? tr('import.downloadingOf', 'Downloading OCR · {loaded} of {total}', vars) : tr('import.downloading', 'Downloading OCR · {loaded}', vars);
        }
        return tr('import.readingOf', 'Reading {i} of {n}', { i: fmt(done + 1), n: fmt(done + entries.filter(waiting).length) });
      }
      if (this.storageLimited) return tr('import.pageOnly', 'Queue lasts on this page only.');
      if (!this.hasFiles) return tr('import.capture.formats', 'Images, .pcap or .pcapng');
      return '';
    },
    get tiles() {
      const entry = this.entry;
      if (!this.reviewingShot) return [];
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
      if (!this.expanded || !activeId || !this.$refs.body) return;
      const entry = active(), top = this.$refs.body.scrollTop;
      if (isCapture(entry)) {
        if (entry.capture) entry.capture.top = top;
      } else if (entry) viewOf(activeId).top = top;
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
      if (e?.status !== 'failed' || isCapture(e)) return;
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
      if (!slotIsCurrent()) { say(...ERRORS.changed); return; }
      if (isCapture(entry)) return saveCapture(entry);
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
        rememberUndo(undo);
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
      if (!slotIsCurrent()) { say(...ERRORS.changed); return; }
      try {
        const result = undoDestination(view.undo.value, { store: ledger() });
        view.undo = null;
        say(...(result?.skipped ? ERRORS.changed : ['import.undone', 'Undone.']));
        persistView();
        refresh();
      } catch (err) { say(...(ERRORS[err?.code] || ERRORS.changed)); }
    }
  };
});
