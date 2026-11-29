#!/usr/bin/env python3
"""Build the small screenshot import manifest from the local Kingshot 1.14.27 extraction."""

import json
import re
import struct
import sys
from pathlib import Path
from zipfile import ZipFile

from lupa.luajit21 import LuaRuntime
from PIL import Image
from UnityPy.enums import BuildTarget, TextureFormat
from UnityPy.export.Texture2DConverter import parse_image_data

ROOT = Path(__file__).resolve().parents[1]
RE = ROOT.parent / 'game-of-kingshot-re'
DOWNLOADS = ROOT.parent / 'kingshot-downloads-1.14.27-5bzG5F'
APK = ROOT.parent / 'kingshot-install' / 'split_game_asset.apk'
CATALOG = Path('img/screen-import/catalog')

UI = {
    'overview': 'bag_ui_17', 'in-stock': 'slg_wild_ui_118',
    'backpack': 'bag_ui_10', 'other': 'bag_ui_05', 'speedups': 'bag_ui_03',
    'pet-list': 'pet_adventure_ui_36', 'battle-details': 'slg_mail_ui_028',
    'bonus-overview': 'alliance_territory_ui_3',
    'bread': 'resource_name_102', 'wood': 'resource_name_103',
    'stone': 'resource_name_104', 'iron': 'resource_name_105',
    'speedup-general': 'bag_ui_27', 'speedup-training': 'common_speedup_title_02',
    'speedup-construction': 'common_speedup_title_01', 'speedup-research': 'common_speedup_title_04',
    'speedup-learning': 'common_speedup_title_05', 'speedup-healing': 'common_speedup_title_03',
    'pet-adventure': 'pet_adventure_btn_1', 'governor-profile': 'lord_ui_01',
    'troop-inf': 'soldier_type_01', 'troop-cav': 'soldier_type_02', 'troop-arc': 'soldier_type_03',
    'troop-squads': 'builddes_ui_117',
    'stat-attack': 'hero_ui_06', 'stat-defense': 'hero_ui_07',
    'stat-lethality': 'common_ui_41', 'stat-health': 'hero_ui_08',
    **{f'ov-{troop}-{stat}': f'attr_type_desc_{10101 + t * 4 + s}'
       for t, troop in enumerate(('inf', 'cav', 'arc', 'squads'))
       for s, stat in enumerate(('attack', 'defense', 'lethality', 'health'))},
}

ADAPTER_KEYS = {
    'overview-resources': 'overview', 'overview-stock': 'in-stock',
    'overview-speedups': 'speedups', 'backpack-items': 'backpack',
    'backpack-other': 'other', 'battle-report': 'battle-details',
}

# Only units shown in overview-speedups.items.json. Keep the complete unit
# affix, including punctuation, and remove just the numeric placeholder.
UNITS = {
    'duration-day': ('bag_ui_09', '%{codition}'),
    'duration-hour': ('bag_ui_08', '%{codition}'),
    'duration-minute': ('bag_ui_07', '%{codition}'),
    'level': ('field_search_ui_02', '%{lv}'),
}

ITEMS = {
    'truegold': (100081, 'kingshot/truegold.png'),
    'tempered-truegold': (100082, 'items/tempered-truegold.webp'),
    'truegold-dust': (100083, 'items/truegold-dust.webp'),
    'forgehammer': (500240, 'hero-gear/forgehammer.webp'),
    'mithril': (500235, 'hero-gear/mithril.webp'),
    'masters-manuscript': (570300, 'items/masters-manuscript.webp'),
    'common-taming-mark': (600046, 'items/taming-mark-common.webp'),
    'advanced-taming-mark': (600047, 'items/taming-mark-advanced.webp'),
}

FALLBACKS = {
    **{key: f'items/{key}.webp' for key in ('bread', 'wood', 'stone', 'iron')},
    'mythic-hero-shard': 'items/shard-mythic.webp',
    'epic-hero-shard': 'items/shard-epic.webp',
    'rare-hero-shard': 'items/shard-rare.webp',
    'speedup-general': 'items/general-speedup.webp',
    'speedup-training': 'kingshot/training-speedup.png',
    'speedup-construction': 'kingshot/construction-speedup.png',
    'speedup-research': 'kingshot/research-speedup.png',
    'speedup-learning': 'items/learning-speedup.webp',
    'speedup-healing': 'items/healing-speedup.svg',
}

