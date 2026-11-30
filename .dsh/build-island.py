"""Build the Island catalogue, presets and buffs from the checked-in research tables.

Run with --check to compare the generated outputs without writing.
The catalogue records which palette icons exist. This generator never writes art.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RESEARCH = ROOT / "docs" / "research" / "islands"
DATA = RESEARCH / "data"
PRIMARY = DATA / "kingshot-island-1.14.27.json"
PALETTE = ROOT / "img" / "island"
EXAMPLES = {  # layout id -> (name, what it looks like)
    "kingshot-8900": ("The default", "the Fountain on a grid of paths"),
    "kingshot-8901": ("Garden maze", "sun hedges and winding paths"),
    "kingshot-8902": ("Ponds and paving", "lily ponds and a paved square"),
    "kingshot-8903": ("Hedged lakes", "open water and few trees"),
    "kingshot-8904": ("Water garden", "pools edged in hedge"),
}


class Plan:
    """A small drawing kit for authored presets: surfaces under, pieces over, no overlaps."""

    def __init__(self, sizes, limits, n=60):
        self.n, self.sizes, self.limits = n, sizes, limits
        self.used = {}
        self.occ = [[False] * n for _ in range(n)]
        self.pieces, self.surfaces = [], {}
        self.put("build_7000", 27, 27)  # the Fountain sits in the middle of every island

    def inside(self, r, c):
        return 0 <= r < self.n and 0 <= c < self.n

    def free(self, slug, r, c):
        w, h = self.sizes[slug]
        return all(self.inside(y, x) and not self.occ[y][x] for y in range(r, r + h) for x in range(c, c + w))

    def room(self, slug):
        return (self.limits[slug] or 10 ** 9) - self.used.get(slug, 0)

    def put(self, slug, r, c):
        if self.room(slug) <= 0 or not self.free(slug, r, c):
            return False
        self.used[slug] = self.used.get(slug, 0) + 1
        w, h = self.sizes[slug]
        for y in range(r, r + h):
            for x in range(c, c + w):
                self.occ[y][x] = True
        self.pieces.append([r * self.n + c, slug])
        return True

    def first(self, slugs, r, c):
        """Puts the first of `slugs` that the island still has room for and that fits."""
        return next((s for s in slugs if self.put(s, r, c)), None)

    def ground(self, slug, cells):
        cells = [(r, c) for r, c in cells if self.inside(r, c) and self.surfaces.get(r * self.n + c) != slug]
        if len(cells) > self.room(slug):
            raise ValueError(f"{slug}: {len(cells)} more cells than the limit of {self.limits[slug]} allows")
        for r, c in cells:
            was = self.surfaces.get(r * self.n + c)
            if was:
                self.used[was] -= 1
            self.surfaces[r * self.n + c] = slug
            self.used[slug] = self.used.get(slug, 0) + 1

    def bare(self, cells):
        """Takes surfaces back off, leaving the sand."""
        for r, c in cells:
            was = self.surfaces.pop(r * self.n + c, None)
            if was:
                self.used[was] -= 1

    def done(self):
        return sorted(self.pieces), sorted(self.surfaces.items())


def rect(r0, c0, r1, c1):
    return [(r, c) for r in range(r0, r1 + 1) for c in range(c0, c1 + 1)]


def route(points, width=2):
    """Cells along axis-aligned legs between waypoints, `width` cells wide."""
    cells = set()
    for (r0, c0), (r1, c1) in zip(points, points[1:]):
        for r in range(min(r0, r1), max(r0, r1) + width):
            for c in range(min(c0, c1), max(c0, c1) + width):
                cells.add((r, c))
    return cells


def edge(cells):
    """The ring of cells touching `cells` from outside."""
    ring = set()
    for r, c in cells:
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                if (r + dr, c + dc) not in cells:
                    ring.add((r + dr, c + dc))
    return ring


def walkways(plan, slug, square="paved_road"):
    """A two-cell path grid between the nine 20-cell blocks, with a paved square round the Fountain."""
    for a in (19, 39):
        plan.ground(slug, rect(a, 0, a + 1, 59) + rect(0, a, 59, a + 1))
    plan.ground(square, edge(set(rect(27, 27, 31, 31))) | edge(edge(set(rect(27, 27, 31, 31)))))


HEDGES = ["lush_elegy", "song_of_the_sun", "purple_fantasy"]
TREES = ["tree_fir", "tree_pine", "tree_pair", "tree_round", "tree_bush"]


FOUNTAIN = set(rect(27, 27, 31, 31))


def lawn(plan, r0, c0, r1, c1, hedge=None, gates=()):
    """A meadow pad on the sand. With `hedge`, its outer cells are clipped hedge, open at `gates`."""
    cells = [(r, c) for r, c in rect(r0, c0, r1, c1) if (r, c) not in FOUNTAIN]
    plan.ground("meadow", cells)
    if hedge:
        for r, c in cells:
            if (r in (r0, r1) or c in (c0, c1)) and (r, c) not in gates:
                plan.first([hedge] + HEDGES, r, c)


def gate(r0, c0, r1, c1, side):
    """The two middle cells of one side of a rectangle: 'n', 's', 'w' or 'e'."""
    mr, mc = (r0 + r1) // 2, (c0 + c1) // 2
    return {"n": {(r0, mc), (r0, mc + 1)}, "s": {(r1, mc), (r1, mc + 1)},
            "w": {(mr, c0), (mr + 1, c0)}, "e": {(mr, c1), (mr + 1, c1)}}[side]


def blocks(lines, n=60):
    """The blocks between two-cell roads that start at each of `lines`."""
    edges = [-2] + list(lines) + [n]
    spans = [(a + 2, b - 1) for a, b in zip(edges, edges[1:]) if b - 1 >= a + 2]
    return [(r0, c0, r1, c1) for r0, r1 in spans for c0, c1 in spans]


def roads(plan, slug, lines):
    for a in lines:
        plan.ground(slug, rect(a, 0, a + 1, 59) + rect(0, a, 59, a + 1))


def plaza(plan, slug="paved_road", rings=2):
    ring = set(FOUNTAIN)
    for _ in range(rings):
        ring = ring | edge(ring)
    plan.ground(slug, ring - FOUNTAIN)
    return ring


def scatter(plan, cells, slugs, every, salt=0):
    """Plants about one of `slugs` per `every` free cells, the same way on every build."""
    for r, c in sorted(cells):
        if (r * 73856093 ^ c * 19349663 ^ (salt + 1) * 83492791) % every == 0:
            plan.first(slugs[(r + c + salt) % len(slugs):] + slugs, r, c)


def crazy_golf(sizes, limits):
    """Beach crazy golf: green carpets with hedge walls on open sand, sand traps and water."""
    plan = Plan(sizes, limits)
    roads(plan, "garden_path", (19, 39))
    plaza(plan)
    holes = [  # block, waypoints inside it, the obstacle, sand traps, water
        ((0, 0), [(3, 3), (3, 13), (13, 13)], ("build_7008", 1, 6), [(4, 9), (5, 9)], [(9, 15), (10, 15)]),          # the windmill
        ((0, 20), [(3, 3), (3, 8), (13, 8), (13, 13)], ("build_7032", 7, 8), [(9, 9)], [(5, 12), (6, 12)]),            # over the slide
        ((0, 40), [(3, 3), (13, 3), (13, 13), (3, 13)], ("build_7096", 7, 13), [(13, 8)], [(7, 7), (7, 8), (8, 7), (8, 8)]),  # loop the loop
        ((20, 0), [(3, 13), (3, 3), (13, 3)], ("build_7012", 2, 7), [(9, 4)], [(9, 9), (9, 10), (10, 9)]),              # past the fossils
        ((20, 40), [(3, 3), (3, 13), (8, 13), (8, 3), (13, 3), (13, 13)], ("build_7044", 9, 8), [(14, 7)], []),         # the long snake
        ((40, 0), [(13, 3), (3, 3), (3, 13)], ("build_7101", 7, 1), [(4, 8)], [(9, 9), (10, 9), (9, 10)]),              # the dinosaur fort
        ((40, 20), [(3, 3), (13, 3), (13, 8), (3, 8), (3, 13)], ("build_7013", 7, 7), [(14, 5)], [(10, 12)]),           # round the icicle
        ((40, 40), [(3, 3), (13, 13)], ("build_7102", 5, 5), [(4, 10), (5, 10)], [(11, 3), (12, 3)]),                     # the ball trainer
    ]
    for hole, ((br, bc), points, (obstacle, orr, occ_), traps, water) in enumerate(holes):
        legs = []
        for (r0, c0), (r1, c1) in zip(points, points[1:]):
            legs.append((r0, c0))
            if r0 != r1 and c0 != c1:
                legs.append((r1, c0))  # a diagonal becomes a dog-leg
        legs.append(points[-1])
        carpet = {(br + r, bc + c) for r, c in route(legs, 3)}
        sand = {(br + r, bc + c) for r, c in traps}
        plan.ground("meadow", carpet - sand)  # a trap is the bare sand showing through
        plan.ground("paved_road", rect(br + legs[0][0], bc + legs[0][1], br + legs[0][0] + 1, bc + legs[0][1] + 1))  # the tee
        plan.ground("pond", [(br + r, bc + c) for r, c in water])
        plan.put(obstacle, br + orr, bc + occ_)
        end = legs[-1]
        plan.first(["build_7039", "streetlight"], br + end[0] + 1, bc + end[1] + 1)  # the pin: five banners, then lamps
        hedge = HEDGES[hole % 3]
        for r, c in sorted(edge(carpet)):
            if br <= r < br + 19 and bc <= c < bc + 19 and (r, c) not in sand:
                plan.first([hedge] + HEDGES, r, c)
        # A few palms' worth of shade on the sand round each course.
        open_sand = [(r, c) for r, c in rect(br, bc, br + 18, bc + 18) if (r, c) not in carpet and not edge(carpet) >= {(r, c)}]
        scatter(plan, open_sand, ["tree_round", "tree_bush", "tree_pair"], 9, hole)
    # The clubhouse: lawns round the Fountain plaza.
    for r0, c0, r1, c1, side in [(21, 21, 25, 37, "s"), (33, 21, 37, 37, "n"), (26, 21, 32, 25, "e"), (26, 33, 32, 37, "w")]:
        lawn(plan, r0, c0, r1, c1, "lush_elegy", gate(r0, c0, r1, c1, side))
    for slug, r, c in [("build_7005", 22, 22), ("build_7021", 22, 34), ("build_7009", 34, 22), ("build_7031", 34, 34),
                       ("build_7030", 22, 28), ("build_7048", 23, 32), ("build_7049", 35, 29), ("build_7043", 35, 31)]:
        plan.put(slug, r, c)
    return plan.done()


def village(sizes, limits):
    """A seaside village: paved streets, hedged gardens with one house each, a canal and quay."""
    plan = Plan(sizes, limits)
    lines = (9, 19, 39, 49)
    roads(plan, "paved_road", lines)
    plaza(plan, "paved_road", 3)
    plan.ground("pond", rect(0, 0, 1, 59))  # the canal along the north shore
    quay = ["build_7036", "build_7028", "build_7022", "build_7107", "build_7006"]
    houses = ["build_7019", "build_7059", "build_7018", "build_7020", "build_7015", "build_7016", "build_7005", "build_7021",
              "build_7009", "build_7017", "build_7007", "build_7010", "build_7095", "build_7094", "build_7092", "build_7082"]
    small = ["build_7035", "build_7034", "build_7033", "build_7024", "build_7031", "build_7001", "build_7029", "build_7027"]
    k = 0
    for r0, c0, r1, c1 in blocks(lines):
        if r0 <= 31 and r1 >= 27 and c0 <= 31 and c1 >= 27:
            continue  # the market square is the plaza
        if r0 == 0:
            # The quay: open sand by the water, boats and huts.
            plan.first(quay[k % len(quay):] + quay, 3, c0 + max(0, (c1 - c0 - 3) // 2))
            k += 1
            continue
        side = "n" if r0 > 31 else "s"
        lawn(plan, r0 + 1, c0 + 1, r1 - 1, c1 - 1, HEDGES[(r0 + c0) % 3], gate(r0 + 1, c0 + 1, r1 - 1, c1 - 1, side))
        h, w = r1 - r0 - 3, c1 - c0 - 3
        if h >= 3 and w >= 3:
            plan.first(houses[k % len(houses):] + houses, r0 + 2 + (h - 3) // 2, c0 + 2 + (w - 3) // 2)
            if h >= 7 or w >= 7:
                for dr, dc in ((0, 0), (0, w - 2), (h - 2, 0), (h - 2, w - 2)):
                    plan.first(small[(k + dr + dc) % len(small):] + small, r0 + 2 + dr, c0 + 2 + dc)
            k += 1
        scatter(plan, rect(r0 + 2, c0 + 2, r1 - 2, c1 - 2), ["tree_round", "tree_fir"], 5, k)
    # Market stalls round the square.
    for slug, r, c in [("build_7014", 21, 21), ("build_7041", 26, 26), ("build_7042", 26, 32), ("build_7050", 32, 26),
                       ("build_7043", 32, 32), ("build_7034", 33, 21), ("build_7033", 21, 33)]:
        plan.put(slug, r, c)
    return plan.done()


def woods(sizes, limits):
    """Deep woods: a meadow forest floor, a sandy-shored lake, a trail and cabins in the glades."""
    plan = Plan(sizes, limits)
    lake = [(r, c) for r, c in rect(34, 30, 50, 46) if ((r - 42) / 7) ** 2 + ((c - 38) / 7.5) ** 2 <= 1]
    shore = [(r, c) for r, c in rect(32, 28, 52, 48) if ((r - 42) / 9) ** 2 + ((c - 38) / 9.5) ** 2 <= 1]
    plan.ground("meadow", [cell for cell in rect(0, 0, 59, 59) if cell not in set(shore)])
    plan.ground("pond", lake)  # the beach round the lake is the sand left bare
    trail = route([(6, 6), (6, 50), (24, 50), (24, 10), (52, 10), (52, 24)], 1) | route([(24, 29), (31, 29)], 1)
    plan.ground("garden_path", trail)
    plaza(plan, "garden_path", 1)
    glades = [(10, 14, 6), (12, 40, 5), (40, 14, 6), (18, 28, 4)]
    clear = set()
    for cr, cc, rad in glades:
        clear |= {(r, c) for r, c in rect(cr - rad, cc - rad, cr + rad, cc + rad) if (r - cr) ** 2 + (c - cc) ** 2 <= rad * rad}
    for slug, r, c in [("build_7016", 9, 13), ("build_7046", 13, 12), ("build_7047", 12, 16), ("build_7048", 13, 16),
                       ("build_7023", 11, 39), ("build_7010", 39, 13), ("build_7046", 43, 13), ("build_7047", 42, 17),
                       ("build_7028", 39, 47), ("build_7098", 49, 44), ("build_7091", 17, 27), ("build_7045", 41, 11),
                       ("build_7036", 46, 35)]:
        plan.put(slug, r, c)
    taken = set(plan.surfaces)
    for r in range(60):
        for c in range(60):
            if (r, c) in clear or (r * 60 + c in taken and plan.surfaces[r * 60 + c] != "meadow"):
                continue
            if (r, c) in FOUNTAIN or any(abs(r - 29) <= 4 and abs(c - 29) <= 4 for _ in [0]):
                continue
            if (r * 73856093 ^ c * 19349663) % 100 < 58:
                plan.first(TREES[(r * 7 + c * 3) % 5:] + TREES, r, c)
    return plan.done()


def royal(sizes, limits):
    """Royal gardens: hedged lawn parterres round reflecting pools, statues, and sand allées."""
    plan = Plan(sizes, limits)
    lines = (14, 44)
    roads(plan, "paved_road", lines)
    plaza(plan, "paved_road", 3)
    statues = ["build_7090", "build_7105", "build_7091", "build_7104", "build_7080", "build_7093", "build_7017", "build_7064"]
    for i, (r0, c0, r1, c1) in enumerate(blocks(lines)):
        if r0 <= 31 and r1 >= 27 and c0 <= 31 and c1 >= 27:
            # The middle block: four lawns round the Fountain's square, cut by sand allées.
            for q0, p0, q1, p1 in [(r0 + 1, c0 + 1, 24, 24), (r0 + 1, 34, 24, c1 - 1), (34, c0 + 1, r1 - 1, 24), (34, 34, r1 - 1, c1 - 1)]:
                lawn(plan, q0, p0, q1, p1, "purple_fantasy")
                plan.ground("pond", rect((q0 + q1) // 2 - 1, (p0 + p1) // 2 - 1, (q0 + q1) // 2, (p0 + p1) // 2))
                for r, c in ((q0 + 2, p0 + 2), (q0 + 2, p1 - 2), (q1 - 2, p0 + 2), (q1 - 2, p1 - 2)):
                    plan.first(["tree_round"], r, c)
            continue
        # A parterre: an outer hedge, a sand walk, then four lawns round a statue and a pool.
        lawn(plan, r0 + 1, c0 + 1, r1 - 1, c1 - 1, "song_of_the_sun", gate(r0 + 1, c0 + 1, r1 - 1, c1 - 1, "n" if r0 > 30 else "s"))
        mr, mc = (r0 + r1) // 2, (c0 + c1) // 2
        plan.bare([(r, c) for r, c in rect(r0 + 2, c0 + 2, r1 - 2, c1 - 2) if abs(r - mr) <= 1 or abs(c - mc) <= 1])  # sand walks
        plan.ground("pond", rect(mr - 3, mc - 3, mr - 3, mc + 3) + rect(mr + 3, mc - 3, mr + 3, mc + 3))
        plan.put(statues[i % len(statues)], mr - 1, mc - 1) or plan.first(statues, mr - 1, mc - 1)
        for r, c in sorted(rect(r0 + 3, c0 + 3, r1 - 3, c1 - 3)):
            if abs(r - mr) > 1 and abs(c - mc) > 1 and (r - r0 + c - c0) % 4 == 0:
                plan.first(["tree_round", "build_7037", "tree_bush"], r, c)
    return plan.done()


AUTHORED = [  # slug, name, what it looks like, builder
    ("crazy-golf", "Crazy golf", "eight hedged holes on the sand, with traps, water, a windmill and a dinosaur", crazy_golf),
    ("village", "Seaside village", "hedged gardens on paved streets, a market square and a quay", village),
    ("woods", "Deep woods", "a meadow forest, cabins in the glades and a lake with a sandy shore", woods),
    ("royal", "Royal gardens", "hedged parterres round statues and pools, cut by sand walks", royal),
]


def kind(r):
    cat = r["category"]
    if cat in ("path", "water"):
        return "surface"
    if cat == "tree":
        return "tree"
    if cat in ("hedge", "fence", "accent"):
        return "hedge"
    return "building" if r["width"] * r["height"] >= 4 else "decor"


# Preserve the recipes for the four authored examples. These are the design
# budgets under which the examples were drawn, not limits on the game board.
def authored_budget(row):
    if row["category"] == "building":
        return max(1, row.get("effect_limit") or 0)
    return 0 if row["category"] == "path" else 500


LEVEL_FIELDS = {
    "level": "level", "prosper": "prosper", "model": "model", "garden_icon": "iconKey",
    "garden_pic": "pictureKey", "add_attr": "addAttr", "link_points": "linkPoints",
    "upgrade_cost": "upgradeCost", "upgrade_reward": "upgradeReward",
    "synthesis_cost": "synthesisCost",
}


def level_data(level):
    return {key: level[src] for src, key in LEVEL_FIELDS.items()
            if src in level and level[src] not in ("", [])}


def catalogue(source, legacy):
    pieces = []
    for row in source["pieces"]:
        bid = row["id"]
        prior = legacy.get(bid)
        slug = prior["slug"] if prior else f"build_{bid}"
        levels = [level_data(level) for level in row["levels"]]
        base = next((level for level in levels if level["level"] == 1), levels[0])
        width, height = row["width"], row["height"]
        # FacilityItem gets the exact variant count from each model. Where
        # turning is enabled, use the three wire values observed in captures.
        facings = [0, 1, 2] if row["enable_direct"] else [0]
        price = row.get("enable_build") or []
        # IDs 101/102/103 denote gems, bread and wood in the client resource table.
        tile_type = source["terrain"]["tileTypes"]["Road_7088"] if bid == 7088 else row["tile_type"]
        piece = {
            "slug": slug, "id": bid, "name": row["name"],
            "kind": kind(prior) if prior else "building",
            "w": width, "h": height, "swatch": (prior or {}).get("swatch") or "#888888",
            "prosper": base["prosper"], "effect": row["effect_limit"], "limit": row["build_limit"],
            "gems": price[1] if price and price[0] == 101 else 0,
            "icon": (PALETTE / f"{bid}.webp").is_file(),
            "facings": facings, "levelData": levels,
            "tileType": tile_type, "tileGroup": row["tile_group"], "tileLinks": row["tile_links"],
        }
        if row["show_start_day"] == -1:
            # GardenRead.GetClassifyBids omits these records. Existing players
            # may own them, and this is not a statement about other regions.
            piece["archived"] = True
        if width != height and 1 in facings:
            # FacilityItem.DirectFront keeps the base size for 0 and 2.
            piece["facingSizes"] = {"1": [height, width]}
        for src, key in (("coordinate_offset", "coordinateOffset"),
                         ("coordinate_offset02", "coordinateOffset02")):
            if row[src]:
                piece[key] = row[src]
        if price:
            piece["buildCost"] = price
        pieces.append(piece)
    return pieces


def buff_catalogue(source):
    # BuffDefine.AddPercent = 3; CommonDefine.DivisorPercent = 100.
    # The same client tables include flat bonuses, which do not enter this ledger.
    definitions = source["attributes"]
    attributes = {key: [row["name"]] for key, row in definitions.items() if row["valueType"] == 3}

    def effects(levels, cumulative=False):
        out, carried = {}, {}
        for level in sorted(levels, key=lambda row: row["level"]):
            raw = level.get("add_attr", [])
            assert len(raw) % 2 == 0
            active = carried if cumulative else {}
            for key, value in zip(raw[::2], raw[1::2]):
                if str(key) in attributes:
                    active[key] = active.get(key, 0) + value
            out[level["level"]] = [item for pair in sorted(active.items()) for item in pair]
        return out if any(out.values()) else {}

    buildings = {}
    for row in source["pieces"]:
        levels = effects(row["levels"], cumulative=row["id"] == 7000) if row["effect_limit"] else {}
        # Known no-effect pieces can have no level on the wire.
        buildings[row["id"]] = [row["effect_limit"], levels] if levels else []
    skins = {row["id"]: effects(row.get("levels", [])) for row in source["scenes"]}
    return {"scale": 100, "attributes": attributes, "buildings": buildings, "skins": skins}


def build():
    source = json.loads(PRIMARY.read_text(encoding="utf-8"))
    legacy = {r["build_id"]: r for r in json.loads((DATA / "garden_catalogue.json").read_text(encoding="utf-8"))}
    pieces = catalogue(source, legacy)
    by_id = {p["id"]: p for p in pieces}
    origin, size = source["grid"]["origin"], source["grid"]["size"]
    examples = []
    for layout_id, placements in source["layouts"].items():
        slug = f"kingshot-{layout_id}"
        name, note = EXAMPLES[slug]
        placed, ground = [], []
        for x, y, bid, facing in placements:
            cell = (y - origin) * size + x - origin
            piece = by_id[bid]
            if piece["kind"] == "surface":
                # Surfaces store level before facing; official layouts have no levels.
                ground.append([cell, piece["slug"], None, facing])
            else:
                placed.append([cell, piece["slug"], facing])
        examples.append({"v": 2, "slug": slug, "name": name, "note": note,
                         "pieces": sorted(placed), "surfaces": sorted(ground)})
    sizes = {r["slug"]: (r["width"], r["height"]) for r in legacy.values()}
    limits = {r["slug"]: authored_budget(r) for r in legacy.values()}
    for slug, name, note, make in AUTHORED:
        placed, ground = make(sizes, limits)
        examples.append({"slug": slug, "name": name, "note": note, "authored": True,
                         "pieces": placed, "surfaces": [[i, s] for i, s in ground]})
    head = "/* Generated by .dsh/build-island.py from docs/research/islands. Do not edit. */\n"
    # Use one line per piece/plan so future changes remain readable as a diff.
    encode = lambda value: json.dumps(value, separators=(",", ":"))
    data = (
        head + f'window.ISLAND_DATA = {{"size":{size},"origin":{origin},'
        + '"pieces":[\n' + ",\n".join(map(encode, pieces)) + '\n],'
        + '"tilePaths":' + encode(source["terrain"]["tilePaths"]) + ','
        # The game uses these offsets for occlusion effects, not placement.
        # The table's direction is one-based: add 1 to the wire facing.
        + '"blocks":' + encode(source["blocks"]) + '};\n'
    )
    ex = head + "window.ISLAND_EXAMPLES = [\n" + ",\n".join(map(encode, examples)) + "\n];\n"
    buffs = "{\n" + ",\n".join(encode(key) + ":" + encode(value)
                             for key, value in buff_catalogue(source).items()) + "\n}\n"
    return {"js/island-data.js": data, "js/island-examples.js": ex, "js/island-buffs.json": buffs}


def main():
    files = build()
    check = "--check" in sys.argv
    stale = []
    for rel, text in files.items():
        path = ROOT / rel
        if not path.exists() or path.read_text(encoding="utf-8") != text:
            stale.append(rel)
            if not check:
                path.write_text(text, encoding="utf-8", newline="\n")
    if check and stale:
        sys.exit("Island output is stale: " + ", ".join(stale))
    print(("stale: " if check else "wrote: ") + (", ".join(stale) or "nothing"))


if __name__ == "__main__":
    main()
