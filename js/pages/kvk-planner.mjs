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
editCounts: 'Change the counts on the Town Centre',
  'col.item': 'Item', 'col.day': 'Day', 'col.points': 'Points', 'col.route': 'Spent on', 'col.keep': 'What stays',
  'route.troops': 'Training troops', 'route.research': 'Research', 'route.buildings': 'Buildings', 'route.heroes': 'Hero stars and widgets', 'route.gear': 'Hero gear',
  'route.governor': 'Governor gear and charms', 'route.masters': 'Masters', 'route.pets': 'Pet refinement', 'route.general': 'Any timer', 'route.healing': 'Healing', 'route.other': 'Other',
  'gain.troops': '{n} T{tier} troops', 'gain.building': '{name} {from} → {to}', 'gain.stars': '{name} {from} → {to}', 'gain.widget': '{name} widget {from} → {to}',
  'gain.gear': '{n} enhancement steps', 'gain.governor': '+{n}% {troop} {stats}', 'gain.class': '{name}: {class}', 'gain.study': '{name} Special Research {from} → {to}',
  'gain.skills': '{name}: {n} skill levels', 'gain.rolls': '{n} rolls of {mark}', 'keep.research': 'research levels, ranked on the Research plan', 'keep.general': 'whatever timer you spend them on',
  'keep.healing': 'nothing: healed troops were yours already', 'keep.other': '—',
  'Stat.lethality': 'Lethality', 'Stat.health': 'Health', 'stat.attack': 'attack', 'stat.defence': 'defence', 'stat.defense': 'defence', 'stat.lethality': 'lethality', 'stat.health': 'health',
  'troop.inf': 'infantry', 'troop.cav': 'cavalry', 'troop.arc': 'archers', 'Troop.inf': 'Infantry', 'Troop.cav': 'Cavalry', 'Troop.arc': 'Archers',
  'hold.advance': 'Advance {name} at level {level}', 'hold.advanceWhy': 'It waits at its level cap. The Advance adds {score} Pet Advancement score, {points} points {days}.',
  'hold.marks': 'Use your Taming Marks {days}', 'hold.marksWhy': '{list}: {points} points, counted only for the refines you keep.',
  'hold.refine': 'Record the refinement of {pets}', 'hold.refineWhy': 'Refinement opens at pet level 10, and these pets are past it.',
  'hold.pair': '{Low} trails {high} on your {troop}', 'hold.pairWhy': '{Low} {lowValue}% against {high} {highValue}%. The two multiply, so +1% {low} is worth {ratio}× +1% {high}.',
  'hold.troop': '{Troop} come first in your priority but are not your strongest troop', 'hold.troopWhy': 'Your {strongest} hit and hold {ratio}× as hard on your Bonus Overview.',
  'hold.refineTroop': '{Troop} have the least refinement', 'hold.refineTroopWhy': '{value}% across their four slots, against {mostValue}% for {most}, though your priority puts them first.',
  'hold.over': '{name} is ahead of {lead}', 'hold.overWhy': '{name} is {tierName} at {rank}; {lead} is Lead at {leadRank}.',
  'hold.none': 'Nothing stands out. Record more of your account and this list fills in.',
  'link.pets': 'Open on Pets', 'link.refine': 'Record it below', 'link.sim': 'Read your Bonus Overview',
  'group.heroes': 'Heroes', 'group.masters': 'Masters', 'group.pets': 'Pets', 'group.empty': 'None recorded yet.',
  'tier.1': 'Lead', 'tier.2': 'Keep up', 'tier.3': 'Spare', 'tier.0': 'Skip', tierFor: '{name} priority',
  'next.stars': 'next star step: {n} shards', 'next.starsHave': 'next star step: {n} shards, {own} held', 'next.top': 'at the top',
  'next.class': 'next class at {level}: {n} emblems', 'next.classHave': 'next class at {level}: {n} emblems, {own} held',
  'next.advance': 'Advance at {level}: {points} points', 'next.waiting': 'Advance waiting: {points} points',
  'level.pet': 'level {n}', 'level.master': 'affinity {n}', unread: '?',
  'refine.lethality': 'Lethality', 'refine.health': 'Health', 'refine.pet': '{name}, level {level}', 'refine.closed': 'Refinement opens at level 10.',
  'refine.total': 'Across your pets', 'refine.slot': '{name} {troop} {stat} (%)', 'refine.none': 'Tame a pet on the Pets page to record its refinement.',
  'marks.points': '{points} points {days}', 'marks.unknown': 'Enter how many you hold.',
  'mark.advanced-taming-mark': 'Advanced Taming Marks', 'mark.common-taming-mark': 'Common Taming Marks',
  onDay: 'on day {n}', onDays: 'on days {n}', speedup: '{kind} speedups', saved: 'Saved', saveFailed: 'Could not save', and: ' and '
};
const TIER_NAMES = [1, 2, 3, 0];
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
  empty() { return { total: '—', days: [], lines: [], missing: [], routes: [], holds: [], groups: [], refine: { pets: [], totals: [], marks: [] }, none: this.say('none') }; },
  work(snapshot) {
    const best = Town.forLedger(store() || globalThis.PlayerLedger.current()).best(this.event), event = this.event;
    const top = Math.max(1, ...best.days.map(d => d.total));
    return {
      total: this.fmt(best.total), partial: !best.complete,
      none: best.lines.length ? '' : this.say('none'),
      days: best.days.map(d => ({ day: d.day, label: this.say('dayLabel', { n: this.fmt(d.day) }), total: this.fmt(d.total), style: '--share: ' + (d.total / top).toFixed(3) })),
      lines: best.lines.map((line, at) => ({ key: at, name: this.item(line), day: this.fmt(line.day), points: this.fmt(line.points) })),
      missing: best.unknown.map(id => this.missingName(id)).filter((name, at, list) => list.indexOf(name) === at),
      routes: K.keep(snapshot, best, event).map(route => ({ id: route.id, name: this.say('route.' + route.id), points: this.fmt(route.points), days: this.days(route.days), keep: this.keepText(route) })),
      holds: K.bottlenecks(snapshot, event, { profile: this.profile }).map((hold, at) => Object.assign({ key: hold.kind + at, n: this.fmt(at + 1), kind: hold.kind }, this.holdText(hold))),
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
    if (h.kind === 'advance') return { title: this.say('hold.advance', { name: h.name, level: this.fmt(h.level) }), why: this.say('hold.advanceWhy', { score: this.fmt(h.score), points: this.fmt(h.points), days }), href: '../pets/#pet-' + h.id, link: this.say('link.pets') };
    if (h.kind === 'marks') return { title: this.say('hold.marks', { days }), why: this.say('hold.marksWhy', { list: h.marks.map(m => this.fmt(m.have) + ' ' + this.say('mark.' + m.id)).join(this.say('and')), points: this.fmt(h.points) }), href: '#refinement', link: this.say('link.refine') };
    if (h.kind === 'refine') return { title: this.say('hold.refine', { pets: h.pets.join(this.say('and')) }), why: this.say('hold.refineWhy'), href: '#refinement', link: this.say('link.refine') };
    if (h.kind === 'pair') {
      const v = { troop: this.troop(h.troop), low: this.say('stat.' + h.low), Low: this.say('Stat.' + h.low), high: this.say('stat.' + h.high), lowValue: this.num(h.lowValue), highValue: this.num(h.highValue), ratio: this.num(h.ratio) };
      return { title: this.say('hold.pair', v), why: this.say('hold.pairWhy', v), href: '../battle-simulator/', link: this.say('link.sim') };
    }
    if (h.kind === 'troop') return { title: this.say('hold.troop', { Troop: this.troop(h.troop, true) }), why: this.say('hold.troopWhy', { strongest: this.troop(h.strongest), ratio: this.num(h.ratio) }) };
    if (h.kind === 'refineTroop') return { title: this.say('hold.refineTroop', { Troop: this.troop(h.troop, true) }), why: this.say('hold.refineTroopWhy', { value: this.num(h.value), mostValue: this.num(h.mostValue), most: this.troop(h.most) }), href: '#refinement', link: this.say('link.refine') };
    if (h.kind === 'over') {
      const rank = n => h.group === 'heroes' ? this.stars(n) : this.say(h.group === 'pets' ? 'level.pet' : 'level.master', { n: this.fmt(n) });
      const v = { name: h.name, lead: h.lead, tierName: this.say('tier.' + h.tier), rank: rank(h.rank), leadRank: rank(h.leadRank) };
      return { title: this.say('hold.over', v), why: this.say('hold.overWhy', v), href: '#priorities', link: '' };
    }
    return { title: '', why: '' };
  },

  // ── Priorities ────────────────────────────────────────────────────────
  get tiers() { return TIER_NAMES.map(id => ({ id: String(id), name: this.say('tier.' + id) })); },
  groups(rows) {
    return ['heroes', 'masters', 'pets'].map(group => ({
      id: group, name: this.say('group.' + group), empty: rows[group].length ? '' : this.say('group.empty'),
      rows: rows[group].map(row => ({ key: row.kind + ':' + row.id, kind: row.kind, id: row.id, name: row.name, tier: String(row.tier), lead: row.tier === 1, dim: row.tier === 0,
        label: this.say('tierFor', { name: row.name }), standing: this.standing(row), next: this.nextText(row), art: this.art(row) }))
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
        cells: K.SLOTS.map(slot => { const [t, stat] = slot.split('-'); return { slot, value: pet.slots[slot] === null ? '' : pet.slots[slot], label: this.say('refine.slot', { name: pet.name, troop: this.troop(t), stat: this.say('stat.' + stat) }) }; }) })),
      totals: K.TYPES.map(t => ({ troop: t, name: this.troop(t, true), lethality: this.num(r.totals[t].lethality) + '%', health: this.num(r.totals[t].health) + '%' })),
      marks: r.marks.map(m => ({ id: m.id, name: this.say('mark.' + m.id), have: m.have === null ? '' : m.have, points: m.points === null ? this.say('marks.unknown') : this.say('marks.points', { points: this.fmt(m.points), days: this.days(m.days) }), unknown: m.have === null }))
    };
  },
  setSlot(pet, slot, input) {
    const raw = String(input.value).trim().replace(',', '.'), n = raw === '' ? null : Math.round(Number(raw) * 100) / 100;
    if (n !== null && (!Number.isFinite(n) || n < 0 || n > 100)) { input.value = ''; return; }
    this.write(() => store().setPetRefine(pet, { [slot]: n }));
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
