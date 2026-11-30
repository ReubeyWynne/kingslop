#!/usr/bin/env python3
"""Generate the site capture catalogue: python .dsh/build-capture-data.py [reference data dir].

The default input is ../game-of-kingshot-re/data. Inputs are mined client tables and
site catalogues, never packet captures. The site bundles the generated JSON into its worker.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / 'game-of-kingshot-re' / 'data'


def load(root, path):
    return json.loads((root / path).read_text(encoding='utf-8'))


def site(name):
    return load(ROOT, f'_data/{name}.json')


ids = load(SOURCE, 'ids_en.json')
hero_names = load(SOURCE, 'hero_names_en.json')['hero_name']
hero_skills = load(SOURCE, 'hero_skills_en.json')
master_data = load(SOURCE, 'research/masters.json')
art = load(ROOT, 'js/import-art.json')['assets']
governor = site('governor')

items, inventory, heroes, masters = {}, {}, {}, {}


def item(game_id, ledger_id, label=None, label_key=None, factor=1):
    game_id = int(game_id)
    assert game_id not in items, game_id
    label = label or ids['items'][str(game_id)]['name']
    meta = [label, label_key, '/' + art[ledger_id] if ledger_id in art else None]
    while meta[-1] is None:
        meta.pop()
    assert ledger_id not in inventory or meta == inventory[ledger_id], ledger_id
    inventory[ledger_id] = meta
    items[game_id] = [ledger_id, factor] if factor != 1 else [ledger_id]


def exact_item(label):
    matches = [k for k, v in ids['items'].items() if v['name'] == label]
    assert len(matches) == 1, (label, matches)
    return matches[0]


for game_label, ledger_id, label_key in (
    ('Truegold', 'truegold', 'ks.available.item.truegold'),
    ('Tempered Truegold', 'tempered-truegold', 'ks.available.item.tempered-truegold'),
    ('Truegold Dust', 'truegold-dust', 'ks.available.item.truegold-dust'),
    ('Forgehammer', 'forgehammer', 'gear.hammers'),
    ('Mithril', 'mithril', 'gear.mithril'),
    ('Mythic General Hero Shard', 'mythic-hero-shard', 'ks.available.item.mythic-hero-shard'),
    ('Epic General Hero Shard', 'epic-hero-shard', 'ks.available.item.epic-hero-shard'),
    ('Rare General Hero Shard', 'rare-hero-shard', 'ks.available.item.rare-hero-shard'),
    ('General Master Emblem', 'general-master-emblem', None),
    ("Master's Manuscript", 'masters-manuscript', 'ks.available.item.masters-manuscript'),
    ('Common Taming Mark', 'common-taming-mark', 'ks.available.item.common-taming-mark'),
    ('Advanced Taming Mark', 'advanced-taming-mark', 'ks.available.item.advanced-taming-mark'),
):
    item(exact_item(game_label), ledger_id, label_key=label_key)

for material in [*governor['materials'], governor['chest']]:
    name = 'Harvest Custom Chest' if material['id'] == 'harvest-chest' else material['label']
    item(exact_item(name), material['id'], material['label'], material['key'])

# The Hero Roulette's Lucky Chip; the client names it per event, so the id is fixed here.
item(600027, 'lucky-chip', 'Lucky Chip', 'kvkp.luckyChip')

for xp in (10, 100):
    item(exact_item(f'{xp} Enhancement XP Part'), 'hero-gear-xp', 'Hero gear XP', factor=xp)

for key, value in ids['items'].items():
    name = value['name'] or ''
    speedup = re.fullmatch(r'(\d+)(m|h) (General|Construction|Training|Research|Healing|Learning) Speedup', name)
    widget_chest = re.fullmatch(r'(?:Gen (\d+) )?Custom Hero Widget Chest', name)
    if speedup and value['tag_type'] == 2:
        number, unit, kind = speedup.groups()
        item(key, f'speedup-{kind.lower()}', f'{kind} speedup', factor=int(number) * (60 if unit == 'h' else 1))
    elif widget_chest:
        generation = widget_chest[1] or '1'
        if f'hero-widget-chest-gen{generation}' in art:
            item(key, f'hero-widget-chest-gen{generation}', f'Gen {generation} widget chest')


# Packaged resources: every pack of one resource adds to that resource's pack total, secured or not
# (100 Bread, 1K Bread (Secured) ... 1M Iron). Resource chests are counted by kind: the Supply Chests
# give a random resource, the Custom Chests the one you pick (Lv.1: 10K bread or wood, 2K stone or
# 500 iron, x10 a level). Secured chests give the same amounts. Gold has no packs.
UNITS = {'': 1, 'K': 1000, 'M': 1000000}
for key, value in ids['items'].items():
    name = value['name'] or ''
    pack = re.fullmatch(r'(\d+)([KM]?) (Bread|Wood|Stone|Iron)( \(Secured\))?', name)
    supply = re.fullmatch(r'(1|10|100)K (?:Secured )?Resource Supply Chest', name)
    custom = re.fullmatch(r'Lv\.([1-3]) Custom (?:Secured )?Resource Chest', name)
    if pack:
        number, unit, resource, _ = pack.groups()
        item(key, f'pack-{resource.lower()}', f'{resource} in packs', f'town.pack.{resource.lower()}', factor=int(number) * UNITS[unit])
    elif supply:
        item(key, f'chest-supply-{supply[1]}k', f'{supply[1]}K Resource Supply Chest', f'town.chest.supply{supply[1]}k')
    elif custom:
        item(key, f'chest-custom-{custom[1]}', f'Lv.{custom[1]} Custom Resource Chest', f'town.chest.custom{custom[1]}')
for resource in ('bread', 'wood', 'stone', 'iron'):
    assert f'pack-{resource}' in inventory, resource
assert all(f'chest-supply-{n}k' in inventory for n in (1, 10, 100)) and all(f'chest-custom-{n}' in inventory for n in (1, 2, 3))

# The resources the city holds (the login's produced-resource snapshot): bread, wood, stone, iron and
# gold, and the secured bread, wood, stone and iron that items gave, which the town's totals include.
# Pets by client id (pet_config names through the English strings), and the buff id of each
# refinement slot in notify_pet_info.
pets = {55001: 'gray-wolf', 55002: 'lynx', 55003: 'bison', 55004: 'cheetah', 55005: 'moose', 55006: 'lion',
        55007: 'grizzly-bear', 55008: 'giant-rhino', 55009: 'mighty-bison', 55010: 'great-moose',
        55011: 'alpha-black-panther', 55012: 'regal-white-lion', 55013: 'ironclad-war-elephant', 55014: 'ironclad-war-bear'}
pet_names = {pet['id']: pet['name'] for pet in site('pets')['pets']}
assert set(pets.values()) <= set(pet_names)
pet_refine = {10103: 'inf-lethality', 10104: 'inf-health', 10107: 'cav-lethality', 10108: 'cav-health',
              10111: 'arc-lethality', 10112: 'arc-health'}

# Gems are currency 101 in the login's currency snapshot (message 1301).
currency = {101: 'gems'}
inventory['gems'] = ['Gems', 'kvkp.gems']
wallet = {102: 'bread', 103: 'wood', 104: 'stone', 105: 'iron', 106: 'gold', 192: 'bread', 193: 'wood', 194: 'stone', 195: 'iron'}


def normalized(name):
    return re.sub(r'[^a-z0-9]', '', name.lower())


exclusive = {entry['hero_id']: entry['cost_item'] for entry in ids['exclusive'].values()}
by_name = {name: int(key) for key, name in hero_names.items()}
for hero in site('heroes')['heroes']:
    name, key = hero['name'], hero['key']
    game_id = by_name[name]
    # The published hero skill order is Expedition order. Slot 7+ is not part of it.
    skills = {normalized(skill['name']): int(sid) for sid, skill in hero_skills.items()
              if skill['hero_id'] == game_id and skill['slot'] in (4, 5, 6)}
    skill_ids = [skills[normalized(skill['name'])] for skill in hero['skills']]
    assert len(skill_ids) <= 3 and len(skill_ids) == len(set(skill_ids)), name
    heroes[game_id] = [key, name, hero['type'], len(hero['ladder']) - 1, skill_ids, bool(hero['widget'])]
    item(exact_item(f'{name} Shard'), f'hero-shards-{key}')
    if game_id in exclusive:
        widget = exclusive[game_id]
        assert 'Widget' in ids['items'][str(widget)]['name'], name
        item(widget, f'hero-widgets-{key}', f'{name} widget')

site_masters = {row['name']: row for row in site('masters')['masters']}
class_ladder = None
for master in master_data['masters']:
    name, game_id = master['name'], master['id']
    known = site_masters[name]
    assert name == ids['experts'][str(game_id)]['name'], game_id
    classes = [row['atAffinity'] for row in master['classes']]
    assert [row['class'] for row in master['classes']] == list(range(1, len(classes) + 1))
    assert class_ladder is None or classes == class_ladder
    class_ladder = classes
    skills = [[row['id'], len(row['levels'])] for row in master['skills']]
    assert len(skills) == 4 and all(row[0] != master['talent']['id'] for row in skills), name
    assert [row['name'] for row in master['skills']] == [row['name'] for row in known['skills']], name
    masters[game_id] = [known['id'], name, skills]
    item(master['emblemItem'], f"master-emblems-{known['id']}")

# Equipment IDs encode [10][slot][arm type][rarity][01]. Some fields are missing
# from the extracted Lua table. Only the two rarities supported by the ledger enter the join.
hero_gear = {}
slots = ('helm', 'gloves', 'chest', 'boots')
for key, row in ids['hero_equipment'].items():
    match = re.fullmatch(r'10([1-4])([1-3])([1-5])01', key)
    assert match, key
    slot, arm, rarity = map(int, match.groups())
    assert row['arm_type'] in (None, arm) and row['quality'] in (None, rarity), key
    if rarity >= 4:
        hero_gear[int(key)] = [slot, ('inf', 'cav', 'arc')[arm - 1], rarity == 4]

# Governor gear IDs encode [position][level:03d] and charms [type][level:02d],
# with an optional trailing infusion digit. Check the encoding against every
# mined row and share the list of encodings across all positions of each family.
# A missing strength_level at gear 57 / charm 21 matches the neighbouring levels'
# encoding on both sides, across every position, and both levels exist in the site ladder.
def governor_ids(rows, max_level, positions, width):
    encodings = [set() for _ in range(positions)]
    for key, row in rows.items():
        part, level, infusion = re.fullmatch(fr'([1-{positions}])(\d{{{width}}})([1-4]?)', key).groups()
        level = int(level)
        assert row['strength_level'] == level or row['strength_level'] is None and level == max_level - 1, key
        assert row.get('part') in (None, int(part)), key
        assert 0 <= level <= max_level, key
        encodings[int(part) - 1].add(int(f'1{level:0{width}d}{infusion}'))
    assert all(values == encodings[0] for values in encodings)
    return sorted(encodings[0])


piece_by_slot = {piece['slot']: piece['id'] for piece in governor['gear']['pieces']}
# The slot order is confirmed by the six base gear names (hood, amulet, cloak,
# breeches, ring, staff); Charm families are Protection, Keenness and Vision.
governor_pieces = [[piece_by_slot[slot], slot.capitalize(), f'gov.slot.{slot}', charm_family]
                   for slot, charm_family in zip(('hat', 'amulet', 'armour', 'trousers', 'ring', 'staff'), (2, 2, 1, 1, 3, 3))]
research = {tech['key']: [tech['name'], tech['max']] for tech in site('research')['techs']}

catalogue = {'items': items, 'inventory': inventory, 'heroes': heroes, 'heroGear': hero_gear,
             'slots': slots, 'masters': masters, 'masterClasses': class_ladder,
             'masterResearchMax': len(master_data['specialResearchLevels']),
             'governorPieces': governor_pieces,
             'governorGear': governor_ids(ids['lords_equipment'], len(governor['gear']['levels']), 6, 3),
             'governorCharms': governor_ids(ids['lords_gems'], len(governor['charms']['levels']), 3, 2),
             'research': research, 'wallet': {k: [v] for k, v in wallet.items()},
             'currency': {k: [v] for k, v in currency.items()},
             'pets': {k: [v, pet_names[v]] for k, v in pets.items()}, 'petRefine': pet_refine}

# One compact line per table keeps generated diffs readable without shipping full game tables.
out = '{\n' + ',\n'.join(json.dumps(key) + ':' + json.dumps(table, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
                          for key, table in catalogue.items()) + '\n}\n'
(ROOT / '_data/capture-catalogue.json').write_text(out, encoding='utf-8', newline='\n')
