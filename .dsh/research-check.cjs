// Research: the game tables, the sums, the save's research section and the page's wiring.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const data = require('../_data/research.json'), R = require('../js/research-plan.mjs'), Ledger = require('../js/player-ledger.mjs');
const pages = require('../_data/pages.json');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
function storage(seed = {}) { const values = new Map(Object.entries(seed)); return { getItem: key => values.has(key) ? values.get(key) : null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }; }

// Data: seven trees, every research complete, every reference resolvable.
assert.deepEqual(data.resources, ['bread', 'wood', 'stone', 'iron', 'gold', 'truegold-dust', 'tempered-truegold']);
assert.deepEqual(data.trees.map(t => t.id), ['growth', 'economy', 'battle', 'infantry', 'cavalry', 'archer', 'advanced']);
const count = id => data.techs.filter(t => t.tree === id).length;
assert.deepEqual(data.trees.map(t => count(t.id)), [45, 44, 102, 10, 10, 10, 92]);
assert.equal(data.techs.reduce((n, t) => n + t.levels.length, 0), 1994);
const keys = new Set(data.techs.map(t => t.key));
assert.equal(keys.size, data.techs.length);
for (const t of data.techs) {
  assert.match(t.key, /^[aw][0-9]{4,6}$/, t.key);
  assert.equal(t.levels.length, t.max, t.key);
  assert(t.name && t.stat, t.key);
  assert(Number.isInteger(t.row) && t.row >= 1, t.key);
  t.levels.forEach((l, at) => {
    assert.equal(l.cost.length, data.resources.length, t.key);
    assert(l.seconds > 0 && R.rank(l.building) !== null, t.key + ' ' + (at + 1));
    l.after.forEach(([key, level]) => { assert(keys.has(key), t.key + ' needs ' + key); assert(level >= 1 && level <= R.find(key).max); });
    // Values and power are running totals: they never fall from one level to the next.
    if (at) { assert(l.value >= t.levels[at - 1].value, t.key); assert(l.power >= t.levels[at - 1].power, t.key); }
  });
}
// Academy research waits on the Academy (1–30), War Academy research on the War Academy (TG 1 up).
for (const t of data.techs) for (const l of t.levels) assert(t.key[0] === 'a' ? R.rank(l.building) <= 30 : R.rank(l.building) >= 35, t.key);

// Checked against the game's research screens (29 November 2026).
const pt = R.find('a3092'), rt = R.find('a3091'), df = R.find('a3094');
assert.equal(pt.name, 'Precision Targeting V'); assert.equal(pt.stat, 'Archer Attack'); assert.equal(pt.percent, true);
assert.deepEqual(pt.levels[5], { value: 3175, power: 111125, seconds: 1500000, cost: [3600000, 3600000, 730000, 180000, 100000, 0, 0], building: '29', after: [] });
assert.equal(pt.levels[4].value, 2375); assert.equal(pt.levels[4].power, 83125);
assert.equal(rt.name, 'Reprisal Tactics V'); assert.equal(rt.levels[5].value, 3175); assert.equal(rt.levels[5].power, 44450);
assert.equal(df.name, 'Defensive Formations V'); assert.equal(df.levels[3].value, 1900); assert.equal(df.levels[4].value - df.levels[3].value, 475);
assert.equal(df.levels[3].power, 85500); assert.equal(df.levels[4].power - df.levels[3].power, 21375);
// The game's timer: 17d 08:40 at 65.3% research speed reads 10d 12:04:01.
assert.equal(R.seconds(1500000, 65.3), 10 * 86400 + 12 * 3600 + 4 * 60 + 1);
assert.equal(R.seconds(1500000, null), 1500000);

