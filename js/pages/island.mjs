/* The Island page. One canvas draws the board (js/island-board.mjs); everything you read or
   press is markup in island/index.html, bound here with x-data="island". No toolbar: tapping
   open ground offers what fits there, tapping a piece opens its card, pressing and holding a
   piece lifts it, and a loaded brush places or paints. The plan itself lives in IslandModel;
   this file holds what is picked and open, which pieces are yours, and saves. */
import { Alpine } from '../alpine.mjs';
import IslandModel from '../island-model.mjs';
import { islandBoard, thumb, loadScript } from '../island-board.mjs';
import { projectIsland } from '../island-capture.mjs';
import { canAdoptIsland, OPEN_ISLAND_COPY, takeIslandCopy } from '../island-handoff.mjs';
import islandBuffs from '../island-buffs.json' with { type: 'json' };
import { islandBuffSources } from '../island-buff-sources.mjs';
import { isGuest, slotIsCurrent, slotKey, slotName } from '../save-slots.mjs';

const DATA = globalThis.ISLAND_DATA, N = DATA.size, ORIGIN = DATA.origin;
const BY_ID = new Map(DATA.pieces.map(piece => [piece.id, piece]));
const PLAN_KEY = slotKey('bh:island-plan:v1'), RECENT_KEY = 'bh:island-recent:v1', TAUGHT_KEY = 'bh:island-taught:v1';
const CLEAR = '__clear', FOUNTAIN = 'build_7000'; // every island has exactly one Fountain
const KINDS = [['building', 'Buildings'], ['decor', 'Small buildings'], ['hedge', 'Hedges & lamps'], ['surface', 'Paths & water'], ['tree', 'Trees']].map(([kind, label]) => ({ kind, label }));
const BLANK = { pieces: [[27 * N + 27, FOUNTAIN, 0]], surfaces: [] };

function read(key, fallback) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } }
function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; } }
const fmt = new Intl.NumberFormat('en-GB').format;
const fmtBuff = new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: 2 }).format;
const dateFmt = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const capText = d => !d.limit ? '' : d.limit === 1 ? 'One per island.' : 'Up to ' + fmt(d.limit) + ' per island.';
const wonders = [
  { id: 8511, slug: 'golden-sunset', name: 'Golden Sunset Lighthouse', kind: 'wonder' },
  { id: 8512, slug: 'harbor-of-hope', name: 'Harbor of Hope', kind: 'wonder' }
];
const ownKey = d => (d.kind === 'wonder' ? 'island-wonder-' : 'island-piece-') + d.id;
const decorations = [...DATA.pieces.filter(d => !d.archived && d.slug !== FOUNTAIN), ...wonders];
const WONDER_BY_ID = new Map(wonders.map(d => [d.id, d]));
const DECORATION_BY_SLUG = new Map(decorations.map(d => [d.slug, d]));
const byAuthored = (a, b) => (b.authored ? 1 : 0) - (a.authored ? 1 : 0);

function readPlan(model) {
  const saved = read(PLAN_KEY, null);
  if (saved && model.load(saved) >= 0) return Array.isArray(saved.capture?.warehouse) ? saved.capture : null;
  model.load(BLANK);
  return null;
}

function captureEvidence(copy) {
  const { at, buildings, warehouse, clearing, cleared, skins, ownedSkins } = copy;
  return { at, buildings, warehouse, clearing, cleared, skins, ownedSkins };
}

function observedStock(evidence) {
  const stock = new Map();
  if (!Array.isArray(evidence?.buildings)) return stock;
  const row = id => {
    if (!stock.has(id)) stock.set(id, { placed: 0, stored: 0 });
    return stock.get(id);
  };
  for (const building of evidence.buildings) if (BY_ID.has(building?.id)) row(building.id).placed++;
  for (const entry of evidence.warehouse) {
    if (BY_ID.has(entry?.id) && Number.isSafeInteger(entry.count) && entry.count >= 0) row(entry.id).stored += entry.count;
  }
  return stock;
}

function sourceLabel({ kind, id, level, points }) {
  const name = kind === 'building' ? BY_ID.get(id)?.name || `Piece #${id}` : WONDER_BY_ID.get(id)?.name || `Island skin #${id}`;
  return `${name} · Lv ${fmt(level)} · +${fmtBuff(points / islandBuffs.scale / 100)}`;
}

