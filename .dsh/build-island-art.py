#!/usr/bin/env python3
"""Export small Island editor sheets from the local Kingshot 1.14.27 data cache.

Run after obtaining the offline 1.14.27 data and before build-island.py, which
reads the palette filenames. Requires Pillow and the existing UnityPy/LZ4 tools.
The first UnityFS data block is unavailable. Keep the research pack's padded
frames and water fills wherever a complete primary crop cannot be verified.
No game bundle or download is needed by the website.
"""

import argparse
from itertools import product
import json
import math
from pathlib import Path
import sys

from PIL import Image, ImageChops, ImageStat
from UnityPy.enums import BuildTarget, TextureFormat
from UnityPy.export.Texture2DConverter import parse_image_data

SITE = Path(__file__).resolve().parents[1]
WORKSPACE = SITE.parent
RESEARCH = SITE / 'docs/research/islands'
OUTPUT = SITE / 'img/island'
MODULE = SITE / 'js/island-art-data.mjs'
TILE_BUNDLE = 'atlas_garden_tile_5441821066cd0ce06b18f1a25dfe7fa9.unity3d'
CHEST_BUNDLE = 'atlas_garden_build_2_43c49bb1693013fe7fc373e22be296e4.unity3d'
EARLY_UI = 'atlas_ui_split_garden_03_b1c25bbee9b47a78e827ca7f850244ec.unity3d'
LATE_UI = 'atlas_ui_split_garden_04_e7154c9e703800ec4cc6e25d707baf24.unity3d'

# These are representative official UI icons rather than verified scene poses.
# Atlas 03's pumpkin-lit haunted house and cornucopia match the named Halloween
# candy/bat and pumpkin/corn objects in the corresponding 7110/7111 scenes.
# In atlas 04, the cactus bar, holiday cups, frostflame statue, opposing ice/fire
# blades and fishing boat are distinctive to their 7113/14/15/16/21 scenes.
# The icon names are in the missing metadata block, so we do not assign tiers.
EARLY_ICONS = {
    7110: (855, 1141, 982, 1284),
    7111: (71, 773, 190, 910),
}
LATE_ICONS = {
    7113: (19, 628, 103, 739),
    7114: (271, 553, 383, 658),
    7115: (273, 811, 381, 925),
    7116: (541, 864, 642, 981),
    7121: (532, 997, 649, 1112),
}

# Primary game_config_default_garden_build_config shares these icon/model keys
# across levels. The named, independently recovered reference sprites show the
# front design. They do not establish a turned pose, scene pivot or higher tier.
FRONT_ICONS = {
    7081: 'garden_icon_7085_01',
    7108: 'garden_icon_7108_01',
    7112: 'garden_icon_7112_01',
}


def load_json(name):
    return json.loads((RESEARCH / 'data' / name).read_text(encoding='utf-8'))


def texture(path, w, h, astc_block, fmt, unpack):
    raw = unpack(path.read_bytes())
    size = math.ceil(w / astc_block) * math.ceil(h / astc_block) * 16
    end_of_missing_data = len(raw) - len(raw.lstrip(b'\0'))
    start = len(raw) - size
    if start < 0:
        raise ValueError(f'{path.name}: unexpected ASTC payload size')
    missing_rows = max(0, math.ceil((end_of_missing_data - start) / (math.ceil(w / astc_block) * 16)))
    image = parse_image_data(raw[start:], w, h, fmt, version=(2022, 3, 62, 1), platform=BuildTarget.Android)
    return image.convert('RGBA'), h - missing_rows * astc_block