// Sums.
assert.deepEqual([R.rank('24'), R.rank('30-3'), R.rank('TG 5'), R.rank('TG6-2'), R.rank('?')], [24, 33, 55, 62, null]);
assert.deepEqual(R.climb(pt, 5, 6).cost, pt.levels[5].cost);
assert.equal(R.climb(pt, 0).levels, 6);
assert.equal(R.climb(pt, 0).seconds, pt.levels.reduce((n, l) => n + l.seconds, 0));
assert.deepEqual(R.blocker(pt, 5, { academy: '28' }, {}), { kind: 'building', building: 'academy', level: '29' });
assert.equal(R.blocker(pt, 5, { academy: '29' }, {}), null);
assert.equal(R.blocker(pt, 5, {}, {}), null, 'an unread Academy level does not block');
const needy = data.techs.find(t => t.levels[0].after.length);
const [need, needLevel] = needy.levels[0].after[0];
assert.deepEqual(R.blocker(needy, 0, {}, { [need]: needLevel - 1 }), { kind: 'tech', key: need, level: needLevel });
assert.equal(R.blocker(needy, 0, {}, { [need]: needLevel }), null);
const battle = R.tree('battle', { a3092: 5 }, 65.3);
assert.equal(battle.done, 5); assert.equal(battle.unread.length, 101);
assert.equal(battle.remaining.levels, battle.levels - 5);
assert.equal(battle.remaining.time, R.seconds(battle.remaining.seconds, 65.3));
assert.equal(R.tree('battle', {}, null).remaining.seconds, R.inTree('battle').reduce((n, t) => n + R.climb(t, 0).seconds, 0));
const done = Object.fromEntries(R.inTree('growth').map(t => [t.key, t.max]));
assert.equal(R.tree('growth', done, null).remaining.levels, 0);
const archer = R.stats({ a3092: 6, a3091: 6 });
assert.equal(archer.find(s => s.stat === 'Archer Attack').value, 31.75);
assert.equal(archer.find(s => s.stat === 'Infantry Attack').value, 31.75);
assert(R.stats({}).every(s => s.value === 0 && s.top > 0));
assert.equal(R.rows('advanced').map(r => r.techs.length).reduce((a, b) => a + b, 0), 92);
// Families: every tier of one line together, 87 in all, each with the game's icon.
assert.equal(data.families.length, 87);
assert.deepEqual(data.families.flatMap(f => f.keys).sort(), [...keys].sort());
for (const f of data.families) { assert(fs.existsSync(path.join(__dirname, '../img/research', f.icon + '.webp')), f.icon); assert(f.keys.every(k => R.find(k).family === f.family && R.find(k).tree === f.tree)); }
assert.deepEqual(R.families('growth')[0].tiers.map(t => t.name), ['Tooling Up I', 'Tooling Up II', 'Tooling Up III', 'Tooling Up IV', 'Tooling Up V', 'Tooling Up VI', 'Tooling Up VII']);
// A level implies its prerequisites: what the game requires before it could start, raised over what is saved.
const implied = R.implied('a3092', 1, {});
assert(Object.keys(implied).length > 0);
for (const [key, lv] of pt.levels[0].after) assert(implied[key] >= lv, key);
assert.deepEqual(R.implied('a3092', 1, Object.fromEntries(Object.entries(implied).map(([k, v]) => [k, v + 0]))), {});
assert.deepEqual(R.implied('a1001', 1, {}), {}, 'the first research needs nothing');
// The grid: every line in a cell of three columns, as the game lays it out, no two in one cell.
const cell = name => { const f = data.families.find(x => x.family === name && x.tree === 'battle'); return [f.row, f.col]; };
assert.deepEqual([cell('Weapons Prep'), cell('Reprisal Tactics'), cell('Precision Targeting'), cell('Cavalry Charge'), cell('Special Defensive Training')], [[1, 2], [2, 1], [2, 2], [2, 3], [4, 2]]);
for (const f of data.families) assert(Number.isInteger(f.row) && f.row >= 1 && [1, 2, 3].includes(f.col), f.family);
const view = f => ['infantry', 'cavalry', 'archer'].includes(f.tree) ? 'branches' : f.tree;
assert.equal(new Set(data.families.map(f => view(f) + ':' + f.row + ':' + f.col)).size, data.families.length);
assert.deepEqual(['infantry', 'cavalry', 'archer'].map(tree => [...new Set(data.families.filter(f => f.tree === tree).map(f => f.col))]), [[1], [2], [3]]);
// A line as one position: tier and level, earlier tiers done, later ones untouched.
const line = R.familyOf('a3092');
assert.equal(line.family, 'Precision Targeting'); assert.equal(R.familyOf(line.tiers[0].key), line);
assert.deepEqual(R.position(line, {}), Object.assign(R.position(line, {}), { tier: 0, level: 0, known: false, done: 0, total: 27 }));
const placed = R.place(line, 4, 5);
assert.deepEqual(line.tiers.map(t => placed[t.key]), [3, 3, 4, 5, 5, 0]);
const at = R.position(line, placed);
assert.deepEqual([at.tier, at.level, at.known, at.done, at.complete], [4, 5, true, 20, false]);
// A tier at its top stands at the start of the next; the last tier at its top completes the line.
assert.deepEqual([R.position(line, R.place(line, 3, 5)).tier, R.position(line, R.place(line, 3, 5)).level], [4, 0]);
assert.equal(R.position(line, R.place(line, 5, 6)).complete, true);
// Placing a line places what it needed first, never lowering a line already further on.
const withNeeds = R.placeWith(line, 4, 5, {});
for (const t of line.tiers.slice(0, 5)) for (let l = 0; l < (t === line.tiers[4] ? 5 : t.max); l++) for (const [key, lv] of t.levels[l].after) {
  const owner = R.familyOf(key), pos = R.position(owner, withNeeds), i = owner.tiers.findIndex(x => x.key === key);
  if (owner !== line) assert(pos.tier > i || pos.tier === i && pos.level >= lv, key + ' placed for ' + t.name);
}
const ahead = Object.fromEntries(R.familyOf('a3001').tiers.map(t => [t.key, t.max]));
const kept = R.placeWith(line, 4, 5, ahead);
assert(R.familyOf('a3001').tiers.every(t => !(t.key in kept)), 'a line already done is left alone');

