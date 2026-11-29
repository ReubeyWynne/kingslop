#!/usr/bin/env python3
"""Write _data/research.json: every Academy and War Academy research, as the game stores it.

Usage: python3 .dsh/build-research.py <config json dir> [client version]

<config json dir> holds the client's config tables as JSON: technology_{config,detail_config,
tree_config,type_config}, firecrystal_technology_{config,conf,tree}, buff_config and
game_languages_local_en. They come from the client's Lua bundle: each table is a LuaJIT module
that returns one table, so loading it in LuaJIT and reading every row by key is enough
(game-of-kingshot-re: tools/extract_lua_bundle.py, then tools/dump_config_json.py; rows are
read-only proxies whose default fields only show when indexed).

Encodings this relies on (client 1.14.27; checked against the game's research screens):
 * A level's `value` and `add_combat` are that research's running totals at the level, not the
   step: Precision Targeting V level 6 reads Archer Attack 31.75% (value 3175), power 111,125.
 * buff_config.value_type 3 is a percent x100; 1 is a plain number.
 * cost_item = flat [item, count, ...]: 102 bread, 103 wood, 104 stone, 105 iron, 106 gold,
   100083 Truegold Dust, 100082 Tempered Truegold. cost_time is the base time in seconds, before
   research speed (time = base / (1 + speed)).
 * precondition = flat [kind, id, level, ...]: kind 5 a building level (329 Academy, 337 War
   Academy), kind 14 another research at a level. Building levels 31-34 are 30-1..30-4, 35 is
   TG 1, then five steps per Truegold level (40 TG 2 ... 80 TG 10).
 * The War Academy's technology_type 4 researches (ids 100xx) are its advanced tree, opened at
   War Academy TG 5 and laid out by their prerequisites rather than tree rows.
"""
import json, sys
from pathlib import Path

SRC = Path(sys.argv[1])
VERSION = sys.argv[2] if len(sys.argv) > 2 else '1.14.27'
OUT = Path(__file__).resolve().parent.parent / '_data' / 'research.json'
RESOURCES = {102: 'bread', 103: 'wood', 104: 'stone', 105: 'iron', 106: 'gold', 100083: 'truegold-dust', 100082: 'tempered-truegold'}
ORDER = list(RESOURCES.values())
BUILDINGS = {329: 'academy', 337: 'war-academy'}


def load(name):
    return json.loads((SRC / f'{name}.json').read_text(encoding='utf-8'))


lang = load('game_languages_local_en')
buffs = load('game_config_default_buff_config')


def text(key):
    base, _, arg = str(key or '').partition('||')
    value = lang.get(base)
    if value is None:
        return None
    return (value.replace('%<1>', arg) if arg else value.replace(' %<1>', '').replace('%<1>', '')).strip()


def flat(values, size):
    values = values or []
    assert len(values) % size == 0, values
    return [values[i:i + size] for i in range(0, len(values), size)]


def label(blv):
    if blv <= 30:
        return str(blv)
    if blv < 35:
        return f'30-{blv - 30}'
    tg, sub = divmod(blv - 30, 5)
    return f'TG {tg}' if sub == 0 else f'TG{tg}-{sub}'


