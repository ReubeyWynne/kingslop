// The island plan model and the generated island data. Run: node --test .dsh/island-check.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const root = path.resolve(__dirname, '..');
const Model = require(path.join(root, 'js/island-model.mjs'));
const { projectIsland } = require(path.join(root, 'js/island-capture.mjs'));
const { connectedMask, tileFrames } = require(path.join(root, 'js/island-art.mjs'));

function load(file, name) {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, file), 'utf8'), sandbox);
  return sandbox.window[name];
}
const DATA = load('js/island-data.js', 'ISLAND_DATA');
const EXAMPLES = load('js/island-examples.js', 'ISLAND_EXAMPLES');
const fresh = () => { const m = Model.create(DATA.pieces, DATA.size); m.load({ pieces: [[27 * 60 + 27, 'build_7000', 0]], surfaces: [] }); return m; };
const fixture = {
  size: 60, origin: 45, pieces: [
    { id: 7005, slug: 'house', kind: 'building', w: 2, h: 2, facings: [0, 1, 2], levelData: [{ level: 1 }] },
    { id: 7116, slug: 'dock', kind: 'building', w: 4, h: 3, facings: [0, 1, 2], facingSizes: { 1: [3, 4] } },
    { id: 7020, slug: 'fixed', kind: 'decor', w: 1, h: 1, facings: [0], limit: 1 },
    { id: 7100, slug: 'road', kind: 'surface', w: 1, h: 1, facings: [0, 1, 2] },
    { id: 7120, slug: 'wide_surface', kind: 'surface', w: 2, h: 1, facings: [0] }
  ]
};
const fixtureModel = () => Model.create(fixture.pieces, fixture.size, fixture.origin);

test('pieces never overlap and stay on the board', () => {
  const m = fresh();
  assert.equal(m.place('build_7005', 27, 27), null, 'onto the Fountain');
  assert.equal(m.place('build_7005', 58, 58), null, 'off the edge');
  assert.ok(m.place('build_7005', 20, 20));
  assert.equal(m.place('build_7035', 21, 21), null);
  assert.equal(m.pieceAt(22, 22).slug, 'build_7005');
});

test('what fits a tapped cell covers that cell, centred where it can be', () => {
  const m = fresh();
  assert.deepEqual(m.anchorFor(3, 3, 10, 10, -1), { r: 9, c: 9 });
  // Beside the Fountain the footprint slides away from it but still covers the cell.
  const a = m.anchorFor(3, 3, 26, 29, -1);
  assert.ok(a && a.r + 2 >= 26 && a.r <= 26 && a.c <= 29 && a.c + 2 >= 29 && a.r + 3 <= 27);
  assert.equal(m.anchorFor(3, 3, 29, 29, -1), null, 'inside the Fountain');
});

test('turns use wire facings and the size of each orientation', () => {
  const m = fixtureModel();
  const dock = m.place('dock', 5, 5);
  const blocker = m.place('fixed', 8, 5);
  assert.equal(m.canTurn(dock.id), true, 'orientation is supported even when obstructed');
  assert.equal(m.canTurn(blocker.id), false);
  assert.equal(m.turn(dock.id), false);
  assert.deepEqual([dock.facing, dock.w, dock.h], [0, 4, 3]);
  m.remove(blocker.id);
  assert.ok(m.turn(dock.id));
  assert.deepEqual([dock.facing, dock.w, dock.h], [1, 3, 4]);
  assert.ok(m.turn(dock.id));
  assert.deepEqual([dock.facing, dock.w, dock.h], [2, 4, 3]);
  assert.ok(m.turn(dock.id));
  assert.equal(dock.facing, 0);
  const house = m.place('house', 12, 12);
  assert.deepEqual([house.facing, house.level], [0, 1]);
  assert.ok(m.turn(house.id));
  assert.deepEqual([house.facing, house.level, house.w, house.h], [1, 1, 2, 2]);
  assert.equal(m.place('dock', 20, 20, 1, 1), null, 'placement cannot invent a footprint');
  assert.equal(m.paint('fixed', 30.5, 20), false);
  assert.equal(m.paint('wide_surface', 30, 20), false);
});

test('one gesture is one undo step, and a cancelled stroke leaves nothing', () => {
  const m = fresh();
  m.begin(); for (let c = 0; c < 10; c++) m.paint('garden_path', 5, c); m.end();
  assert.equal(m.counts().garden_path, 10);
  assert.ok(m.undo());
  assert.equal(m.counts().garden_path, undefined);
  assert.ok(m.redo());
  assert.equal(m.counts().garden_path, 10);
  m.begin(); m.paint('pond', 6, 1); m.cancel();
  assert.equal(m.counts().pond, undefined);
  assert.equal(m.edit(() => m.paint('garden_path', 5, 1)), false, 'painting the same surface again is not a change');
});

