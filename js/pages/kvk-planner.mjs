/* The KvK planner page: where your save scores in KvK prep or Strongest Governor, what that
   spending leaves you with for good, what holds you back, your priorities for heroes, masters and
   pets, and your pets' refinement. kvk-planner/index.html binds to it with x-data="kvkPlanner" on
   <main>. Points are the Town Centre's (js/town-centre-engine.mjs); the rest is js/kvk-plan.mjs.
   Every fact lives in the shared save: tiers in preferences.kvk, refinement in pets.refine,
   Taming Marks as inventory balances. */
import { Alpine, words } from '../alpine.mjs';
import K from '../kvk-plan.mjs';
import Town from '../town-centre-engine.mjs';
import rules from '../event-rules.mjs';

const EN = {
  'event.prep': 'KvK prep', 'event.sg': 'Strongest Governor', opens: 'day 1 on {date}', today: 'on now',
  total: 'points from your save', dayLabel: 'Day {n}', none: 'Nothing in your save scores in this event yet.',
  editCounts: 'Change the counts on the Town Centre', items: 'Each item', missing: 'Missing from your save ({n})',
  'col.item': 'Item', 'col.day': 'Day', 'col.points': 'Points', 'col.route': 'Spent on', 'col.keep': 'What stays',
  'route.troops': 'Training troops', 'route.research': 'Research', 'route.buildings': 'Buildings', 'route.heroes': 'Hero stars and widgets', 'route.gear': 'Hero gear',
  'route.governor': 'Governor gear and charms', 'route.masters': 'Masters', 'route.pets': 'Pet refinement', 'route.general': 'General speedups', 'route.healing': 'Healing', 'route.other': 'Other',
  'gain.troops': '{n} T{tier} troops', 'gain.building': '{name} {from} → {to}', 'gain.stars': '{name} {from} → {to}', 'gain.widget': '{name} widget {from} → {to}',
  'gain.gear': '{n} enhancement steps', 'gain.governor': '+{n}% {troop} {stats}', 'gain.class': '{name}: {class}', 'gain.study': '{name} Special Research {from} → {to}',
  'gain.skills': '{name}: {n} skill levels', 'gain.rolls': '{n} rolls of {mark}', 'keep.research': 'levels on the Research plan', 'keep.general': 'levels of whatever you speed up',
  'keep.healing': 'nothing new', 'keep.other': '—',
  'Stat.attack': 'Attack', 'Stat.lethality': 'Lethality', 'Stat.defense': 'Defence', 'Stat.health': 'Health', 'stat.attack': 'attack', 'stat.defence': 'defence', 'stat.defense': 'defence', 'stat.lethality': 'lethality', 'stat.health': 'health',
  'troop.inf': 'infantry', 'troop.cav': 'cavalry', 'troop.arc': 'archers', 'Troop.inf': 'Infantry', 'Troop.cav': 'Cavalry', 'Troop.arc': 'Archers',
  'hold.advance': 'Advance {name} for {points} points {days}.',
  'hold.marks': 'Refine with {list} for {points} points {days}.', 'hold.marksWhy': 'Only kept refines score.',
  'hold.refine': 'Copy the refinement of {pets} from the Refine screen.',
  'hold.troop': '{Troop} lead your priority, but your {strongest} are {ratio}× stronger.',
  'hold.refineTroop': '{Troop} lead your priority but have the least refinement: {value}% against {mostValue}% on {most}.',
  'hold.over': '{name} ({tierName}, {rank}) is ahead of {lead} (Lead, {leadRank}).',
  'hold.none': 'Nothing to fix yet. Record more of your account to fill this list.',
  'link.pets': 'Pets', 'link.refine': 'Record it', 'link.sim': 'Open the simulator',
  'ov.title': 'Bonus Overview', 'ov.gain': '×{n}',
  'group.heroes': 'Heroes', 'group.masters': 'Masters', 'group.pets': 'Pets', 'group.empty': 'None recorded yet.',
  'tier.1': 'Lead', 'tier.2': 'Keep up', 'tier.3': 'Spare', 'tier.0': 'Skip', tierFor: '{name} priority',
  'next.stars': '{n} shards to the next star step', 'next.starsHave': '{n} shards for the next star step, {own} held', 'next.top': 'maxed',
  'next.class': '{n} emblems for the class at {level}', 'next.classHave': '{n} emblems for the class at {level}, {own} held',
  'next.advance': 'Advance at {level}: {points} points', 'next.waiting': 'Advance now: {points} points', own: 'own shards only',
  'level.pet': 'level {n}', 'level.master': 'affinity {n}', unread: '?',
  'refine.lethality': 'Lethality', 'refine.health': 'Health', 'refine.pet': '{name}, level {level}', 'refine.closed': 'Refinement opens at level 10.', 'refine.top': 'up to {band}, {cap}%',
  'band.common': 'Common', 'band.uncommon': 'Uncommon', 'band.rare': 'Rare', 'band.epic': 'Epic', 'band.mythic': 'Mythic', 'band.legendary': 'Legendary',
  'refine.total': 'All pets', 'refine.slot': '{name} {troop} {stat} (%)', 'refine.none': 'Tame a pet on the Pets page to record its refinement.',
  'marks.points': '{points} points {days}', 'marks.unknown': 'Enter how many you hold.',
  'mark.advanced-taming-mark': 'Advanced Taming Marks', 'mark.common-taming-mark': 'Common Taming Marks',
  onDay: 'on day {n}', onDays: 'on days {n}', speedup: '{kind} speedups', saved: 'Saved', saveFailed: 'Could not save', and: ' and '
};
const TIER_NAMES = [1, 2, 3, 0];
const STATS = ['attack', 'lethality', 'defense', 'health'];
const store = () => Alpine.store('ledger').store;
// The last view worked out, by what it was worked out from: getters are read many times a render.
let cached = { key: null, value: null };