class PrimaryTiles:
    def __init__(self, image, recovered_height):
        self.image = image
        self.bytes = image.tobytes()
        self.end = recovered_height * image.width * 4

    def matching_crop(self, reference):
        """Find an intact primary crop using exact opaque ASTC pixel runs."""
        w, h = reference.size
        if w < 8:
            return None
        pixels = reference.tobytes()
        stride = w * 4
        row_order = sorted(range(h), key=lambda y: abs(y - h // 2))
        crop_positions = set()
        base = Image.new('RGBA', reference.size, '#766857')
        composited = Image.alpha_composite(base, reference).convert('RGB')
        attempts = 0
        for y in row_order:
            row = pixels[y * stride:(y + 1) * stride]
            for x in range(0, w - 7, 4):
                needle = row[x * 4:(x + 8) * 4]
                if min(needle[3::4]) < 250 or len(set(needle[::4])) < 4:
                    continue
                attempts += 1
                start = 0
                for _ in range(16):
                    at = self.bytes.find(needle, start, self.end)
                    if at < 0:
                        break
                    start = at + 1
                    if at % 4:
                        continue
                    ty, tx = divmod(at // 4, self.image.width)
                    tx -= x
                    ty -= y
                    if (tx, ty) in crop_positions or min(tx, ty) < 0 or tx + w > self.image.width or (ty + h) * self.image.width * 4 > self.end:
                        continue
                    crop_positions.add((tx, ty))
                    candidate = self.image.crop((tx, ty, tx + w, ty + h))
                    diff = ImageChops.difference(composited, Image.alpha_composite(base, candidate).convert('RGB'))
                    if max(ImageStat.Stat(diff).mean) < 0.7:
                        return candidate
                if attempts >= 12:
                    return None
        return None


def project(image, meta, ground):
    """Place the original pivot at (0, 0); project ground quads onto a cell."""
    w, h = image.size
    px, py = meta['pivotX'] * w, (1 - meta['pivotY']) * h
    unit = 2 / meta['pixelsPerUnit']  # Two output pixels per canvas world pixel.
    if ground:
        a, b, c, d = 16 * unit, -16 * unit, 8 * unit, 8 * unit
    else:
        a = d = 32 / math.sqrt(2) * unit
        b = c = 0
    bounds = [(a * (x - px) + b * (y - py), c * (x - px) + d * (y - py)) for x, y in product((0, w), (0, h))]
    left, top = [math.floor(min(col)) for col in zip(*bounds)]
    right, bottom = [math.ceil(max(col)) for col in zip(*bounds)]
    det = a * d - b * c
    affine = (d / det, -b / det, px + (d * left - b * top) / det,
              -c / det, a / det, py + (-c * left + a * top) / det)
    sprite = image.transform((right - left, bottom - top), Image.Transform.AFFINE, affine, Image.Resampling.BICUBIC)
    box = sprite.getchannel('A').getbbox()
    if not box:
        raise ValueError('Empty projected tile')
    return sprite.crop(box), (left + box[0]) / 2, (top + box[1]) / 2


def pack(rows, filename):
    # Leave two transparent pixels between source rectangles to avoid bleeding.
    width, x, y, row_height = 1024, 2, 2, 0
    positions = [None] * len(rows)
    for i in sorted(range(len(rows)), key=lambda i: -rows[i][0].height):
        im, *anchor = rows[i]
        if x + im.width + 2 > width:
            x, y, row_height = 2, y + row_height + 2, 0
        positions[i] = [x, y, im.width, im.height, *anchor]
        x += im.width + 2
        row_height = max(row_height, im.height)
    sheet = Image.new('RGBA', (width, y + row_height + 2))
    for (im, *_), (x, y, *_) in zip(rows, positions):
        sheet.paste(im, (x, y))
    sheet.save(OUTPUT / filename, 'WEBP', quality=88, method=6)
    return positions


def build_tiles(atlas, intact_height):
    primary = PrimaryTiles(atlas, intact_height)
    data = load_json('garden_road_rules.json')
    paths = {f['source_asset']: f for f in load_json('tile-atlases.json')['frames']}
    pages, families, rows, indices = {}, {}, [], {}
    recovered = 0

    def frame(name, ground):
        nonlocal recovered
        if not name:
            return -1
        if name in indices:
            return indices[name]
        s = data['sprites'][name]
        f = paths[s['asset']]
        page = f['atlas']
        if page not in pages:
            with Image.open(RESEARCH / page) as source:
                pages[page] = source.convert('RGBA')
        x, y, w, h = [f[k] for k in ('x', 'y', 'width', 'height')]
        im = pages[page].crop((x, y, x + w, y + h))
        if im.size != (s['frameWidth'], s['frameHeight']):
            raise ValueError(f'{name}: padded reference frame does not match source dimensions')
        if not name.endswith('_fill'):
            dx, dy, sw, sh = [s[k] for k in ('rasterPasteX', 'rasterPasteY', 'sourceRasterWidth', 'sourceRasterHeight')]
            if dx >= 0 and dy >= 0 and dx + sw <= w and dy + sh <= h:
                found = primary.matching_crop(im.crop((dx, dy, dx + sw, dy + sh)))
                if found is not None:
                    im = Image.new('RGBA', im.size)
                    im.paste(found, (dx, dy))
                    recovered += 1
        indices[name] = len(rows)
        rows.append(project(im, s, ground))
        return indices[name]

    for family, source in data['families'].items():
        ground = int(family) in (1, 3, 4, 5, 8, 12)
        rules = []
        for rule in source['rules']:
            fill = frame(rule.get('waterFill'), ground)
            variants = [[fill, frame(name, ground)] for name in rule['sprites'] or [None]]
            rules.append([rule['required'], rule['empty'], variants])
        families[family] = rules
    print(f'{len(rows)} tile frames in {len(families)} families, {recovered} matched to intact primary ASTC crops')
    return pack(rows, 'board-tiles.webp'), families


def load_sprite(directory, build_id):
    with Image.open(RESEARCH / 'assets' / directory / f'{build_id}.webp') as image:
        image = image.convert('RGBA')
    return image.crop(image.getchannel('A').getbbox())


def palette(image, build_id):
    image = image.copy()
    image.thumbnail((128, 128), Image.Resampling.LANCZOS)
    image.save(OUTPUT / f'{build_id}.webp', 'WEBP', quality=91, method=6)


def build_pieces(args, unpack):
    # Atlas 2 is a dependency of scene 7056. The open blue chest matches the
    # labelled 7056 sprite, including its shadow and the keyhole on the lid.
    chest_atlas, intact = texture(args.asset_root / CHEST_BUNDLE, 2048, 2048, 6, TextureFormat.ASTC_RGBA_6x6, unpack)
    if intact < 330:
        raise ValueError('Chest crop intersects missing texture rows')
    chest = chest_atlas.crop((930, 220, 1055, 330))
    chest = chest.crop(chest.getchannel('A').getbbox())
    palette(chest, 7056)
    rows, base, keys = [(chest, 0.64, 0.96)], {7056: 0}, {'garden_build_7056_01': 0}
    for build_id in (7081, 7084, 7085, 7108, 7112):
        sprite = load_sprite('tiles', build_id)
        if build_id in FRONT_ICONS:
            palette(load_sprite('icons', build_id), build_id)
            keys[FRONT_ICONS[build_id]] = len(rows)
        base[build_id] = len(rows)
        sprite.thumbnail((192, 192), Image.Resampling.LANCZOS)
        rows.append((sprite, 0.5, 0.96))
    for filename, w, crops in ((EARLY_UI, 2048, EARLY_ICONS), (LATE_UI, 1024, LATE_ICONS)):
        ui, intact = texture(args.asset_root / filename, w, 2048, 4, TextureFormat.ASTC_RGBA_4x4, unpack)
        for build_id, box in crops.items():
            if box[3] > intact:
                raise ValueError(f'{build_id}: palette crop intersects missing texture rows')
            sprite = ui.crop(box)
            palette(sprite, build_id)
            base[build_id] = len(rows)
            rows.append((sprite, 0.5, 0.96))
    frames = pack(rows, 'board-pieces.webp')
    return {k: frames[i] for k, i in base.items()}, {k: {'base': frames[i]} for k, i in keys.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--asset-root', type=Path, default=WORKSPACE / 'kingshot-downloads-1.14.27-5bzG5F/data')
    parser.add_argument('--tools', type=Path, default=WORKSPACE / 'game-of-kingshot-re/tools')
    args = parser.parse_args()
    sys.path.insert(0, str(args.tools))
    from extract_lua_bundle import read_unityfs_data

    OUTPUT.mkdir(parents=True, exist_ok=True)
    atlas, intact = texture(args.asset_root / TILE_BUNDLE, 2048, 2048, 6, TextureFormat.ASTC_RGBA_6x6, read_unityfs_data)
    tiles, families = build_tiles(atlas, intact)
    pieces, pictures = build_pieces(args, read_unityfs_data)
    neighbours = [[e['bit'], e['delta_row'], e['delta_col']] for e in load_json('road-neighbours.json')['neighbours']]
    with MODULE.open('w', encoding='utf-8', newline='\n') as out:
        out.write('// Generated by .dsh/build-island-art.py from local Kingshot 1.14.27 and the verified research frames.\n')
        for name, data in dict(tiles=tiles, neighbours=neighbours, families=families, pieces=pieces, pictures=pictures).items():
            out.write(f'export const {name} = {json.dumps(data, separators=(",", ":"))};\n')
    print(f'{len(pieces)} static board sprites, {len(EARLY_ICONS) + len(LATE_ICONS) + len(FRONT_ICONS) + 1} additions to palette art')


if __name__ == '__main__':
    main()