test('surfaces sit under pieces; clearing takes the piece first', () => {
  const m = fresh();
  m.paint('garden_path', 10, 10);
  assert.ok(m.place('build_7035', 10, 10));
  m.clear(10, 10);
  assert.equal(m.pieceAt(10, 10), null);
  assert.equal(m.surfaces.get(610), 'garden_path');
  m.clear(10, 10);
  assert.equal(m.surfaces.has(610), false);
});

test('a lifted piece moves only to free ground', () => {
  const m = fresh();
  const a = m.place('build_7005', 10, 10), b = m.place('build_7006', 10, 20);
  assert.equal(m.move(a.id, 10, 19), false);
  assert.ok(m.move(a.id, 11, 11), 'overlapping its own old cells is fine');
  assert.equal(m.pieceAt(10, 10), null);
  assert.equal(m.pieceAt(11, 11).id, a.id);
  assert.ok(b);
});

test('v1 plans and bare examples keep their slots and footprint when saved as v2', () => {
  const m = fixtureModel();
  assert.equal(m.load({ v: 1, pieces: [[305, 'dock', 1], [615, 'house']], surfaces: [[305, 'road']] }), 0);
  const dock = m.pieceAt(5, 5);
  assert.deepEqual([dock.facing, dock.level, dock.w, dock.h], [1, null, 3, 4]);
  assert.deepEqual(m.toJSON(), {
    v: 2, pieces: [[305, 'dock', 1, null], [615, 'house', 0, null]],
    surfaces: [[305, 'road', null, 0]], unmapped: []
  });
  const saved = JSON.parse(JSON.stringify(m.toJSON()));
  const n = fixtureModel();
  assert.equal(n.load(saved), 0);
  assert.deepEqual(n.toJSON(), saved);
});

test('stale saved slots remain visible as markers and survive a save', () => {
  const m = fresh();
  assert.equal(m.load({ pieces: [[0, 'no_such_piece', 0]], surfaces: [[-1, 'pond'], [5, 'build_7005']] }), 3);
  assert.deepEqual(m.unmapped.map(({ cell, reason }) => [cell, reason]), [
    [null, 'outside-board'], [5, 'wrong-layer'], [0, 'unknown-piece']
  ]);
  assert.equal(m.place('build_7005', 0, 0), null, 'the unresolved anchor stays protected');
  assert.equal(m.clear(0, 0), false, 'clearing ground cannot remove an unresolved observation');
  const saved = m.toJSON();
  assert.deepEqual(saved.unmapped.at(-1), {
    slot: [0, 'no_such_piece', 0], layer: 'piece', v: 1, reason: 'unknown-piece'
  });
  assert.equal(m.load(JSON.parse(JSON.stringify(saved))), 3);
  assert.deepEqual(m.toJSON(), saved);
});

