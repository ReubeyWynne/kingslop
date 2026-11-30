#!/usr/bin/env python3
"""Mine public Island catalogue facts from the local Kingshot 1.14.27 client.

Requires lupa and lz4, and the sibling game-of-kingshot-re UnityFS reader.
Pass the local split_game_asset.apk and optionally matching 64-bit Lua patch
bundles or extracted directories, in application order. No captures are read.
The site generator consumes the derived JSON without any of these prerequisites.
"""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import re
import struct
import sys
from zipfile import ZipFile

from lupa.luajit21 import LuaRuntime, lua_type


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'docs/research/islands/data/kingshot-island-1.14.27.json'
UNITY_TOOLS = ROOT.parent / 'game-of-kingshot-re/tools'
BASE_MEMBER = 'assets/data/luapackage_64_74a1e4b6cf7cdd28749fc8a40e4d3db5.unity3d'
GARDEN = 'game_config_default_garden_'
SYSTEM = 'game_config_default_systemconfig_client'
DEFINE = 'game_define_moduleDefine_GardenDefine'
LOCALE = ('game_languages_local_en', 'game_languages_ext_local_en')
BUFF_CONFIG = 'game_config_default_buff_config'
ALLOWED = re.compile(rb'game_(?:config_default_(?:garden_(?:build_config|build_upgrade|build_\d{4}|building_block|config|item|layout(?:_890[0-4])?|scene_(?:config|851[12])|shop|tree)|buff_config|systemconfig_client)|define_moduleDefine_GardenDefine|languages_(?:ext_)?local_en)')

CONFIG_FIELDS = ('name', 'width', 'height', 'build_limit', 'effect_limit', 'build_type',
                 'build_class', 'build_qulity', 'enable_direct', 'enable_gap', 'enable_pass',
                 'enable_build', 'enable_next', 'enable_shard', 'is_codex', 'is_preview',
                 'show_start_day', 'show_start_day_ru', 'tile_type', 'tile_group', 'tile_links',
                 'coordinate_offset', 'coordinate_offset02')
LEVEL_FIELDS = ('level', 'prosper', 'model', 'garden_icon', 'garden_pic', 'add_attr',
                'link_points', 'upgrade_cost', 'upgrade_reward', 'synthesis_cost',
                'build_store_limit', 'build_max_weights', 'npc_chop_speed',
                'npc_max_weights', 'npc_num', 'res', 'preCond', 'power', 'award')
SHOP_FIELDS = ('id', 'type', 'frequency', 'selling_price', 'recycling_price',
               'is_limit', 'is_exhibit', 'is_max_lv', 'unlock_lv', 'unlock_time')


def assets(data):
    """Select length-framed LuaJIT TextAssets, not references to their names."""
    for match in ALLOWED.finditer(data):
        start, end = match.span()
        if start < 4 or struct.unpack_from('<I', data, start - 4)[0] != end - start:
            continue
        size_at = (end + 3) & ~3
        code_at = size_at + 4
        if data[code_at:code_at + 4] != b'\x1bLJ\x02':
            continue
        size, = struct.unpack_from('<I', data, size_at)
        if not 8 <= size <= len(data) - code_at:
            raise ValueError(f'Truncated Lua asset {match[0]!r}')
        yield match[0].decode('ascii'), data[code_at:code_at + size]


def tables(apk_path, patch_paths, unpack):
    with ZipFile(apk_path) as apk:
        chunks = dict(assets(unpack(apk.read(BASE_MEMBER))))
    overrides = []
    for path in patch_paths:
        if path.is_dir():
            patch = {p.stem: p.read_bytes() for p in path.glob('*.luac')
                     if ALLOWED.fullmatch(p.stem.encode('ascii'))}
        else:
            patch = dict(assets(unpack(path.read_bytes())))
        if patch:
            overrides.append({'name': path.name, 'tables': sorted(patch)})
            chunks.update(patch)
    return chunks, overrides


def plain(value):
    if lua_type(value) != 'table':
        return value
    entries = dict(value.items())
    if set(entries) == set(range(1, len(entries) + 1)):
        return [plain(entries[key]) for key in range(1, len(entries) + 1)]
    return {key: plain(entries[key]) for key in sorted(entries)}


def fields(row, names):
    # Table proxies expose default values through indexing, not iteration.
    return {key: plain(value) for key in names if (value := row[key]) is not None}


def ordered(table):
    return sorted(table.items())