def techs(prefix, cfg, detail, building, place):
    rows = {}
    for r in detail.values():
        rows.setdefault(r['technology_id'], []).append(r)
    out = {}
    for key, c in cfg.items():
        tid = int(key)
        levels = sorted(rows[tid], key=lambda r: r['technology_level'])
        assert [r['technology_level'] for r in levels] == list(range(1, c['limit_lv'] + 1)), tid
        name = c.get('name') or ''
        effect = None
        if c.get('add_type') == 1:
            buff = buffs[str(c['add_type_vaule'])]
            assert buff['value_type'] in (1, 3), (tid, buff)
            effect = {'stat': text(buff['attr_type_desc']), 'percent': buff['value_type'] == 3}
        out[tid] = {
            'key': f'{prefix}{tid}', 'tree': None, 'row': None, 'name': text(name), 'family': text(name.partition('||')[0]),
            'stat': effect['stat'] if effect else text(c.get('add_desc')), 'percent': bool(effect and effect['percent']),
            'unlock': c.get('add_type') == 2, 'max': c['limit_lv'], 'levels': [],
        }
        for r in levels:
            cost = [0] * len(ORDER)
            for item, n in flat(r.get('cost_item'), 2):
                cost[ORDER.index(RESOURCES[item])] += n
            need, after, other, pre, i = None, [], [], r.get('precondition') or [], 0
            while i < len(pre):
                kind = pre[i]
                if kind == 5:
                    assert pre[i + 1] == building, (tid, pre)
                    need = pre[i + 2]; i += 3
                elif kind == 14:
                    after.append([f'{prefix}{pre[i + 1]}', pre[i + 2]]); i += 3
                elif kind == 32:
                    # One research (Chests of Gold) also names condition 32 with one value; its meaning is not decoded.
                    other.append(pre[i:i + 2]); i += 2
                else:
                    raise ValueError((tid, pre))
            assert need, tid
            level = {'value': r.get('value') or 0, 'power': r.get('add_combat') or 0, 'seconds': r['cost_time'],
                     'cost': cost, 'building': label(need), 'after': after}
            if other:
                level['other'] = other
            out[tid]['levels'].append(level)
        place(tid, out[tid])
    return out


def rows_from(tree_rows, names):
    pos = {}
    for r in tree_rows.values():
        for col, tid in enumerate(r['technology_id']):
            # The game's column: one node sits in the middle, two at the sides, three across.
            n = len(r['technology_id'])
            pos[tid] = (names[r['category'] - 1], r['rank'], {1: [2], 2: [1, 3], 3: [1, 2, 3]}[n][col])
    return pos


# Academy: three tabs, each a ladder of rows of one to three researches.
academy_tabs = ['growth', 'economy', 'battle']
names = {tab: text(v['name']) for tab, v in zip(academy_tabs, load('game_config_default_technology_type_config').values())}
assert names == {'growth': 'Growth', 'economy': 'Economy', 'battle': 'Battle'}, names
apos = rows_from(load('game_config_default_technology_tree_config'), academy_tabs)
def place_academy(tid, tech):
    tech['tree'], tech['row'], tech['col'] = apos[tid]
academy = techs('a', load('game_config_default_technology_config'), load('game_config_default_technology_detail_config'), 329, place_academy)

# War Academy: three troop branches in rows of one, then the advanced tree.
branches = ['infantry', 'cavalry', 'archer']
wpos = rows_from(load('game_config_default_firecrystal_technology_tree'), branches)
wcfg = load('game_config_default_firecrystal_technology_config')
def place_war(tid, tech):
    if tid in wpos:
        tech['tree'], tech['row'], tech['col'] = wpos[tid]
    else:
        assert wcfg[str(tid)]['technology_type'] == 4, tid
        tech['tree'] = 'advanced'
war = techs('w', wcfg, load('game_config_default_firecrystal_technology_conf'), 337, place_war)

# The advanced tree's rows: the War Academy level a research opens at, then how deep it sits in
# its prerequisites, so every research comes after the ones it needs.
adv = {t['key']: t for t in war.values() if t['tree'] == 'advanced'}
depth = {}
def deep(key):
    if key not in depth:
        needs = [k for k, _ in adv[key]['levels'][0]['after'] if k in adv]
        depth[key] = 1 + max((deep(k) for k in needs), default=0)
    return depth[key]
for key, t in adv.items():
    t['row'] = deep(key)

everything = list(academy.values()) + list(war.values())
# Icons: img/research/<stem>.webp, the game's research art (img/research/SOURCES.md).
icons = json.loads((Path(__file__).resolve().parent / 'research-icons.json').read_text(encoding='utf-8'))
for t in everything:
    t['icon'] = icons[t['key']]
keys = {t['key'] for t in everything}
for t in everything:
    for level in t['levels']:
        assert all(k in keys for k, _ in level['after']), t['key']