test('capture projection keeps placements, warehouse and metadata separate across adoption and edits', () => {
  const section = {
    at: 1730000000000, uid: 'unused', nickname: 'unused',
    buildings: [
      { id: 7005, x: 48, y: 51, facing: 2, level: 6, uid: 'unused' },
      { id: 7100, x: 48, y: 51, facing: 1, level: 0 },
      { id: 7100, x: 104, y: 45 },
      { id: 9991, x: 60, y: 60, facing: 2, level: 0 },
      { id: 7005, x: 49, y: 52, level: 3 },
      { id: 7020, x: 85, y: 75, facing: 2 },
      { id: 7005, x: 104, y: 104, level: 0 },
      { id: 9992, x: 44, y: 45 },
      { id: 7120, x: 68, y: 66, facing: 0 },
      { id: 7100, x: 48, y: 51, level: 9 }
    ],
    warehouse: [{ id: 7005, level: 6, count: 4, uid: 'unused' }, { id: 9991, count: 0 }],
    cleared: false, clearing: [{ id: 5, value: 0, nickname: 'unused' }],
    skins: [{ scene: 1, id: 0, nickname: 'unused' }],
    ownedSkins: [{ id: 8511, level: 2, uid: 'unused' }]
  };
  const before = JSON.stringify(section);
  const preview = projectIsland(section, fixture);
  assert.deepEqual(preview, {
    plan: {
      v: 2, pieces: [[363, 'house', 2, 6]],
      surfaces: [[363, 'road', 0, 1], [59, 'road', null, null]],
      unmapped: [
        { id: 7120, x: 68, y: 66, facing: 0, reason: 'unsupported-footprint' },
        { id: 7100, x: 48, y: 51, level: 9, reason: 'duplicate-surface' },
        { id: 7005, x: 49, y: 52, level: 3, reason: 'overlap' },
        { id: 7020, x: 85, y: 75, facing: 2, reason: 'unsupported-facing' },
        { id: 7005, x: 104, y: 104, level: 0, reason: 'outside-board' },
        { id: 9991, x: 60, y: 60, facing: 2, level: 0, reason: 'unknown-piece' },
        { id: 9992, x: 44, y: 45, reason: 'outside-board' }
      ]
    },
    at: section.at,
    buildings: section.buildings.map(({ uid, ...building }) => building),
    ownedSkins: [{ id: 8511, level: 2 }],
    warehouse: [{ id: 7005, level: 6, count: 4 }, { id: 9991, count: 0 }],
    cleared: false, clearing: [{ id: 5, value: 0 }], skins: [{ scene: 1, id: 0 }],
    counts: { placements: 10, pieces: 1, surfaces: 2, unmapped: 7, warehouse: 2 }
  });
  assert.equal(JSON.stringify(section), before);
  const m = fixtureModel();
  assert.equal(m.load(preview.plan), 7);
  assert.deepEqual(m.toJSON(), preview.plan);
  assert.equal(m.count('house'), 1, 'warehouse stock is not placed or counted on the plan');
  assert.equal(m.surfaces.get(363), 'road');
  assert.deepEqual(m.surfaceDetails(363), { slug: 'road', level: 0, facing: 1 });
  assert.equal(m.unmapped.find(row => row.id === 9991).cell, 915);
  assert.equal(m.unmapped.find(row => row.id === 9992).cell, null);
  const house = m.pieceAt(6, 3);
  assert.equal(m.move(house.id, 15, 15), false, 'moving cannot erase an unresolved anchor');
  m.begin();
  assert.ok(m.move(house.id, 6, 7));
  assert.ok(m.turn(house.id));
  assert.equal(m.paint('road', 0, 59), false, 'painting the same captured tile leaves missing fields untouched');
  assert.ok(m.paint('road', 0, 59, { level: 7 }));
  assert.ok(m.end());
  const edited = m.toJSON();
  assert.deepEqual(edited.pieces, [[367, 'house', 0, 6]]);
  assert.deepEqual(edited.surfaces, [[363, 'road', 0, 1], [59, 'road', 7, null]]);
  assert.deepEqual(edited.unmapped, preview.plan.unmapped);
  assert.ok(m.undo());
  assert.deepEqual(m.toJSON(), preview.plan);
  assert.equal(m.load({ v: 2, pieces: [[NaN, 'fixed', 0, 1]], surfaces: [] }), -1);
  assert.deepEqual(m.toJSON(), preview.plan, 'invalid plans do not replace the working plan or its history');
  assert.ok(m.redo());
  assert.deepEqual(m.toJSON(), edited);
  assert.equal(m.load(JSON.parse(JSON.stringify(edited))), 7);
  assert.deepEqual(m.toJSON(), edited);
});

test('capture validation rejects malformed or oversized structures and distinguishes empty arrays', () => {
  const blank = { at: null, buildings: [], warehouse: [] };
  const projected = projectIsland(blank, fixture);
  assert.deepEqual(projected.plan, { v: 2, pieces: [], surfaces: [], unmapped: [] });
  assert.equal('clearing' in projected, false);
  assert.equal('skins' in projected, false);
  assert.deepEqual(projectIsland({ ...blank, clearing: [], skins: [] }, fixture).clearing, []);
  assert.equal(projectIsland({ at: null, buildings: [] }, fixture), null);
  assert.equal(projectIsland({ ...blank, buildings: [{ id: 1, x: '45', y: 45 }] }, fixture), null);
  assert.equal(projectIsland({ ...blank, buildings: [{ id: 1, x: 45, y: 45, level: null }] }, fixture), null);
  assert.equal(projectIsland({ ...blank, buildings: new Array(10001) }, fixture), null);
  assert.equal(projectIsland({ ...blank, warehouse: [{ id: 7005, count: -1 }] }, fixture), null);
  assert.equal(projectIsland({ ...blank, clearing: [{ id: 1, value: 0.5 }] }, fixture), null);
  assert.equal(projectIsland({ ...blank, cleared: 1 }, fixture), null);
  assert.equal(projectIsland({ ...blank, skins: [{ scene: 0, id: 0 }] }, fixture), null);
});