def mine(chunks, overrides):
    lua = LuaRuntime(register_eval=False, register_builtins=False)
    load = lua.eval('''function(code, config)
        local f = assert(loadstring(code))
        setfenv(f, {setmetatable=setmetatable, getmetatable=getmetatable,
            rawget=rawget, rawset=rawset, next=next, pairs=pairs, ipairs=ipairs,
            type=type, tostring=tostring, error=error, table=table, math=math,
            string=string, GConfig={systemconfig_client=config}, me={},
            Color=function() return {} end})
        return f()
    end''')
    read = lambda name: load(chunks[GARDEN + name])
    names = dict(load(chunks[LOCALE[0]]).items())
    if LOCALE[1] in chunks:
        names.update(load(chunks[LOCALE[1]]).items())

    system = load(chunks[SYSTEM])
    define = load(chunks[DEFINE], system)
    layout_meta = {key: fields(row, ('decoration_name', 'decoration_pic',
                                     'decoration_icon', 'is_default'))
                   for key, row in ordered(read('layout'))}
    layouts = {key: [[row['x'], row['y'], row['bid'], row['dir']]
                     for _, row in ordered(read(f'layout_{key}'))] for key in layout_meta}
    x, y, _, _ = zip(*(row for layout in layouts.values() for row in layout))
    if (min(x), max(x)) != (min(y), max(y)):
        raise ValueError('Expected equal template bounds on both axes')
    grid = {'origin': min(x), 'size': max(x) - min(x) + 1,
            'clientGrid': [define['GRID_COL_COUNT'], define['GRID_ROW_COUNT']],
            'mapStart': [define['MAP_START_X'], define['MAP_START_Z']],
            'mapEnd': [define['MAP_END_X'], define['MAP_END_Z']]}

    upgrades = defaultdict(list)
    for _, row in ordered(read('build_upgrade')):
        upgrades[row['bid']].append(fields(row, LEVEL_FIELDS))
    pieces = []
    for key, row in ordered(read('build_config')):
        piece = {'id': key, **fields(row, CONFIG_FIELDS)}
        piece['name'] = names[piece['name']]
        levels = upgrades[key] if row['garden_build_upgrade_configure'] else [
            fields(level, LEVEL_FIELDS) for _, level in ordered(read(f'build_{key}'))]
        piece['levels'] = sorted(levels, key=lambda level: level['level'])
        pieces.append(piece)

    # The native tree and fog masks are not part of these public Lua tables.
    terrain = {'config': fields(read('config')[1], ('tree_lattice', 'block_value',
                                                  'wood_value', 'block_group_min_value')),
               'treeLevels': [fields(row, ('tree_lv', 'tree_life'))
                              for _, row in ordered(read('tree'))],
               'tileTypes': plain(define['TileType']),
               'tilePaths': plain(define['TilePaths'])}
    items = [{'id': key, 'name': names[row['name']], **fields(row, ('icon', 'quality', 'index_dress', 'shard_value'))}
             for key, row in ordered(read('item'))]
    scenes = []
    for key, row in ordered(read('scene_config')):
        scene = {'id': key, 'name': names[row['name']], **fields(row, ('icon', 'prefab', 'map_index', 'is_default'))}
        if GARDEN + f'scene_{key}' in chunks:
            scene['levels'] = [fields(level, ('level', 'prosper', 'prefab', 'synthesis_cost',
                                             'upgrade_cost', 'cost_time', 'add_attr'))
                               for _, level in ordered(read(f'scene_{key}'))]
        scenes.append(scene)
    buff_ids = {level['add_attr'][i] for row in pieces + scenes for level in row.get('levels', [])
                for i in range(0, len(level.get('add_attr', [])), 2)}
    buff_config = load(chunks[BUFF_CONFIG])
    attributes = {key: {'name': names[buff_config[key]['attr_type_desc']],
                        'valueType': buff_config[key]['value_type']} for key in sorted(buff_ids)}
    return {'version': '1.14.27', 'source': {'member': BASE_MEMBER, 'patches': overrides},
            'grid': grid, 'terrain': terrain, 'pieces': pieces, 'items': items,
            'layoutMeta': layout_meta,
            'shop': [{'key': key, **fields(row, SHOP_FIELDS)} for key, row in ordered(read('shop'))],
            'scenes': scenes, 'blocks': [fields(row, ('bid', 'level', 'model', 'direction',
                                                      'block_offsets', 'effect_offset'))
                                       for _, row in ordered(read('building_block'))],
            'layouts': layouts, 'attributes': attributes}


def encode(data):
    """One JSON line per catalogue piece, with each layout packed into one line."""
    def compact(value):
        return json.dumps(value, ensure_ascii=False, separators=(',', ':'))

    encoded = []
    for key, value in data.items():
        if key == 'pieces':
            text = '[\n    ' + ',\n    '.join(map(compact, value)) + '\n  ]'
        elif key == 'layouts':
            text = '{\n    ' + ',\n    '.join(f'{compact(str(k))}: {compact(v)}' for k, v in value.items()) + '\n  }'
        else:
            text = compact(value)
        encoded.append(f'  {compact(key)}: {text}')
    return '{\n' + ',\n'.join(encoded) + '\n}\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('apk', type=Path, help='Local split_game_asset.apk for Kingshot 1.14.27')
    parser.add_argument('--patch', type=Path, action='append', default=[], help='Local 64-bit patch bundle or extracted Lua directory; repeat in application order')
    parser.add_argument('--unity-tools', type=Path, default=UNITY_TOOLS, help='Directory containing extract_lua_bundle.py')
    args = parser.parse_args()
    sys.path.insert(0, str(args.unity_tools))
    from extract_lua_bundle import read_unityfs_data

    data = mine(*tables(args.apk, args.patch, read_unityfs_data))
    OUTPUT.write_text(encode(data), encoding='utf-8', newline='\n')
    print(f"Wrote {OUTPUT.relative_to(ROOT)}: {len(data['pieces'])} pieces, "
          f"{sum(len(rows) for rows in data['layouts'].values()):,} template placements")


if __name__ == '__main__':
    main()
