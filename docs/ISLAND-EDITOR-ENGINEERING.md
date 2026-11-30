# The Island editor uses the game catalogue and local captures

The Island plan has a 60 × 60 grid. Game coordinates run from 45 to 104 on each axis. The zero-based cell index is `(y - 45) * 60 + x - 45`. The board turns this grid into an isometric view. The pointer, keyboard cursor and placement model use the same cells.

## The catalogue separates placement limits from buff limits

The shipped catalogue includes 111 pieces from Kingshot 1.14.27. The five official presets come from the same client.

Run `python .dsh/mine-island-data.py <split_game_asset.apk> --patch <64-bit Lua patch>` to update the [selected source facts](research/islands/data/kingshot-island-1.14.27.json). This needs local game files and the sibling UnityFS reader. `python .dsh/build-island.py` needs only the derived facts, legacy slugs and palette images in this repo. The catalogue retains older IDs found in saves and captures, including definitions that do not appear in the game menu.

A `build_limit` of zero does not cap placement. `effect_limit` counts how many copies can contribute an effect. Official presets and captured layouts remain intact when they exceed the limits for adding more pieces. `garden_building_block` describes effect occlusion, not buildable terrain. The editor keeps reported clearing facts but does not invent a terrain mask from them.

## The plan preserves observed fields without making them owned counts

The capture reader emits numeric IDs, game coordinates, levels and facing values. `js/island-capture.mjs` maps these into the site catalogue. Facing `1` exchanges the footprint axes for a rectangular piece; `0` and `2` keep the original dimensions.

`js/island-model.mjs` reads the existing `bh:island-plan:v1` storage key. It loads older plans, including their turned flag, and writes the version 2 format on the next save. Version 2 keeps levels, the full facing value and unresolved rows. For an unresolved row with a board position, the board marks its anchor without inventing its footprint. The plan details retain its available source fields.

The inbox opens a draft, not a save. Only explicit replacement adopts the draft and its warehouse and scene metadata. The Island plan is separate from confirmed player inventory. No raw traffic or account identity is needed in the plan. See [File import](../SCREENSHOT-IMPORT.md#one-capture-can-update-your-account-and-open-your-island) for the user flow.

The board uses one canvas with event-driven redraws. HTML controls provide the palette, preset browser and plan details. The board uses connected textures for roads, water, hedges and fences, and keeps an illustrative shoreline.

Run `python .dsh/build-island-art.py --asset-root <local Unity asset data>` to rebuild the textures and catalogue icons. The output uses intact 1.14.27 texture crops where verified and otherwise uses the [recovered research frames](research/islands/ASSETS.md). A building can use representative catalogue art when its exact level or pose is not available. The plan still retains the observed level and facing. The board does not render player-specific shorelines or links between large buildings and adjacent tiles.

## Island buff percentages follow the game's Total Buffs calculation

`GardenHelper.GetEffectiveBuildings` counts the highest-level placed copies of each building ID up to `effect_limit`. `CalcBuffDic` adds every earned Fountain level, and `GetTotalBuff` adds the current level of each owned scene skin, equipped or not. The client reads skin ownership from the warehouse's skin list, not its building stacks or the map's equipped list.

`python .dsh/build-island.py` generates `js/island-buffs.json` from the mined building, scene and `buff_config` tables. The importer sums the game's integer amounts and divides by `CommonDefine.DivisorPercent` (100). Only `BuffAddValueType.AddPercent` entries become ledger proposals. Unknown contributor IDs or levels leave the Island buff totals unconfirmed.

## Share links and compression

A user-supplied Kingshot chat maximum-length specimen contains 379 Unicode code points, 131 non-BMP emoji, 510 UTF-16 code units and 772 UTF-8 bytes. This is **consistent with** a 512 UTF-16-code-unit message cap (two units spare), but does not independently prove the cap, or whether URL auto-linking and fragment preservation have the same limit. All-ASCII base64url costs one UTF-16 unit per character. The compact prefix `dey.ci/island#` is 14 characters, leaving 498 payload characters and at most 373 encoded binary bytes; `https://dey.ci/island#` is 22 characters, leaving 490 and at most 367 bytes. A user tested pasting a full 512-character ASCII URL into Kingshot chat successfully. Kingshot chat does not make URLs clickable, so prefer `dey.ci/island#` for the in-game copy action (498 payload characters, up to 373 decoded bytes), with a full `https://` URL as the regular external sharing option. Reserve payload space for version and metadata. Actual copy/paste preservation of a scheme-less URL containing a fragment should still be checked in-game.

Never compress raw JSON or thousands of empty cells. Instead encode only placed instances plus relevant road/surface cells, with a stable versioned catalogue ID dictionary. First candidate:

1. Header: format version, board variant, flags, counts and checksum.
2. Structures: sort by location; encode small catalogue index, 12-bit grid index (0..3599), rotation (2 bits), optional variant and delta positions; run-length or varint for repeated IDs and small deltas.
3. Roads/surfaces: use 3,600-bit (450-byte) masks only if density justifies them. Sparse runs, region rectangles or a small alphabet over paths may beat a raw full-board bitmap. Encode road families separately when required.
4. Apply a deflate/brotli-style final compressor only if benchmarks show a gain; browser CompressionStream support and binary overhead need testing. Prefer a deterministic custom structural codec first, then evaluate Brotli/WASM only if savings justify cost.
5. URL-safe Base64 without padding. Validate byte length, decoded counts, catalogue IDs and bounds. Include a small corruption check. Reject untrusted oversized payloads before allocation.

Import must preserve unknown future catalogue IDs where possible, or give a precise compatibility warning. Full-fidelity larger layouts should be downloadable as a local file. Never silently truncate a shared design to meet chat length; show byte/character usage and offer export when above budget.

### Initial capacity examples (illustrative, not measured)

- A fixed 3-byte record (12-bit position, compact ID and rotation) can encode 100 objects in 300 bytes *before header and surfaces*.
- If instances need 4 bytes, a 300-byte data budget carries only 75 instances.
- A full 60 × 60 one-bit occupancy mask is 450 bytes before encoding, already too large for the chat budget; use sparsity and repeated patterns.

**No preset-ID shortcuts:** the shared payload must independently reconstruct the complete island from the public, versioned catalogue and primitive codec rules, without relying on a known layout, map hash, named template, or server lookup. Benchmarks must exclude any scheme that references whole sample layouts. A reusable feature vocabulary is allowed only when features are generic shapes (e.g. line, rectangle, repeated row, mirrored group, perimeter, repeated motif), their parameters and positions are encoded in the payload, and they also work on previously unseen player layouts. Document the vocabulary's fixed decoder cost, compare feature encoding to raw cells, and include held-out/random layouts to catch benchmark overfitting. Built-in terrain rules may be fixed game rules, but placed objects and surfaces must be reconstructible without a preset.

Create a representative corpus: empty island, a handful of buildings, dense decorative island, many roads, path-heavy layout, and a near-full island. Measure `encode -> decode` exact equality and final **URL character** count. Set the shared-chat threshold only after in-game verification.

## Targeted checks cover the model and the browser workflow

Run `python .dsh/build-island.py --check` to check the generated catalogue and presets, and `node --test .dsh/island-check.cjs` to check model compatibility. After `npm run build`, run `node .dsh/island-ui-check.cjs` and `node .dsh/island-capture-ui-check.mjs` to exercise placement, editing and capture review in Chromium. Browser viewport checks do not measure performance on a physical phone.

## Sharing remains a separate design question

- Decide whether a shared layout should carry only the board or also ownership and clearing.
- Kingshot chat's actual clickable URL limit and behaviour with fragment identifiers.