test('every preset loads whole, ours with the Fountain in the middle, and one is crazy golf', () => {
  assert.ok(EXAMPLES.length >= 9);
  const gameExcess = {
    'kingshot-8900': { whispering_path: [767, 500] },
    'kingshot-8901': { garden_path: [1255, 500] },
    'kingshot-8902': { garden_path: [908, 500] }
  };
  for (const ex of EXAMPLES) {
    const m = Model.create(DATA.pieces, 60);
    assert.equal(m.load(ex), 0, ex.slug);
    // Layout 8902 has no Fountain in the source data; ours always have one.
    if (ex.authored) {
      assert.equal(m.pieceAt(29, 29)?.slug, 'build_7000', ex.slug);
      assert.deepEqual(m.over().meadow, [ex.surfaces.filter(e => e[1] === 'meadow').length, 500], ex.slug);
    } else {
      assert.deepEqual(m.over(), gameExcess[ex.slug] || {}, ex.slug);
    }
    assert.ok(ex.pieces.filter(e => e[1] === 'build_7000').length <= 1, ex.slug);
  }
  const golf = EXAMPLES.find(e => e.slug === 'crazy-golf');
  assert.ok(golf && golf.authored);
  assert.ok(golf.pieces.some(e => e[1] === 'build_7008'), 'a windmill');
  const pins = golf.pieces.filter(e => e[1] === 'build_7039' || e[1] === 'streetlight').length;
  assert.equal(golf.pieces.filter(e => e[1] === 'build_7039').length, 5, 'five banners mark the greens');
  assert.ok(pins >= 8, 'a pin on every green');
});

test('catalogue placement caps are separate from the number of copies that grant a buff', () => {
  const by = Object.fromEntries(DATA.pieces.map(p => [p.slug, p]));
  assert.equal(by.tree_fir.limit, 500);
  assert.equal(by.lush_elegy.limit, 500);
  assert.equal(by.streetlight.limit, 200);
  assert.equal(by.pond.limit, 500);
  assert.equal(by.pond.gems * by.pond.limit, 100000);
  assert.equal(by.garden_path.limit, 500);
  assert.equal(by.meadow.limit, 500);
  assert.deepEqual([by.build_7008.limit, by.build_7008.effect], [0, 1], 'Windmill');
  assert.deepEqual([by.build_7039.limit, by.build_7039.effect], [0, 5], 'Banner of Hope');
});

test('a full piece cannot be placed or painted, and undo gives the room back', () => {
  const small = fixtureModel();
  assert.ok(small.edit(() => small.place('fixed', 10, 10)));
  assert.equal(small.room('fixed'), 0);
  assert.equal(small.place('fixed', 40, 40), null);
  small.undo();
  assert.equal(small.room('fixed'), 1);
  const m = fresh();
  m.begin();
  for (let c = 0; c < 60; c++) for (let r = 0; r < 9; r++) m.paint('pond', r, c);
  m.end();
  assert.equal(m.count('pond'), 500, 'ponds stop at 500');
  assert.equal(m.paint('pond', 50, 50), false);
  assert.ok(m.clear(0, 0));
  assert.equal(m.count('pond'), 499);
  for (let c = 0; c < 60; c++) for (let r = 40; r < 60; r++) m.paint('garden_path', r, c);
  assert.equal(m.count('garden_path'), 500, 'garden paths stop at 500');
  // A loaded plan keeps what it has and reports the excess.
  const old = fixtureModel();
  assert.equal(old.load({ pieces: [[0, 'fixed', 0], [10 * 60, 'fixed', 0]], surfaces: [] }), 0);
  assert.deepEqual(old.over(), { fixed: [2, 1] });
});

test('generated data has valid geometry and every advertised palette icon', () => {
  for (const p of DATA.pieces) {
    if (p.icon) assert.ok(fs.existsSync(path.join(root, 'img/island', p.id + '.webp')), p.slug);
    assert.ok(p.w >= 1 && p.h >= 1 && /^#[0-9a-f]{6}$/i.test(p.swatch), p.slug);
  }
});

test('road ends connect only to their own family and ponds switch from banks to interior', () => {
  const m = fresh(), r = 3, c = 3;
  const road = m.def('paved_road');
  m.paint(road.slug, r, c);
  m.paint(road.slug, r, c + 1);
  m.paint('garden_path', r, c - 1);
  assert.equal(connectedMask(m, r, c, road), 16);
  assert.equal(connectedMask(m, r, c + 1, road), 8);
  assert.notDeepEqual(tileFrames(road.tileType, 16), tileFrames(road.tileType, 8));
  assert.notDeepEqual(tileFrames(road.tileType, 16), tileFrames(road.tileType, 0));

  const pond = m.def('pond');
  for (let y = 7; y < 10; y++) for (let x = 7; x < 10; x++) m.paint(pond.slug, y, x);
  const bank = tileFrames(pond.tileType, connectedMask(m, 7, 7, pond));
  const interior = tileFrames(pond.tileType, connectedMask(m, 8, 8, pond));
  assert.ok(bank[0] >= 0 && bank[1] >= 0, 'a pond edge has water and a bank');
  assert.ok(interior[0] >= 0 && interior[1] === -1, 'interior water has no bank');
});