TREES = [
    {'id': 'growth', 'building': 'academy', 'name': 'Growth'}, {'id': 'economy', 'building': 'academy', 'name': 'Economy'},
    {'id': 'battle', 'building': 'academy', 'name': 'Battle'}, {'id': 'infantry', 'building': 'war-academy', 'name': 'Infantry'},
    {'id': 'cavalry', 'building': 'war-academy', 'name': 'Cavalry'}, {'id': 'archer', 'building': 'war-academy', 'name': 'Archer'},
    {'id': 'advanced', 'building': 'war-academy', 'name': 'Advanced'},
]
order = {t['id']: i for i, t in enumerate(TREES)}
everything.sort(key=lambda t: (order[t['tree']], t['row'], int(t['key'][1:])))
# Families: every tier of one research line (Tooling Up I–VII) together, in the order the tree reaches its first tier.
families, seen = [], {}
for t in everything:
    k = (t['tree'], t['family'])
    if k not in seen:
        seen[k] = len(families)
        families.append({'tree': t['tree'], 'family': t['family'], 'stat': t['stat'], 'icon': t['icon'], 'keys': []})
    families[seen[k]]['keys'].append(t['key'])

# Where each line sits on the page's grid of three columns, compressed from the game's screens:
# - Academy trees: the row and column of the line's first tier in the game's tree, rows renumbered
#   so the lines stand together (later tiers repeat the same pattern further down in the game).
# - War Academy branches: the three troops side by side, Infantry, Cavalry, Archers, one row per step.
# - The advanced tree: each troop's attack, defense, lethality and health lines in the same three
#   columns, and the lines for every troop three to a row, in the order the tree opens them.
TROOP = {'Infantry': 1, 'Cavalry': 2, 'Archer': 3}
by_key = {t['key']: t for t in everything}
for tree in ['growth', 'economy', 'battle']:
    fams = [f for f in families if f['tree'] == tree]
    ranks = sorted({by_key[f['keys'][0]]['row'] for f in fams})
    for f in fams:
        first = by_key[f['keys'][0]]
        f['row'], f['col'] = ranks.index(first['row']) + 1, first['col']
for tree in ['infantry', 'cavalry', 'archer']:
    for f in families:
        if f['tree'] == tree:
            f['row'], f['col'] = by_key[f['keys'][0]]['row'], {'infantry': 1, 'cavalry': 2, 'archer': 3}[tree]
adv = sorted((f for f in families if f['tree'] == 'advanced'), key=lambda f: by_key[f['keys'][0]]['row'])
row, slot, kinds = 0, 3, {}
for f in adv:
    troop = TROOP.get(f['stat'].split(' ')[0])
    if troop:
        kind = f['stat'].split(' ', 1)[1]
        if kind not in kinds:
            row += 1; kinds[kind] = row; slot = 3
        f['row'], f['col'] = kinds[kind], troop
    else:
        if slot >= 3:
            row += 1; slot = 0
        slot += 1
        f['row'], f['col'] = row, slot
for f in families:
    assert f.get('row') and f.get('col'), f['family']
cells = [(f['tree'] if f['tree'] not in ('infantry', 'cavalry', 'archer') else 'branches', f['row'], f['col']) for f in families]
assert len(cells) == len(set(cells)), 'two lines share a cell'
out = {
    'source': f'Kingshot client {VERSION}: technology_* (Academy) and firecrystal_technology_* (War Academy). Generated by .dsh/build-research.py.',
    'note': ("A level's value and power are that research's totals at the level. Percent values are x100. seconds is the base "
             'time, before research speed. cost follows `resources`. building is the Academy or War Academy level the level needs; '
             'after lists other researches and the level each must reach first. row orders a tree from the top; col is the column of the research there (1-3). families lists each research line with its row and col on the three-column grid of the page.'),
    'sources': {'game': {'label': f'Kingshot client {VERSION} (game files)'}},
    'resources': ORDER,
    'trees': TREES,
    'families': families,
    'techs': everything,
}
OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
print(f'{OUT.relative_to(OUT.parent.parent)}: {len(everything)} researches, {sum(len(t["levels"]) for t in everything)} levels, {OUT.stat().st_size:,} bytes')