// The save: research levels by key and the research speed, both optional.
const store = Ledger.create(storage());
assert.deepEqual(store.research(), { levels: {}, provenance: {}, speed: null });
store.setResearch({ a3092: 5, w7001: 3 });
store.setResearchSpeed(65.3);
let mine = store.research();
assert.deepEqual(mine.levels, { a3092: 5, w7001: 3 }); assert.equal(mine.speed, 65.3); assert.equal(mine.provenance.a3092.source, 'manual');
store.setResearch({ a3092: null }); store.setResearchSpeed(null);
mine = store.research();
assert.deepEqual(mine.levels, { w7001: 3 }); assert.equal(mine.speed, null);
for (const bad of [{ x1: 1 }, { a3092: -1 }, { a3092: 101 }, { a3092: 1.5 }]) assert.throws(() => store.setResearch(bad), JSON.stringify(bad));
assert.throws(() => store.setResearchSpeed(-1));
const save = Object.assign(Ledger.empty(), { research: { levels: { a1001: 2 }, provenance: { a1001: { source: 'manual', at: new Date().toISOString() } }, speed: 12.5 } });
assert.deepEqual(Ledger.validate(save).research.levels, { a1001: 2 });
assert.throws(() => Ledger.validate(Object.assign(Ledger.empty(), { research: { levels: { a1001: 2 }, provenance: {} } })));
assert.throws(() => Ledger.validate(Object.assign(Ledger.empty(), { research: { levels: {}, provenance: {}, extra: 1 } })));

// Wiring: the page, its scripts, the ledger link and every key it names, in every dictionary.
const page = pages.research;
assert.equal(page.token, 'research'); assert.equal(page.canonicalPath, '/research/');
for (const need of ['research-plan.mjs', 'pages/research.mjs']) assert(page.scripts.includes('../js/' + need), need);
assert(page.css.includes('../css/research.css'));
Object.entries(pages).filter(([token]) => token !== 'research').forEach(([token, entry]) => (entry.scripts || []).forEach(src => assert(!/research/.test(src), token + ' loads ' + src)));
// The page ring: Research after Building requirements and before Home, with its cover scene and home card.
const nav = require('../_data/nav.json'), ring = nav.findIndex(n => n.self === 'research');
assert.equal(nav[ring - 1].self, 'buildings'); assert.equal(ring, nav.length - 1);
assert.equal(pages.research.swipePrev.page, 'buildings'); assert.equal(pages.research.swipeNext.page, 'home');
assert.equal(pages.buildings.swipeNext.page, 'research'); assert.equal(pages.home.swipePrev.page, 'research');
assert.match(read('_includes/ascii/deck-scene.html'), /when 'research' %}\s*<span class="ascii-mini ascii-mini--flask">/);
assert.match(read('research/index.html'), /ascii\/motif.html kind="flask"/);
assert.match(read('index.html'), /href="research\/" data-hover-page="research"/);
const html = read('research/index.html') + read('js/pages/research.mjs');
const used = new Set([...[...html.matchAll(/data-i18n(?:-html|-key)?="(research\.[\w.-]+)"/g)].map(m => m[1]), ...[...html.matchAll(/say\('([\w.-]+)'/g)].map(m => 'research.' + m[1])]);
data.trees.forEach(t => used.add('research.tree.' + t.id));
for (const file of fs.readdirSync(path.join(__dirname, '../i18n')).filter(f => f.endsWith('.js'))) {
  const text = read('i18n/' + file);
  for (const key of used) if (!key.endsWith('.')) assert(text.includes('"' + key + '"'), file + ' lacks ' + key);
}
for (const file of ['bread', 'wood', 'stone', 'iron', 'gold', 'truegold-dust', 'tempered-truegold']) assert(fs.existsSync(path.join(__dirname, '../img/items', file + '.webp')), file);

console.log('Research: 313 researches and 1,994 levels from the game tables, the screen-checked values and timer, sums, blockers, the save section and page wiring pass.');
