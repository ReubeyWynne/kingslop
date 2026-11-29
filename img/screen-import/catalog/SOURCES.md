# Screenshot import art and label sources

Run `python .dsh/build-import-art.py` from the site checkout. Use the local Kingshot 1.14.27 Android extraction, Python with `lupa`, `lz4`, `UnityPy` and Pillow, and these sibling paths:

| Input | Use |
| --- | --- |
| `../game-of-kingshot-re/data/ids_en.json` | Verifies the names of the selected numeric item and pet IDs. |
| `../game-of-kingshot-re/tools/extract_lua_bundle.py` | Unpacks readable blocks from the game's UnityFS bundles. |
| `../kingshot-install/split_game_asset.apk` | Provides the base locale tables, item configuration and pet configuration in `assets/data/luapackage_64_*.unity3d`. |
| `../kingshot-downloads-1.14.27-5bzG5F/luapatch_64/` | Supplies locale overrides for the selected keys where they exist. |
| `../kingshot-downloads-1.14.27-5bzG5F/data/` | Supplies only the widget chest crops from `atlas_ui_icon_g2` and `atlas_ui_icon_g4`. The generator pins the exact bundle names and crop coordinates. |

`js/import-art.json` contains selected labels, local asset paths and fixture signatures. The full language tables, APK and atlases stay outside the site. The game art and game strings are from Kingshot, published by Century Games. Item fallback artwork is documented in [`img/items/SOURCES.md`](../../items/SOURCES.md). Existing pet portraits are described in [`PETS.md`](../../../PETS.md).

The widget chest IDs join through `game_config_default_item_config` to `item_icon_501004`, `501005`, `501010`, `501013`, `501015`, `501017`, `501019`, `501021` and `501023`. The packed texture crops for generations 2 to 9 carry their own `S2` to `S9` markings. The unmarked first-generation crop matches the item artwork in `other-d1.jpg`. Other similarly marked chests in these atlases contain hero shards rather than widgets and are not exported. The catalog contains only the cropped chest artwork, at up to 96 pixels per side, without screenshot counts or rarity backgrounds.

Game IDs `100081`, `100082` and `100083` name Truegold, Tempered Truegold and Truegold Dust, respectively. The site already has their identifiable icons, so the manifest reuses them. The `backpack`, `lordsequipment`, `equip`, `resinfo` and `pet_avatar` atlases do not supply a complete named, assembled gameplay tile for these import targets. The named pet configuration and visible avatar atlas support the pet identities, but the site already ships their portraits. The manifest does not duplicate those files. Japanese heading strings `資源と加速統計` and `総資源` also appear in the independent `community/ja-03.jpg` fixture.

The 10 × 8 references are the original Chromium-derived RGB signatures from the local screenshot fixtures. Each source tile is named in `js/import-adapters/backpack.js` or `js/import-adapters/pets.js`. The Backpack adapter samples the central area from 14% to 86% across and 16% to 66% down the detected tile. The Pet List adapter samples 10% to 90% across and 32% to 92% down. Both crops depend on the game's rendered scale and background, which a transparent atlas sprite does not contain.

`resourceIcons` contains 16 × 16 RGBA samples of the four packaged resource icons. The reader compares only opaque pixels against an already identified Overview row with both numeric columns visible, so it does not use the frame colour or guess a missing count.

To extend recognition, capture fully visible, labelled examples of the Resources tab with Tempered Truegold and Truegold Dust, the Backpack with the missing widget chests, and the Pet List with the newer pets. For the chests, capture the item detail names as well, and include neighbouring shard chests to check that the matcher can distinguish them. Use screenshots at the original phone resolution and derive signatures with `.dsh/import-signatures.cjs`. A matching catalog icon alone is not evidence that a screenshot tile can be classified reliably.
