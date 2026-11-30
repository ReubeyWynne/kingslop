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
assert.deepEqual(['TG6', 'TG 6-2', 'TG6-5', '24-1', '', null, undefined].map(level => R.rank(level)), [60, 62, null, null, null, null, null]);
assert.deepEqual(R.climb(pt, 5, 6).cost, pt.levels[5].cost);
assert.equal(R.climb(pt, 0).levels, 6);
assert.equal(R.climb(pt, 0).seconds, pt.levels.reduce((n, l) => n + l.seconds, 0));
assert.deepEqual(R.blocker(pt, 5, { academy: '28' }, {}), { kind: 'building', building: 'academy', level: '29' });
assert.equal(R.blocker(pt, 5, { academy: '29' }, {}), null);
assert.equal(R.blocker(pt, 5, {}, {}), null, 'an unread Academy level does not block');
assert.equal(R.blocker(pt, 5, { academy: '28-1' }, {}), null, 'an invalid Academy level does not block');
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
// Every research has the game's icon.
for (const tech of R.TECHS) assert(fs.existsSync(path.join(__dirname, '../img/research', tech.icon + '.webp')), tech.icon);
// A level implies its prerequisites: what the game requires before it could start, raised over what is saved.
const implied = R.implied('a3092', 1, {});
assert(Object.keys(implied).length > 0);
for (const [key, lv] of pt.levels[0].after) assert(implied[key] >= lv, key);
assert.deepEqual(R.implied('a3092', 1, Object.fromEntries(Object.entries(implied).map(([k, v]) => [k, v + 0]))), {});
assert.deepEqual(R.implied('a1001', 1, {}), {}, 'the first research needs nothing');
// The tabs as the game draws the trees: every research one node, in one row and column, rows in the game's order.
assert.deepEqual(R.VIEWS.map(v => v.id + ':' + v.rows.length), ['growth:31', 'economy:25', 'battle:48', 'branches:10', 'advanced:42']);
const cells = R.VIEWS.flatMap(v => v.rows.flat());
assert.deepEqual(cells.map(c => c.key).sort(), [...keys].sort());
for (const v of R.VIEWS) for (const row of v.rows) { assert(row.length >= 1 && row.length <= 3); assert.equal(new Set(row.map(c => c.col)).size, row.length); assert(row.every(c => [1, 2, 3].includes(c.col))); }
const named = (name, tree) => R.TECHS.find(x => x.name === name && x.tree === tree).key;
const battleRows = R.VIEWS.find(v => v.id === 'battle').rows.map(row => row.map(c => R.find(c.key).name + '@' + c.col));
assert.deepEqual(battleRows.slice(0, 2), [['Weapons Prep I@2'], ['Reprisal Tactics I@1', 'Precision Targeting I@2', 'Cavalry Charge I@3']]);
// A line's tiers are separate nodes, a tier block apart, in the game's order (Tool Enhancement V, then
// Bandaging V and Trainer Tools V, Tooling Up VI, Ward Expansion VI, Tool Enhancement VI).
assert.deepEqual(['Tool Enhancement V', 'Bandaging V', 'Trainer Tools V', 'Tooling Up VI', 'Ward Expansion VI', 'Tool Enhancement VI'].map(n => R.spot(named(n, 'growth')).row), [21, 22, 22, 23, 24, 25]);
assert.deepEqual(R.TECHS.filter(x => x.family === 'Precision Targeting').map(x => R.spot(x.key).row), [1, 9, 17, 25, 33, 41]);
// Tier VI of a line needs the next Weapons Prep, not tier V at its top, so the two climb side by side.
assert.deepEqual(R.find('a3112').levels[0].after, [[named('Weapons Prep VI', 'battle'), 1]]);
// The War Academy's three troop trees side by side, a column each; above a node is its own troop's tree.
const branches = R.VIEWS.find(v => v.id === 'branches');
for (const row of branches.rows) for (const c of row) assert.equal(c.col, { infantry: 1, cavalry: 2, archer: 3 }[R.find(c.key).tree]);
const third = branches.rows[3][1].key;
assert(R.above(third).length === 3 && R.above(third).every(k => R.find(k).tree === R.find(third).tree));
assert.deepEqual(R.above(named('Reprisal Tactics I', 'battle')), [named('Weapons Prep I', 'battle')]);
assert.equal(R.above('a3092').length, R.VIEWS.find(v => v.id === 'battle').rows.slice(0, 33).flat().length);
assert.equal(R.spot('a3092').view, 'battle'); assert.equal(R.spot('nope'), null);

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
