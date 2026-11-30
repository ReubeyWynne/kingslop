// Compare user-owned files with their independently decoded archives. Never print a record or a captured value.
import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { readCapture } from '../packages/kingshot/capture.mjs';

const rows = value => Object.values(value ?? {});
const fields = (row, map) => Object.fromEntries(Object.entries(map)
  .filter(([from]) => Number.isSafeInteger(row[from])).map(([from, to]) => [to, row[from]]));
const skills = row => Array.isArray(row.skills) ? { skills: row.skills.map(s => ({ id: s.id, level: s.lv })) } : {};
const techs = body => rows(body.researched).filter(r => r.lev > 0).map(r => ({ id: r.tid, level: r.lev }));
const isCollection = value => value !== null && typeof value === 'object';
function island(body) {
  const { unlock, map_info: map, warehouse_info: warehouse } = body.homeland_info ?? {};
  if (unlock === false || !isCollection(map?.building_infos) || !isCollection(warehouse?.building_infos)) return;
  const section = {
    buildings: rows(map.building_infos).map(row => ({
      ...fields(row, { bid: 'id', level: 'level', toward: 'facing' }),
      ...fields(row.point ?? {}, { x: 'x', y: 'y' }),
    })),
    warehouse: rows(warehouse.building_infos).map(row => fields(row, { bid: 'id', level: 'level', count: 'count' })),
  };
  if (isCollection(warehouse.skin_infos)) section.ownedSkins = rows(warehouse.skin_infos).map(row => fields(row, { id: 'id', level: 'level' }));
  if (isCollection(map.open_space_infos)) section.clearing = rows(map.open_space_infos).map(({ id, value }) => ({ id, value }));
  if (isCollection(map.skin_infos)) section.skins = rows(map.skin_infos).map(({ scene_id, skin_id }) => ({ scene: scene_id, id: skin_id }));
  if (typeof map.is_fell_all_tree === 'boolean') section.cleared = map.is_fell_all_tree;
  return section;
}
const project = {
  notify_backpack_init: ['backpack', body => rows(body.data).map(r => ({ id: r.id, count: r.count }))],
  notify_produced_resource_init: ['resources', body => rows(body.data).map(r => ({ id: r.id, count: r.count }))],
  notify_hero_init: ['heroes', body => rows(body.data).map(r => ({
    ...fields(r, { id: 'id', lev: 'level', star: 'stars', elv: 'widget' }), ...skills(r)
  }))],
  notify_equipment_info: ['heroGear', body => rows(body.equip_detail).filter(r => r.hid > 0).map(r =>
    fields(r, { eid: 'id', hid: 'heroId', sid: 'slot', slv: 'enhancement', rlv: 'mastery' }))],
  notify_lords_equipment_info: ['governor', body => rows(body.lords_equipments).filter(r => r.lords_equipment?.equipid > 0).map(r => ({
    id: r.lords_equipment.equipid, slot: r.e_pid,
    charms: rows(r.lords_equipment.gems).filter(g => g.k > 0 && g.v > 0).map(g => ({ slot: g.k, id: g.v }))
  }))],
  notify_expert_info: ['masters', body => rows(body.experts).map(r => ({
    ...fields(r, { id: 'id', level: 'level', break_lv: 'classLevel', drawing_lv: 'research' }), ...skills(r)
  }))],
  notify_all_research: ['academy', techs],
  notify_spar_science_all_research: ['warAcademy', techs],
  notify_homeland_info: ['island', island],
};

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).sort().join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  return JSON.stringify(value);
}

async function expected(file) {
  const byConnection = new Map(), accounts = new Map();
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    let record;
    try { record = JSON.parse(line); } catch (_) { throw new Error('Invalid reference record'); }
    const { body, name, conn, dir, ts } = record;
    if (dir !== 'S2C' || !body) continue;
    if (name === 'loginauth.response') {
      byConnection.delete(conn);
      if (body.code === 0 && body.uid > 0) {
        byConnection.set(conn, body.uid);
        if (!accounts.has(body.uid)) accounts.set(body.uid, {});
      }
    } else if (Object.hasOwn(project, name)) {
      const account = accounts.get(byConnection.get(conn));
      if (!account) continue;
      const [section, normalise] = project[name], at = Math.round(ts * 1000);
      if (account[section] && at < account[section].at) continue;
      const data = normalise(body);
      if (data) account[section] = { at, ...(section === 'island' ? data : { rows: data }) };
    }
  }
  return [...accounts.values()].filter(account => Object.keys(account).length);
}

function matches(actual, reference) {
  const sections = Object.keys(reference);
  return sections.length === Object.keys(actual).length && sections.every(section => {
    const a = actual[section], b = reference[section];
    if (a?.at == null || Math.abs(a.at - b.at) > 1) return false;
    const { at: _a, ...actualData } = a, { at: _b, ...referenceData } = b;
    return canonical(actualData) === canonical(referenceData);
  });
}

const files = process.argv.slice(2);
assert(files.length && files.length % 2 === 0, 'Usage: node .dsh/capture-parity-check.mjs <capture> <timed JSONL> [...]');
for (let i = 0; i < files.length; i += 2) {
  const actual = await readCapture(createReadStream(files[i])), references = await expected(files[i + 1]);
  assert(references.length > 0, 'No supported reference snapshots');
  assert.equal(actual.accounts.length, references.length, 'Authenticated accounts agree');
  let sections = 0, facts = 0, islandBuildings = 0, islandWarehouse = 0, islandOwnedSkins = 0;
  for (const { sections: got } of actual.accounts) {
    const index = references.findIndex(want => matches(got, want));
    const disagreeing = references.length === 1 ? Object.keys(references[0]).filter(s => !matches(
      got[s] ? { [s]: got[s] } : {}, { [s]: references[0][s] })) : [];
    assert(index >= 0, 'Capture differs from its reference in ' + (disagreeing.join(', ') || 'account snapshots'));
    references.splice(index, 1);
    sections += Object.keys(got).length;
    facts += Object.values(got).reduce((count, section) => count + (section.rows?.length ?? 0), 0);
    islandBuildings += got.island?.buildings.length ?? 0;
    islandWarehouse += got.island?.warehouse.length ?? 0;
    islandOwnedSkins += got.island?.ownedSkins?.length ?? 0;
  }
  console.log(`Private pair ${i / 2 + 1}: ${actual.accounts.length} account(s), ${sections} snapshots, ${facts} rows, `
    + `${islandBuildings} Island placements, ${islandWarehouse} warehouse rows and ${islandOwnedSkins} owned scene skins match; ${actual.warnings.length} warnings.`);
}