Alpine.data('kvkPlanner', () => ({
  ...words,
  event: 'prep', profile: null, seal: null,
  say(key, values) { return this.t('kvkp.' + key, EN[key], values); },
  get ready() { return Alpine.store('ledger').ready; },
  get writable() { return Boolean(store()); },
  pressed(event) { return String(this.event === event); },
  when(event) {
    const now = Date.now(), at = rules.opens(event, 1, now), last = rules.days(event).length, start = rules.opens(event, last, now) - (last - 1) * rules.DAY_MS;
    if (start <= now && now < start + last * rules.DAY_MS && start < at) return this.say('today');
    return this.say('opens', { date: this.date(new Date(at)) });
  },
  get weights() { const snapshot = Alpine.store('ledger').snapshot; return snapshot ? K.weights(snapshot, this.profile).id : 'bear'; },
  get view() {
    const snapshot = Alpine.store('ledger').snapshot;
    const key = [Alpine.store('ledger').v, Alpine.store('i18n').v, this.event, this.profile].join('|');
    if (cached.key !== key) cached = { key, value: snapshot ? this.work(snapshot) : this.empty() };
    return cached.value;
  },
  empty() { return { total: '—', days: [], lines: [], missing: [], missingTitle: '', routes: [], holds: [], overview: null, statNames: [], groups: [], refine: { pets: [], totals: [], marks: [], read: 0 }, none: this.say('none') }; },
  work(snapshot) {
    const best = Town.forLedger(store() || globalThis.PlayerLedger.current()).best(this.event), event = this.event;
    const top = Math.max(1, ...best.days.map(d => d.total));
    const holds = K.bottlenecks(snapshot, event, { profile: this.profile });
    const missing = best.unknown.map(id => this.missingName(id)).filter((name, at, list) => list.indexOf(name) === at);
    return {
      total: this.fmt(best.total), partial: !best.complete,
      none: best.lines.length ? '' : this.say('none'),
      days: best.days.map(d => ({ day: d.day, label: this.say('dayLabel', { n: this.fmt(d.day) }), total: this.fmt(d.total), style: '--share: ' + (d.total / top).toFixed(3) })),
      lines: best.lines.map((line, at) => ({ key: at, name: this.item(line), day: this.fmt(line.day), points: this.fmt(line.points) })),
      missing, missingTitle: this.say('missing', { n: this.fmt(missing.length) }),
      routes: K.keep(snapshot, best, event).map((route, at, list) => ({ id: route.id, name: this.say('route.' + route.id), points: this.fmt(route.points), days: this.days(route.days), keep: this.keepText(route), style: '--share: ' + (route.points / list[0].points).toFixed(3) })),
      // The trailing stats are drawn in the Bonus Overview grid, so the list leaves them out.
      holds: holds.filter(hold => hold.kind !== 'pair').map((hold, at) => Object.assign({ key: hold.kind + at, kind: hold.kind }, this.holdText(hold))),
      overview: this.overviewView(snapshot, holds.filter(hold => hold.kind === 'pair')),
      statNames: STATS.map(id => ({ id, name: this.say('Stat.' + id) })),
      groups: this.groups(K.priorities(snapshot, event)),
      refine: this.refineView(K.refinement(snapshot, event))
    };
  },

  // ── Names ─────────────────────────────────────────────────────────────
  item(line) {
    if (line.kind === 'troops') return this.t('town.troopLine.' + line.training, { batch: 'T{tier} troops, pre-trained', training: 'T{tier} troops, training speedups', general: 'T{tier} troops, general speedups' }[line.training], { tier: line.tier });
    if (line.kind === 'governor') return line.id === 'governor-gear' ? this.t('town.govGear', 'Governor gear score') : this.t('town.govCharms', 'Governor charm score');
    if (/^speedup-/.test(line.id)) return this.speedup(line.id);
    return this.itemName(line.id);
  },
  speedup(id) { const kind = id.slice(8); return this.say('speedup', { kind: this.t('town.speedup.' + kind, kind.charAt(0).toUpperCase() + kind.slice(1)) }); },
  itemName(id) {
    const item = (globalThis.EventRuleData && globalThis.EventRuleData.items || []).find(entry => entry.id === id);
    if (item) return this.t(item.key, item.label);
    if (Object.hasOwn(EN, 'mark.' + id)) return this.say('mark.' + id);
    return id;
  },
  missingName(id) {
    if (/^speedup-/.test(id)) return this.speedup(id);
    if (id === 'governor-gear') return this.t('town.missingGovGear', 'Governor gear levels and materials');
    if (id === 'governor-charms') return this.t('town.missingGovCharms', 'Governor charm levels and materials');
    const building = globalThis.BuildingSpend && globalThis.BuildingSpend.missing(id);
    if (building && building.kind === 'building') return this.t('town.buildingNamed', '{building} level', { building: this.t('town.building.' + building.building.id, building.building.name) });
    const troop = globalThis.TroopSpend && globalThis.TroopSpend.missing(id);
    if (troop) return troop.tier === null ? this.t('town.' + troop.kind, troop.kind) : this.t(troop.kind === 'rate' ? 'town.troopRate' : 'town.troopCost', troop.kind === 'rate' ? 'T{tier} troop points for this event' : 'T{tier} training costs (not verified yet)', { tier: troop.tier });
    const hero = globalThis.HeroSpend && globalThis.HeroSpend.missing(id);
    if (hero && globalThis.HeroPoints) return globalThis.HeroPoints.missing(globalThis.BH, hero);
    const master = globalThis.MasterSpend && globalThis.MasterSpend.missing(id);
    if (master && globalThis.MasterPoints) return globalThis.MasterPoints.missing(globalThis.BH, master);
    if (id === 'hero-gear-xp') return this.t('gear.xpTotal', 'XP total');
    if (id === 'spare-mythic-gear') return this.t('gear.mythic', 'Spare mythic gear');
    if (id === 'hero-gear-pieces') return this.t('town.heroGearPieces', 'your hero gear');
    return this.itemName(id);
  },
  stars(index) { const s = Math.floor(index / 6), tier = index % 6; return this.fmt(s) + '★' + (tier ? ' ' + this.fmt(tier) + '/6' : ''); },
  // A figure with up to two decimals, in the reader's locale (fmt rounds to whole numbers).
  num(n) { this.fmt(0); try { return new Intl.NumberFormat((globalThis.I18N && I18N.locale) || undefined, { maximumFractionDigits: 2 }).format(n); } catch (e) { return String(n); } },
  troop(t, capital) { return this.say((capital ? 'Troop.' : 'troop.') + t); },
  days(list) { return this.say(list.length > 1 ? 'onDays' : 'onDay', { n: list.map(n => this.fmt(n)).join(this.say('and')) }); },

  // ── What you keep ─────────────────────────────────────────────────────
  keepText(route) {
    if (route.id === 'research') return this.say('keep.research');
    if (route.id === 'general' || route.id === 'healing' || route.id === 'other') return this.say('keep.' + route.id);
    const out = route.gains.map(g => {
      if (g.kind === 'troops') return this.say('gain.troops', { n: this.fmt(g.n), tier: g.tier });
      if (g.kind === 'building') return this.say('gain.building', { name: this.t('town.building.' + g.id, g.name), from: g.from, to: g.to });
      if (g.kind === 'stars') return this.say('gain.stars', { name: g.name, from: this.stars(g.from), to: this.stars(g.to) });
      if (g.kind === 'widget') return this.say('gain.widget', { name: g.name, from: this.fmt(g.from), to: this.fmt(g.to) });
      if (g.kind === 'gear') return this.say('gain.gear', { n: this.fmt(g.steps) });
      if (g.kind === 'governor') return this.say('gain.governor', { n: this.num(g.percent), troop: this.troop(g.troop), stats: g.stats.map(s => this.say('stat.' + s)).join(this.say('and')) });
      if (g.kind === 'class') return this.say('gain.class', { name: g.name, class: g.className });
      if (g.kind === 'study') return this.say('gain.study', { name: g.name, from: this.fmt(g.from), to: this.fmt(g.to) });
      if (g.kind === 'skills') return this.say('gain.skills', { name: g.name, n: this.fmt(g.levels) });
      if (g.kind === 'rolls') return this.say('gain.rolls', { n: this.fmt(g.n), mark: this.say('mark.' + g.id) });
      return '';
    }).filter(Boolean);
    return out.length ? out.join(' · ') : this.say('keep.other');
  },

  // ── What holds you back ──────────────────────────────────────────────
  holdText(h) {
    const days = h.days ? this.days(h.days) : '';
    if (h.kind === 'advance') return { title: this.say('hold.advance', { name: h.name, points: this.fmt(h.points), days }), why: '', href: '../pets/#pet-' + h.id, link: this.say('link.pets') };
    if (h.kind === 'marks') return { title: this.say('hold.marks', { list: h.marks.map(m => this.fmt(m.have) + ' ' + this.say('mark.' + m.id)).join(this.say('and')), points: this.fmt(h.points), days }), why: this.say('hold.marksWhy'), href: '#refinement', link: this.say('link.refine') };
    if (h.kind === 'refine') return { title: this.say('hold.refine', { pets: h.pets.join(this.say('and')) }), why: '', href: '#refinement', link: this.say('link.refine') };
    if (h.kind === 'troop') return { title: this.say('hold.troop', { Troop: this.troop(h.troop, true), strongest: this.troop(h.strongest), ratio: this.num(h.ratio) }), why: '' };
    if (h.kind === 'refineTroop') return { title: this.say('hold.refineTroop', { Troop: this.troop(h.troop, true), value: this.num(h.value), mostValue: this.num(h.mostValue), most: this.troop(h.most) }), why: '', href: '#refinement', link: this.say('link.refine') };
    if (h.kind === 'over') {
      const rank = n => h.group === 'heroes' ? this.stars(n) : this.say(h.group === 'pets' ? 'level.pet' : 'level.master', { n: this.fmt(n) });
      return { title: this.say('hold.over', { name: h.name, lead: h.lead, tierName: this.say('tier.' + h.tier), rank: rank(h.rank), leadRank: rank(h.leadRank) }), why: '' };
    }
    return { title: '', why: '' };
  },

  // ── Bonus Overview ────────────────────────────────────────────────────
  // Each troop's four stats as bars. The trailing stats that the engine ranks highest (its pair
  // findings, at most two) carry what +1% on them is worth against +1% on their partner.
  overviewView(snapshot, pairs) {
    const totals = K.overview(snapshot);
    if (!totals) return null;
    const w = K.weights(snapshot, this.profile).weights, weight = t => w[t] ? w[t][0] + w[t][1] : 0;
    const known = K.TYPES.filter(t => totals[t]);
    const first = known.slice().sort((x, y) => weight(y) - weight(x))[0];
    const top = Math.max(1, ...known.flatMap(t => STATS.map(k => totals[t][k])));
    return known.map(t => {
      const v = totals[t], gain = {};
      pairs.filter(p => p.troop === t).forEach(p => { gain[p.low] = this.say('ov.gain', { n: this.num(p.ratio) }); });
      return { troop: t, name: this.troop(t, true), first: t === first, cells: STATS.map(k => ({ stat: k, value: this.num(Math.round(v[k] * 10) / 10) + '%', gain: gain[k] || '', style: '--share: ' + Math.sqrt(Math.max(0, v[k]) / top).toFixed(3) })) };
    });
  },

  // ── Priorities ────────────────────────────────────────────────────────
  get tiers() { return TIER_NAMES.map(id => ({ id: String(id), name: this.say('tier.' + id) })); },
  groups(rows) {
    return ['heroes', 'masters', 'pets'].map(group => ({
      id: group, name: this.say('group.' + group), empty: rows[group].length ? '' : this.say('group.empty'),
      rows: rows[group].map(row => ({ key: row.kind + ':' + row.id, kind: row.kind, id: row.id, name: row.name, tier: String(row.tier), lead: row.tier === 1, dim: row.tier === 0,
        label: this.say('tierFor', { name: row.name }), standing: this.standing(row), next: [this.nextText(row), row.exclusive ? this.say('own') : ''].filter(Boolean).join(' · '), art: this.art(row) }))
    }));
  },
  art(row) { return row.kind === 'hero' ? '../img/heroes/' + row.id + '.webp' : row.kind === 'master' ? '../img/masters/' + row.id + '.webp' : '../img/pets/' + row.id + '.webp'; },
  standing(row) {
    if (row.rank === null) return this.say('unread');
    return row.kind === 'hero' ? this.stars(row.stars) : row.kind === 'master' ? this.say('level.master', { n: this.fmt(row.affinity) }) : this.say('level.pet', { n: this.fmt(row.level) });
  },
  nextText(row) {
    if (row.rank === null) return '';
    if (!row.next) return this.say('next.top');
    if (row.kind === 'hero') return row.next.own === null ? this.say('next.stars', { n: this.fmt(row.next.shards) }) : this.say('next.starsHave', { n: this.fmt(row.next.shards), own: this.fmt(row.next.own) });
    if (row.kind === 'master') return row.next.own === null ? this.say('next.class', { level: this.fmt(row.next.level), n: this.fmt(row.next.emblems) }) : this.say('next.classHave', { level: this.fmt(row.next.level), n: this.fmt(row.next.emblems), own: this.fmt(row.next.own) });
    return this.say(row.next.waiting ? 'next.waiting' : 'next.advance', { level: this.fmt(row.next.level), points: this.fmt(row.next.points) });
  },
  setTier(kind, id, value) { this.write(() => store().setKvkTier(kind, id, Number(value))); },

  // ── Refinement ────────────────────────────────────────────────────────
  refineView(r) {
    return {
      none: r.pets.length ? '' : this.say('refine.none'),
      pets: r.pets.map(pet => ({ id: pet.id, title: this.say('refine.pet', { name: pet.name, level: pet.level === null ? '?' : this.fmt(pet.level) }), open: pet.open, art: '../img/pets/' + pet.id + '.webp',
        top: pet.open && pet.top !== null && pet.topCap !== null ? this.say('refine.top', { band: this.say('band.' + K.BANDS[pet.top]), cap: this.num(pet.topCap) }) : '',
        cells: K.SLOTS.map(slot => {
          const [t, stat] = slot.split('-'), value = pet.slots[slot], cap = pet.caps[slot], band = pet.bands[slot];
          return { slot, value: value === null ? '' : String(value), cap, band: band === null ? null : String(band),
            capText: cap === null ? '' : '/' + this.num(cap), note: cap === null ? '' : band === null ? '?' : this.say('band.' + K.BANDS[band]), style: cap ? '--share: ' + (value / cap).toFixed(3) : '',
            label: this.say('refine.slot', { name: pet.name, troop: this.troop(t), stat: this.say('stat.' + stat) }) };
        }) })),
      read: r.read,
      totals: K.TYPES.map(t => ({ troop: t, name: this.troop(t, true), lethality: this.num(r.totals[t].lethality) + '%', health: this.num(r.totals[t].health) + '%' })),
      marks: r.marks.map(m => ({ id: m.id, name: this.say('mark.' + m.id), have: m.have === null ? '' : m.have, points: m.points === null ? this.say('marks.unknown') : this.say('marks.points', { points: this.fmt(m.points), days: this.days(m.days) }), unknown: m.have === null }))
    };
  },
  // A slot as the Refine screen shows it: "4.71/6.03", or "4.71" alone. The field shows the
  // value and the cap sits under it with its band. A value above its cap,
  // or anything that is not a percentage, is refused and the field goes back to what is saved.
  setSlot(pet, cell, input) {
    const slot = cell.slot;
    const parse = text => { const n = Number(text.trim().replace(',', '.').replace(/%$/, '')); return text.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : NaN; };
    const raw = String(input.value).trim(), parts = raw.split('/');
    let entry = null;
    if (raw !== '') {
      const value = parse(parts[0]), cap = parts.length === 2 ? parse(parts[1]) : null;
      if (Number.isNaN(value) || parts.length > 2 || Number.isNaN(cap) || cap === 0 || (cap !== null && value > cap)) { this.seal = 'failed'; input.value = cell.value; return; }
      // A value typed alone keeps the cap already read, while it still fits under it.
      const kept = cap === null && cell.cap !== null && value <= cell.cap ? cell.cap : cap;
      entry = kept === null ? value : [value, kept];
    }
    this.write(() => store().setPetRefine(pet, { [slot]: entry }));
  },
  setMarks(id, input) {
    const raw = String(input.value).trim(), n = raw === '' ? null : Number(raw);
    if (n !== null && !(Number.isSafeInteger(n) && n >= 0)) return;
    this.write(() => store().setBalance(id, n));
  },
  write(fn) {
    if (!store()) return;
    try { fn(); this.seal = 'saved'; } catch (error) { this.seal = 'failed'; }
  },
  get sealState() { return this.seal || 'unsaved'; },
  get sealText() { return this.seal === 'failed' ? this.say('saveFailed') : this.seal === 'saved' ? this.say('saved') : ''; }
}));