ATLAS_G2 = 'atlas_ui_icon_g2_2d54c27f9b8bfed1c6aa0a5f3ef8cb6b.unity3d'
ATLAS_G4 = 'atlas_ui_icon_g4_1a85dcc950068f6d81b1d8a0d8ec220a.unity3d'
# Exact item config IDs and visually confirmed cell centres in the 1/2-scale
# atlas. The S-number is on the blue chest image itself, not a tile overlay.
CHESTS = (
    (501004, ATLAS_G2, 296, 396), (501005, ATLAS_G2, 164, 330),
    (501010, ATLAS_G2, 692, 928), (501013, ATLAS_G2, 98, 330),
    (501015, ATLAS_G2, 626, 330), (501017, ATLAS_G4, 427, 729),
    (501019, ATLAS_G4, 427, 333), (501021, ATLAS_G4, 31, 661),
    (501023, ATLAS_G4, 890, 860),
)


def game_tables(unpack):
    """Read only named, length-framed Lua assets from the local APK."""
    with ZipFile(APK) as apk:
        member, = (name for name in apk.namelist() if name.startswith('assets/data/luapackage_64_'))
        data = unpack(apk.read(member))
    lua = LuaRuntime()
    pattern = rb'game_(?:languages_local_[a-z_]+|config_default_(?:item|pet)_config)'
    tables = {}
    for match in re.finditer(pattern, data):
        start = (match.end() + 3) // 4 * 4 + 4
        if data[start:start + 4] != b'\x1bLJ\x02':
            continue
        name = match[0]
        if struct.unpack_from('<I', data, match.start() - 4)[0] != len(name):
            continue
        length = struct.unpack_from('<I', data, start - 4)[0]
        tables[name.decode()] = lua.execute(data[start:start + length])
    return tables


def fixture_refs(adapter):
    # Retain the original Chromium signatures exactly. PIL resizing a screenshot
    # or sampling a loose sprite would give different RGB means at tile edges.
    source = (ROOT / 'js/import-adapters' / f'{adapter}.js').read_text(encoding='utf-8')
    pattern = r"\{ id: '([a-z0-9-]+)', label: (['\"])(.*?)\2, sig: '([0-9a-f]{240})' \}"
    refs = [{'id': key, 'label': label, 'sig': sig} for key, _, label, sig in re.findall(pattern, source)]
    if not refs:
        raise ValueError(f'No screenshot fixture signatures in {adapter}')
    return refs


def export_chests(unpack, ids, config, assets, keys):
    atlases = {}
    for generation, (game_id, bundle, x, y) in enumerate(CHESTS, 1):
        key = f'hero-widget-chest-gen{generation}'
        english = ids[str(game_id)]['name']
        expected = 'Custom Hero Widget Chest' if generation == 1 else f'Gen {generation} Custom Hero Widget Chest'
        if english != expected or config[game_id]['icon'] != f'item_icon_{game_id}':
            raise ValueError(f'Unexpected game configuration for {key}: {english}')
        keys[key] = config[game_id]['name']
        if bundle not in atlases:
            data = unpack((DOWNLOADS / 'data' / bundle).read_bytes())
            size = 2048
            # Both packed textures are single 2048² ASTC 4×4 levels in .resS.
            # The suffix starts after the skipped scrambled metadata block.
            if len(data) <= size * size + 131072 or b'2048x2048-ASTC 4x4' not in data[:-size * size]:
                raise ValueError(f'Unexpected texture layout in {bundle}')
            atlases[bundle] = parse_image_data(data[-size * size:], size, size, TextureFormat.ASTC_RGBA_4x4,
                                               version=(2022, 3, 62, 1), platform=BuildTarget.Android)
        icon = atlases[bundle].crop(tuple(2 * n for n in (x - 27, y - 26, x + 27, y + 26)))
        # Ignore the faint ASTC alpha fringe when locating the icon's bounds.
        alpha = icon.getchannel('A')
        bounds = alpha.point(lambda v: 255 if v > 8 else 0).getbbox()
        if not bounds:
            raise ValueError(f'Empty atlas cell for {key}')
        icon = icon.crop(bounds)
        icon.thumbnail((96, 96), Image.Resampling.LANCZOS)
        filename = CATALOG / f'{key}.webp'
        icon.save(ROOT / filename, quality=88, method=6)
        assets[key] = filename.as_posix()