Alpine.data('island', (artBase, examplesSrc) => {
  // The plan and the board stay outside Alpine's reactivity; `rev` is what bindings track.
  const model = IslandModel.create(DATA.pieces, N, ORIGIN), def = model.def;
  let board = null, hintTimer = 0, guardTimer = 0, examples = null;
  let evidence, stock, buffSources;
  function setEvidence(value) {
    evidence = value;
    stock = observedStock(evidence);
    buffSources = islandBuffSources(evidence);
  }
  setEvidence(readPlan(model));
  const store = (() => { try { const s = globalThis.PlayerLedger.current(); s.snapshot(); return s; } catch (e) { return null; } })();
  const onCapture = event => { if (view.openCapture(event.detail)) event.preventDefault(); };
  let view;

  return {
    rev: 0, owns: {}, hasStore: !!store,
    collectionQuery: '', collectionOwned: false, collectionStatus: '',
    owner: { mine: true }, full: false, deckOpen: false, jump: false, examples: [],
    brush: null, pending: null, lifted: null, cardId: null, ground: null,
    islandInfoOpen: false,
    hint: '', hintShown: false, status: '', guarded: false,
    sheetOpen: false, kind: 'building', query: '', kinds: KINDS,
    recent: read(RECENT_KEY, ['garden_path', 'lush_elegy', 'tree_fir', 'build_7035']).filter(s => s === CLEAR || def(s) && !def(s).archived),

    fmtCount: fmt,
    init() {
      view = this;
      Alpine.effect(() => { Alpine.store('ledger').v; this.readOwns(); });
      // The report stats widget shows what an Island read from a screenshot would change
      // against the buffs the save holds (js/report-stats-engine.mjs fromIslandDiff).
      Alpine.effect(() => { this.rev; Alpine.store('ledger').v; this.publishBuffs(); });
      board = islandBoard(this.$refs.board, this.$refs.canvas, this, model, artBase, { pop: this.$refs.pop, confirm: this.$refs.confirm, quick: this.$refs.quick, deck: this.$refs.deck, drop: this.$refs.drop });
      if (!read(TAUGHT_KEY, false)) this.say('Tap open ground to see what fits there', true);
      this.setFull(this.full);
      if (read(TAUGHT_KEY, false)) this.overLimits();
      document.addEventListener(OPEN_ISLAND_COPY, onCapture);
      const incoming = takeIslandCopy();
      if (incoming && !this.openCapture(incoming)) this.say('This Island snapshot could not be placed on the board.');
      const later = globalThis.requestIdleCallback || (fn => setTimeout(fn, 400));
      later(() => this.loadExamples());
    },
    destroy() {
      document.removeEventListener(OPEN_ISLAND_COPY, onCapture);
      if (board) board.destroy();
    },

    publishBuffs() {
      const bus = globalThis.ReportStats, saved = Alpine.store('ledger').snapshot?.island?.buffs;
      if (!bus) return;
      if (!buffSources || !saved) { bus.clear('island'); return; }
      const draft = {}, percent = {};
      buffSources.forEach((source, id) => { draft[id] = { points: source.points }; });
      Object.entries(saved).forEach(([id, value]) => { percent[id] = value / 100; });
      const changed = Object.keys(Object.assign({}, draft, percent)).filter(id => id >= 10101 && id <= 10116).some(id => (draft[id] ? draft[id].points / islandBuffs.scale / 100 : 0) !== (percent[id] || 0));
      if (changed) bus.publish({ source: 'island', label: globalThis.BH.tr('import.island.title', 'The Island'), island: { draft, saved: percent, scale: islandBuffs.scale * 100 } });
      else bus.clear('island');
    },
    get savedBuffRows() {
      this.rev;
      const island = Alpine.store('ledger').snapshot?.island;
      return Object.entries(island?.buffs || {}).map(([id, value]) => {
        const source = buffSources?.get(Number(id)), observed = island.provenance[id]?.observedAt;
        const matching = this.owner.mine && source && Date.parse(observed) === evidence?.at && source.points / islandBuffs.scale === value;
        return { id, label: islandBuffs.attributes[id]?.[0] || `Buff #${id}`, value: fmtBuff(value / 100),
          sources: matching ? source.contributors.map(sourceLabel) : [] };
      });
    },
    get capturedBuffRows() {
      this.rev;
      return [...(buffSources || [])].map(([id, source]) => ({
        id, label: islandBuffs.attributes[id]?.[0] || `Buff #${id}`,
        value: fmtBuff(source.points / islandBuffs.scale / 100), sources: source.contributors.map(sourceLabel)
      }));
    },

    /* The capture only creates a local draft. Adopting it never writes player inventory. */
    openCapture({ slotId, island }) {
      if (typeof slotId !== 'string' || !canAdoptIsland(slotId)) return false;
      const copy = projectIsland(island, DATA);
      if (!copy || !(copy.counts.pieces + copy.counts.surfaces)) return false;
      this.closeAll(); this.closeDeck(); this.unloadBrush(); this.reject();
      this.lifted = null;
      this.islandInfoOpen = false;
      if (model.load(copy.plan) < 0) return false;
      setEvidence(captureEvidence(copy));
      this.owner = { mine: false, capture: true, name: 'Imported Island', slotId };
      this.rev++;
      this.setFull(true, true);
      this.$nextTick(() => this.$refs.captureDetails?.focus({ preventScroll: true }));
      this.overLimits();
      return true;
    },
    get islandEvidence() {
      this.rev;
      return !!(evidence && Array.isArray(evidence.warehouse)) || model.unmapped.length > 0;
    },
    get evidenceFacts() {
      this.rev;
      const at = evidence?.at;
      const clearing = evidence?.cleared === true ? 'All trees cleared' : evidence?.clearing?.length ? fmt(evidence.clearing.length) + ' clearing entries recorded' : '';
      const skins = evidence?.skins?.length ? 'Scene skin: ' + evidence.skins.map(skin => '#' + fmt(skin.id)).join(', ') : '';
      return {
        placed: model.pieces.size + model.surfaces.size + model.unmapped.length,
        unmapped: model.unmapped.length,
        stacks: evidence?.warehouse?.length ?? 0,
        captured: typeof at === 'number' && Number.isFinite(new Date(at).getTime()) ? dateFmt.format(at) : '',
        mapNotes: clearing && skins ? clearing + ' · ' + skins : clearing || skins
      };
    },
    get warehouseRows() {
      this.rev;
      if (!this.islandInfoOpen || !Array.isArray(evidence?.warehouse)) return [];
      return evidence.warehouse.map(({id, level, count}, index) => ({
        index, name: BY_ID.get(id)?.name || 'Piece #' + id, level: level == null ? '—' : fmt(level), count: fmt(count)
      }));
    },
    get unresolvedRows() {
      this.rev;
      if (!this.islandInfoOpen) return [];
      return model.unmapped.map((row, index) => ({
        index, name: BY_ID.get(row.id)?.name || (row.id != null ? 'Piece #' + row.id : String(row.slot?.[1] ?? 'Unknown piece')),
        at: row.x != null ? fmt(row.x) + ', ' + fmt(row.y) : row.cell != null ? fmt(row.cell % N + ORIGIN) + ', ' + fmt(Math.floor(row.cell / N) + ORIGIN) : '—',
        level: row.level == null ? '—' : fmt(row.level),
        facing: row.facing == null ? '—' : fmt(row.facing)
      }));
    },

    /* ---- yours ---- */
    readOwns() {
      const owns = {};
      if (store) try {
        const inv = store.snapshot().inventory;
        for (const d of decorations) {
          const entry = inv[ownKey(d)];
          if (entry?.status === 'confirmed') owns[d.slug] = entry.amount;
        }
      } catch { /* Unreadable: nothing marked. */ }
      this.owns = owns;
    },
    owned(slug) {
      if (this.owner.capture) return null;
      const captured = stock.get(def(slug)?.id);
      return this.owns[slug] ?? (captured ? captured.placed + captured.stored : null);
    },
    isYours(slug) { return this.owned(slug) > 0; },
    get anyOwned() { return !this.owner.capture && (stock.size > 0 || Object.values(this.owns).some(n => n > 0)); },
    get collection() {
      this.rev;
      const query = this.collectionQuery.trim().toLowerCase();
      return decorations.filter(d => d.name.toLowerCase().includes(query)).map(d => {
        const observed = stock.get(d.id), manual = this.owner.capture ? null : this.owns[d.slug];
        const wonder = d.kind === 'wonder';
        const capturedSkin = wonder && evidence?.ownedSkins?.find(skin => skin.id === d.id);
        const amount = manual ?? (wonder ? capturedSkin?.level ?? null : observed ? observed.placed + observed.stored : null);
        return {
          id: d.id, slug: d.slug, kind: d.kind, name: d.name, img: d.icon ? `${artBase}${d.id}.webp` : null,
          amount, manual: manual ?? '', wonder, owned: amount > 0 || manual == null && !!capturedSkin,
          max: wonder ? Math.max(...Object.keys(islandBuffs.skins[d.id]).map(Number)) : 1e15,
          placeholder: wonder ? capturedSkin?.level ?? 'Unknown' : observed ? observed.placed + observed.stored : 'Unknown',
          source: wonder ? (capturedSkin ? 'Owned in the last capture' : '') :
            (observed ? `Last capture: ${fmt(observed.placed)} placed · ${fmt(observed.stored)} in warehouse` : ''),
          buffs: [...(buffSources || [])].flatMap(([id, source]) => source.contributors
            .filter(entry => entry.kind === (wonder ? 'skin' : 'building') && entry.id === d.id)
            .map(entry => `${islandBuffs.attributes[id]?.[0] || `Buff #${id}`} · Lv ${fmt(entry.level)} · +${fmtBuff(entry.points / islandBuffs.scale / 100)}`)),
        };
      }).filter(row => !this.collectionOwned || row.owned);
    },
    get collectionGroups() {
      const rows = this.collection;
      return [{ kind: 'wonder', label: 'Wonders' }, ...KINDS].map(({ kind, label }) => ({ kind, label, rows: rows.filter(row => row.kind === kind) }))
        .filter(group => group.rows.length);
    },
    setOwned(slug, input) {
      const value = input.value === '' ? null : input.valueAsNumber;
      if (!input.reportValidity()) return;
      this.writeOwned(DECORATION_BY_SLUG.get(slug), value);
    },
    writeOwned(d, value) {
      if (!store || !d || this.owner.capture || !slotIsCurrent()) return;
      try { store.setBalance(ownKey(d), value, 'manual'); this.collectionStatus = ''; }
      catch { this.collectionStatus = 'Your save could not be updated.'; this.say(this.collectionStatus); }
      this.readOwns();
    },
    // A piece as the lists show it: its art (or a swatch) and the line under its name.
    piece(d, meta) {
      const own = this.owned(d.slug), yours = own > 0;
      return { slug: d.slug, name: d.name, img: d.icon ? artBase + d.id + '.webp' : null, swatch: 'background:' + d.swatch, own: yours || !this.anyOwned ? 'yes' : 'no', meta: meta != null ? meta : yours ? 'yours ×' + own : own === 0 ? 'not owned' : 'not marked' };
    },

    /* ---- the plan ---- */
    save() {
      if (!this.owner.mine) return false;
      if (isGuest()) return true;
      const plan = model.toJSON();
      if (evidence) plan.capture = evidence;
      return write(PLAN_KEY, plan);
    },
    touched() { this.rev++; },
    redraw() { this.$nextTick(() => board && board.invalidate()); },
    committed() { this.save(); this.rev++; this.redraw(); },
    remember(slug) { this.recent = [slug].concat(this.recent.filter(s => s !== slug)).slice(0, 5); write(RECENT_KEY, this.recent); },
    get canUndo() { this.rev; return model.canUndo; },
    undo() { if (model.undo()) { this.closeAll(); this.committed(); } },
    clearCell(r, c) { const hit = model.pieceAt(r, c); if (!hit || hit.slug !== FOUNTAIN) model.clear(r, c); },
    paintable(slug) { if (slug === CLEAR) return true; const d = def(slug); return d.w === 1 && d.h === 1; },
    overLimits() {
      const over = model.over(), names = Object.keys(over);
      if (names.length) this.say(names.length === 1 ? def(names[0]).name + ' is over its limit: ' + over[names[0]][0] + ' of ' + over[names[0]][1] : names.length + ' kinds of piece are over their limit on this plan', false);
    },

    /* ---- messages ---- */
    say(text, hold) {
      this.hint = text; this.hintShown = true; this.status = text;
      clearTimeout(hintTimer);
      if (!hold) hintTimer = setTimeout(() => { this.hintShown = false; }, 2600);
    },
    hush() { this.hintShown = false; },
    taught() { if (!read(TAUGHT_KEY, false)) { write(TAUGHT_KEY, true); this.hintShown = false; } },
    // A touch that opens a card must not also press what appears under the finger.
    guard() { this.guarded = true; clearTimeout(guardTimer); guardTimer = setTimeout(() => { this.guarded = false; }, 380); },

    /* ---- open ground: what fits here ---- */
    rankRecent(a, b) {
      const ra = this.recent.indexOf(a.slug), rb = this.recent.indexOf(b.slug);
      return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb) || b.w * b.h - a.w * a.h || a.id - b.id;
    },
    get groundView() {
      const g = this.ground; this.rev;
      if (!g) return null;
      const fitting = DATA.pieces.filter(d => !d.archived && d.kind !== 'surface' && d.slug !== FOUNTAIN && model.room(d.slug) > 0 && model.anchorFor(d.w, d.h, g.r, g.c, -1)).sort((a, b) => this.rankRecent(a, b));
      const size = d => this.piece(d, d.w + '×' + d.h);
      const path = this.recent.filter(s => s !== CLEAR && model.isSurface(s))[0] || 'garden_path';
      const surface = model.surfaceDetails(g.r * N + g.c);
      return {
        yours: fitting.filter(d => this.isYours(d.slug)).map(size),
        others: fitting.filter(d => !this.isYours(d.slug)).slice(0, 24).map(size),
        othersLabel: this.anyOwned ? 'Not yours yet · plan anyway' : 'Fits here',
        surface: surface && def(surface.slug).name + (surface.level == null ? '' : ' · Level ' + fmt(surface.level)),
        empty: !fitting.length, path, pathLabel: def(path).name + ' from here'
      };
    },
    openGround(r, c) { this.closeAll(); this.ground = { r, c }; this.guard(); this.say('', false); this.hintShown = false; this.redraw(); },
    pick(slug) { const at = this.ground; this.closeAll(); this.stage(slug, at.r, at.c); },
    pathHere(slug) { const at = this.ground; this.loadBrush(slug); model.edit(() => { model.paint(this.brush, at.r, at.c); }); this.committed(); },

    /* ---- staging a piece ---- */
    stage(slug, r, c) {
      if (model.room(slug) <= 0) { this.noRoom(slug); return; }
      const d = def(slug), a = model.anchorFor(d.w, d.h, r, c, -1);
      this.pending = { slug, r: a ? a.r : r - Math.floor(d.h / 2), c: a ? a.c : c - Math.floor(d.w / 2), w: d.w, h: d.h, ok: !!a };
      this.say('Drag to nudge it, then ✓', true);
      this.redraw();
    },
    accept() {
      const p = this.pending; if (!p) return;
      if (!p.ok) { this.say('Something is in the way there.'); return; }
      const slug = p.slug, first = !read(TAUGHT_KEY, false);
      model.edit(() => { model.place(slug, p.r, p.c, p.w, p.h); });
      this.remember(slug); this.taught();
      this.pending = null; this.hintShown = false;
      // The first piece placed teaches the one gesture nothing on screen shows.
      this.say(def(slug).name + ' placed' + (first ? ' · press and hold it to move it' : ''), first);
      this.committed();
    },
    reject() { this.pending = null; this.hintShown = false; this.redraw(); },

    /* ---- a piece's card ---- */
    openCard(id) { this.closeAll(); this.cardId = id; this.guard(); this.redraw(); },
    closeCard() { this.cardId = null; this.redraw(); },
    get card() {
      this.rev;
      const p = this.cardId != null ? model.pieces.get(this.cardId) : null;
      if (!p) return null;
      const d = def(p.slug), placedN = model.counts()[p.slug] || 0, own = this.owned(p.slug), notes = [], fountain = p.slug === FOUNTAIN;
      const level = d.levelData?.find(row => row.level === p.level);
      const prosperity = level?.prosper ?? (p.level == null && !evidence ? d.prosper : null);
      const turnable = model.canTurn(p.id);
      if (fountain) notes.push({ text: 'The Fountain is fixed in a plan.' });
      else if (d.effect) notes.push({
        warn: placedN > d.effect,
        text: d.effect === 1 ? 'Only the highest-level placed copy contributes.' : 'Up to ' + fmt(d.effect) + ' of the highest-level placed copies contribute.'
      });
      if (!fountain && d.limit) notes.push(placedN > d.limit ? { warn: true, text: capText(d) + ' This plan has ' + fmt(placedN) + '.' } : { text: capText(d) });
      if (d.archived) notes.push({ text: 'Not listed in the game’s current decoration catalogue.' });
      if (own !== null && placedN > own) notes.push({ warn: true, text: 'You own ' + own + '; this plan uses ' + placedN + '.' });
      if (!notes.length) notes.push({ text: 'Decoration.' });
      // Notes run on one line, a space between each.
      notes.forEach((n, i) => { n.gap = i ? ' ' : ''; });
      return {
        piece: this.piece(d), name: d.name, fountain, notes, own: own === null ? '?' : String(own), turnable, more: !fountain && !d.archived && model.room(p.slug) > 0,
        meta: p.w + '×' + p.h + (p.level == null ? '' : ' · Level ' + fmt(p.level)) +
          (turnable && p.facing != null ? ' · Facing ' + p.facing : '') +
          (prosperity ? ' · +' + fmt(prosperity) + ' prosperity' : '') + ' · ' + (p.c + ORIGIN) + ', ' + (p.r + ORIGIN)
      };
    },
    turn() { const id = this.cardId; if (!model.edit(() => model.turn(id))) this.say('No room to turn it here'); this.committed(); },
    more() { const p = model.pieces.get(this.cardId); if (p) this.loadBrush(p.slug); },
    own(step) {
      const p = model.pieces.get(this.cardId); if (!p || !store) return;
      this.writeOwned(def(p.slug), Math.max(0, (this.owned(p.slug) ?? 0) + step));
    },
    removeSelected() {
      const p = model.pieces.get(this.cardId);
      if (!p || p.slug === FOUNTAIN) return;
      model.edit(() => { model.remove(p.id); });
      this.closeCard(); this.say(def(p.slug).name + ' removed · ↶ brings it back'); this.committed();
    },
    // A piece the island has no more room for: show the one already placed, or say so.
    noRoom(slug) {
      const d = def(slug), n = model.count(slug);
      if (d.limit === 1 && d.kind !== 'surface') {
        let have = null;
        model.pieces.forEach(p => { if (!have && p.slug === slug) have = p; });
        if (have) { board.look(have); this.openCard(have.id); this.say(d.name + ' is one per island, and yours is here'); return; }
      }
      this.say('The island holds ' + fmt(d.limit) + ' ' + d.name + (d.limit === 1 ? '' : 's') + ', and this plan has ' + fmt(n));
    },

    /* ---- the brush and the strip ---- */
    loadBrush(slug) {
      if (slug !== CLEAR && model.room(slug) <= 0 && !this.paintable(slug)) { this.closeAll(); this.noRoom(slug); return; }
      this.closeAll();
      this.brush = slug;
      if (slug !== CLEAR) this.remember(slug);
      this.taught();
      this.say(slug === CLEAR ? 'Drag over pieces and paths to clear them' : this.paintable(slug) ? 'Drag to paint · two fingers to look around' : 'Tap open ground to place');
      this.redraw();
    },
    unloadBrush() { this.brush = null; if (board) board.forget(); this.redraw(); },
    get recentPieces() { return this.recent.filter(s => s !== CLEAR).map(s => this.piece(def(s))); },
    get brushView() {
      this.rev;
      const b = this.brush; if (!b) return null;
      if (b === CLEAR) return { eraser: true, name: 'Eraser', line: [{ text: 'tap or drag over pieces and paths' }] };
      const d = def(b), n = model.count(b), line = [{ text: fmt(n) + (d.limit ? ' / ' + fmt(d.limit) : ''), warn: !!(d.limit && n >= d.limit) }];
      let rest = (d.gems ? ' · ' + fmt(n * d.gems) + ' gems' : '') + (d.kind === 'surface' ? ' · drag to paint' : this.paintable(b) ? ' placed · tap or drag' : ' placed · tap open sand');
      const own = this.owned(b);
      if (own !== null && n > own) { line.push({ text: rest + ' · ' }); line.push({ text: 'you own ' + own, warn: true }); }
      else line.push({ text: rest });
      return { eraser: false, name: d.name, piece: this.piece(d), line };
    },

    /* ---- the catalogue ---- */
    openSheet() { this.closeAll(); this.query = ''; this.sheetOpen = true; },
    closeSheet() { this.sheetOpen = false; },
    pickKind(kind) { this.kind = kind; this.query = ''; },
    get sheet() {
      this.rev;
      const q = this.query.trim().toLowerCase(), counts = model.counts();
      const list = DATA.pieces.filter(d => !d.archived && d.slug !== FOUNTAIN).filter(d => q ? d.name.toLowerCase().includes(q) : d.kind === this.kind);
      const row = d => {
        const n = counts[d.slug] || 0, own = this.owned(d.slug), placed = n ? (d.limit ? n + '/' + d.limit : n) + ' placed' : (d.limit === 1 ? 'one only' : '');
        return this.piece(d, (own > 0 ? 'yours ×' + own : own === 0 ? 'not owned' : '') + (placed ? (own !== null ? ' · ' : '') + placed : ''));
      };
      const yours = list.filter(d => this.isYours(d.slug)), others = list.filter(d => !this.isYours(d.slug));
      return { yours: yours.map(row), others: others.map(row), othersLabel: yours.length || this.anyOwned ? 'Not yours yet' : 'Every piece', empty: !list.length };
    },

    closeAll() { this.ground = null; if (this.cardId != null) this.closeCard(); this.closeSheet(); this.redraw(); },

    /* ---- what a tap, a press and a drop mean (the board reads the gestures) ---- */
    tap(r, c) {
      if (this.deckOpen) { this.closeDeck(); return; }
      if (this.ground || (this.cardId != null && !model.pieceAt(r, c))) { this.closeAll(); return; }
      const pending = this.pending;
      if (pending) {
        if (model.inside(r, c)) { const d = def(pending.slug), a = model.anchorFor(d.w, d.h, r, c, -1); pending.r = a ? a.r : r - Math.floor(d.h / 2); pending.c = a ? a.c : c - Math.floor(d.w / 2); pending.ok = !!a; this.redraw(); }
        return;
      }
      const brush = this.brush;
      if (brush) {
        if (brush !== CLEAR && model.room(brush) <= 0) { this.noRoom(brush); return; }
        if (this.paintable(brush)) {
          const gone = brush === CLEAR && model.pieceAt(r, c);
          model.edit(() => { if (brush === CLEAR) this.clearCell(r, c); else model.paint(brush, r, c); });
          if (gone && gone.slug !== FOUNTAIN) this.say(def(gone.slug).name + ' removed');
        } else {
          const b = def(brush), at = model.anchorFor(b.w, b.h, r, c, -1);
          if (!at) { this.say('No room for ' + b.name + ' here'); return; }
          model.edit(() => { model.place(brush, at.r, at.c); });
        }
        this.committed(); return;
      }
      const hit = model.pieceAt(r, c);
      if (hit) this.openCard(hit.id);
      else if (model.inside(r, c)) this.openGround(r, c);
      else this.closeAll();
    },
    liftAt(id) {
      const p = model.pieces.get(id);
      if (!p) return;
      this.closeAll();
      this.lifted = { id, r: p.r, c: p.c, ok: true, overDrop: false };
      if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { /* not allowed */ } }
      this.say('Drop it to move it, or on the bar to remove it', true);
      this.redraw();
    },
    dropLifted() {
      const l = this.lifted, p = model.pieces.get(l.id);
      this.lifted = null; this.hintShown = false;
      if (l.overDrop) { model.edit(() => { model.remove(l.id); }); this.say(def(p.slug).name + ' removed · ↶ brings it back'); }
      else if (l.ok && (l.r !== p.r || l.c !== p.c)) { model.edit(() => { model.move(l.id, l.r, l.c); }); this.say(def(p.slug).name + ' moved'); }
      else if (!l.ok) this.say('No room there; it stayed where it was');
      this.committed();
    },

    /* ---- presets ---- */
    loadExamples() {
      if (examples) return Promise.resolve();
      return loadScript(examplesSrc).then(() => { examples = globalThis.ISLAND_EXAMPLES || []; this.examples = examples.slice().sort(byAuthored); });
    },
    // Draws a preset's (or your saved plan's) picture onto a canvas in the list.
    thumb(canvas, slug) { thumb(canvas, slug ? examples.find(e => e.slug === slug) : read(PLAN_KEY, BLANK), def); },
    get deckList() { return [{ slug: '', name: 'Your plan', tag: 'Yours' }].concat(this.examples.map(ex => ({ slug: ex.slug, name: ex.name, tag: ex.authored ? 'Ours' : 'Game layout' }))); },
    current(slug) { return slug === (this.owner.mine ? '' : this.owner.slug); },
    // The carousel keeps the plan on the board in view: at once when it opens, gently after.
    reveal(card) { const smooth = !this.jump && !matchMedia('(prefers-reduced-motion: reduce)').matches; this.jump = false; if (card.scrollIntoView) card.scrollIntoView({ inline: 'center', block: 'nearest', behavior: smooth ? 'smooth' : 'auto' }); },
    openPreset(slug) {
      const ex = examples.find(e => e.slug === slug);
      if (!ex) return;
      this.closeAll(); this.unloadBrush(); this.reject();
      this.owner = { mine: false, name: ex.name, slug: ex.slug };
      setEvidence(null);
      model.load(ex);
      this.committed();
      this.setFull(true, true);
      this.overLimits();
    },
    backToMine() {
      this.owner = { mine: true };
      setEvidence(readPlan(model));
      this.islandInfoOpen = false;
      this.unloadBrush(); this.reject();
      this.lifted = null;
      this.closeAll(); this.rev++; this.redraw();
      this.$nextTick(() => board.fit(false));
    },
    preset(slug) { this.loadExamples().then(() => { this.openPreset(slug); this.openDeck(); }); },
    pickPreset(slug) { if (slug) this.openPreset(slug); else if (!this.owner.mine) this.backToMine(); },
    keep() {
      if (!canAdoptIsland(this.owner.slotId) || !window.confirm(`Replace the saved plan in ${slotName()} with this copy?`) || !canAdoptIsland(this.owner.slotId)) return;
      const previous = this.owner;
      this.owner = { mine: true };
      if (!this.save()) {
        this.owner = previous;
        this.say('Your saved plan could not be replaced.');
        return;
      }
      this.islandInfoOpen = false;
      this.rev++;
      this.say('Kept as your plan');
      if (this.deckOpen) this.closeDeck();
    },

    /* ---- the preset carousel inside the board ----
       Your own plan first, then every preset. A tap swaps the board to it straight away (a copy,
       until kept), so flicking through is a swipe and a tap, never a trip down the page. */
    openDeck() {
      this.loadExamples().then(() => {
        this.closeAll(); this.unloadBrush(); this.reject();
        this.jump = true; this.deckOpen = true; this.guard();
        this.$nextTick(() => board.fit(true));
      });
    },
    closeDeck() { this.deckOpen = false; },
    browse() { if (this.deckOpen) this.closeDeck(); else this.openDeck(); },

    /* Fullscreen is an explicit board view. */
    setFull(on, fit) {
      this.full = on;
      if (!on) window.scrollTo(0, 0);
      this.$nextTick(() => { board.resize(); if (fit) board.fit(true); });
    },
    // The page carousel also answers ← and →; in full screen those keys stay with the board.
    holdArrows(e) {
      if (!this.full || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      if (e.target && e.target.closest && e.target.closest('input, textarea, select, dialog')) return;
      e.preventDefault();
    }
  };
});