def resource_templates(assets):
    # Compare opaque pixels so white and beige in-game tile frames both work.
    keys = ('bread', 'wood', 'stone', 'iron')
    return {key: Image.open(ROOT / assets[key]).convert('RGBA')
            .resize((16, 16), Image.Resampling.LANCZOS).tobytes().hex() for key in keys}



def main():
    sys.path.insert(0, str(RE / 'tools'))
    from extract_lua_bundle import read_unityfs_data

    ids = json.loads((RE / 'data/ids_en.json').read_text(encoding='utf-8'))
    tables = game_tables(read_unityfs_data)
    english = tables['game_languages_local_en']
    locales = []
    for name, table in sorted(tables.items()):
        # This APK labels an unrelated Polish string table as Vietnamese.
        if name == 'game_languages_local_vi':
            continue
        if name.startswith('game_languages_local_'):
            patch = DOWNLOADS / 'luapatch_64' / f'{name.replace("_local_", "_ext_local_")}.luac'
            override = LuaRuntime().execute(patch.read_bytes()) if patch.is_file() else None
            locales.append((table, override))

    assets = {key: f'img/{path}' for key, path in FALLBACKS.items()}
    keys = dict(UI)
    config = tables['game_config_default_item_config']
    for key, (game_id, path) in ITEMS.items():
        locale_key = config[game_id]['name']
        if english[locale_key] != ids['items'][str(game_id)]['name']:
            raise ValueError(f'English item export disagrees with the game config for {key}')
        keys[key] = locale_key
        assets[key] = f'img/{path}'

    pets = json.loads((ROOT / '_data/pets.json').read_text(encoding='utf-8'))['pets']
    pet_ids = {entry['name']: int(game_id) for game_id, entry in ids['pets'].items() if entry['name']}
    for pet in pets:
        key = pet['id']
        game_id = pet_ids.get(pet['name'])
        if game_id is None:
            continue
        row = tables['game_config_default_pet_config'][game_id]
        if row is None or english[row['pet_name']] != pet['name']:
            continue
        keys[key] = row['pet_name']
        assets[key] = f'img/pets/{key}.webp'

    (ROOT / CATALOG).mkdir(parents=True, exist_ok=True)
    export_chests(read_unityfs_data, ids['items'], config, assets, keys)
    for key, path in assets.items():
        if not (ROOT / path).is_file():
            raise FileNotFoundError(f'{key}: {path}')

    def game_labels(locale_key, placeholder=None):
        values = [english[locale_key]]
        for base, override in locales:
            values.append((override[locale_key] if override is not None else None) or base[locale_key])
        if placeholder:
            values = [value.replace(placeholder, '').strip() for value in values
                      if isinstance(value, str) and placeholder in value]
        return list(dict.fromkeys(value for value in values if isinstance(value, str) and value.strip()))

    labels = {key: game_labels(locale_key) for key, locale_key in keys.items()}
    labels.update({key: game_labels(*source) for key, source in UNITS.items()})
    labels.update({alias: labels[key] for alias, key in ADAPTER_KEYS.items()})
    manifest = {'version': 1, 'assets': assets,
                'refs': {'backpack': fixture_refs('backpack'), 'pets': fixture_refs('pets')},
                'resourceIcons': resource_templates(assets),
                'labels': labels}
    (ROOT / 'js/import-art.json').write_bytes((json.dumps(manifest, ensure_ascii=False, sort_keys=True,
                                                        separators=(',', ':')) + '\n').encode('utf-8'))
    print(f'Import art: {len(assets)} asset keys, {sum(map(len, manifest["refs"].values()))} fixture signatures, '
          f'{len(labels)} label keys across {len(locales)} locale tables')


if __name__ == '__main__':
    main()
