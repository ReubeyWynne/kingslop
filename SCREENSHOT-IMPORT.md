# File import

The shared header opens one inbox on every page. File selection, image paste and file drop use the same queue as the calculators' import buttons. Pasting into an editor leaves the editor alone. The `#screenshot-help` and `#screenshot-recipe` links open the illustrated guide, separate from the add and save controls.

Opening Import from the header moves focus to the inbox heading as the inbox appears. Pressing Escape inside the inbox minimises it and returns focus to the control that opened it.

## The inbox keeps the active review in place

`js/pages/screen-import.mjs` tracks selection by file ID. Enqueue happens in selection order, before hashing or reading. Another file finishing updates its own thumbnail and status without changing the selected file, focus, review scroll or action positions. Only the review body scrolls. The original crop stays beside each value, or above a group of fields that share evidence. Low-confidence fields start out unticked. The review can show only fields that need checking or all fields.

`js/import-queue.js` keeps screenshots, proposals, crops and thumbnails in IndexedDB. The default save uses `bh-screen-import`. Each named save has a separate queue. The queue waits for a transaction to commit and uses memory if storage fails. Per-slot session storage holds the selection, scroll, edits in progress and one Undo. Guest sheets keep all of these in memory. Failed screenshots can be retried.

## Confirmed values go directly to their destination

| Screenshot | Destination | Rule |
| --- | --- | --- |
| Overview Resources | Inventory | The rightmost In Stock total already includes items: it is the resource. Do not add the columns. The Items column, where it reads, is the packs' part (`pack-bread` …). Gold is read by its English name only for now. Rounded values keep the precision that the game shows. |
| Overview Speedups | Inventory | Store minutes per kind. Read explicit duration units. |
| Backpack | Inventory | Compare whole tiles against known tracked item signatures. Never add duplicate tiles or apply a newer screenshot's count twice. |
| Pet List | Pet roster | Match the portrait and read its level badge. |
| Hero Gear | Hero gear | Record the included fields per piece. Review red enhancement as `+N`; store `100 + N`. |
| Governor Profile | Governor gear and charms | Match the cards, grades, stars and charms, and record them in one transaction. |
| Bonus Overview | `combat.overview` | Save a troop or Squads row only when all four values are confirmed from the screenshot. Keep other rows in review. The same image may later contribute a different complete row. |
| Battle Details | `bh:sim:v1` | Confirm before replacing a populated report. Apply only selected report fields. Do not write combat facts or guess a troop split from the example values. |

`js/import-destinations.mjs` validates the reviewed proposals and chooses the destination without looking for a page's DOM. The importer uses the current ledger, so account fields on a guest sheet go to its in-memory store. The Battle Simulator draft remains separate from both the player ledger and its backups. Open destination pages refresh through their store or draft subscriptions rather than an import DOM event.

Confirmed screenshot imports are keyed by the original file's SHA-256. For overlapping inventory images, the newer confirmed observation takes precedence. Undo restores the fields and provenance that still match the last import, without reverting unrelated subsequent edits. See [the ledger contract](PLAYER-LEDGER.md#migration-and-recovery).

## Game art and labels reduce the amount of OCR

The inbox loads `js/screen-import-reader.mjs` only when a file needs reading. It decodes the original once. The adapters in `js/import-adapters/` classify from low-resolution pixels where possible, then read cropped numbers or levels. They fall back to PaddleOCR with a full-screen read for unclaimed layouts. The worker uses the local v6 tiny models. An unrecognised screen does not switch the whole session to WASM. The worker falls back to WASM on inference errors.

[`js/import-art.json`](js/import-art.json) maps canonical IDs to small images, game language aliases and matching templates. The importer uses game labels independently of the site's display language. It can corroborate an unreadable Resources row label with its icon when the heading and both numeric columns identify that layout. Review icons identify the item; only original screenshot crops are evidence for its value.

For Governor Profile, geometry gates a single prepared descriptor file. Rebuild it with `node .dsh/build-governor-import-art.cjs` using the existing gear and charm art. Imports never fetch the individual governor gear and charm images for recognition. Rebuild the mined catalogue with `python .dsh/build-import-art.py` and the local game extraction inputs described in [art and label sources](img/screen-import/catalog/SOURCES.md).

Later widget chests, Tempered Truegold, Truegold Dust and newer pets have catalogue art. They still need labelled, rendered tiles before they can be added to the Backpack or Pet List matcher. Atlas sprites do not include the tile backgrounds and placement in screenshots. The governor corpus also needs red profiles and charms beyond level 6. Keep unverified matches out of the confirmed defaults.

## One capture can update your account and open your Island

Choose or drop a `.pcap` or `.pcapng` of your own game session, up to 256 MiB. It must include the game login and the account snapshots. If the file contains several accounts, choose one for review. Compare the capture time and changed values, then confirm the destination and save. On a guest sheet, account saves and undo stay on that sheet.

| Captured data | What the inbox proposes |
| --- | --- |
| Backpack | Recognised item counts, including hero shards and widgets, Master emblems and manuscripts, and speedup minutes from known denominations. Resource packs add up per resource and resource chests count by kind. It does not infer missing holdings or combine wallet resources with packaged items. |
| Hero gear | Observed enhancement and mastery by equipped hero, with quality where the item and level identify it. A shared mythic/red item ID at enhancement 100 does not identify the quality. Choose the hero when several sets match the same troop type. |
| Governor gear and charms | Grades, stars and charm levels in recognised slots, mapped from the mined gear and gem IDs. |
| Heroes | Owned catalogue heroes, base level, star tier, widget level and observed Expedition skill levels. Training level does not replace base level. |
| Masters | Affinity, Relationship Advancement, the four configured skill levels and the Special Research level where observed. The talent is not one of the four skills. |
| Research | Completed Academy and War Academy levels. The capture does not set a queued research level or research speed. |
| Resources | Bread, wood, stone and iron as the Overview's In Stock: the login's resource snapshot (the secured part included, as the town's Owns figure does) plus the backpack's packs, so they need a backpack snapshot too; gold from the snapshot alone. The packs' part (`pack-bread` …) and resource chests (`chest-custom-1` …) are proposed as well. |
| The Island | **Island buffs** proposes percentages from placed decorations, the Fountain and owned scenery. Review and save them as separate ledger facts. **Open Island copy** previews the layout and warehouse without changing the ledger. |

The lazily loaded `js/capture-import-worker.mjs` streams the file into the [portable reader](packages/kingshot/README.md). It returns only supported account snapshots and warnings. The inbox does not upload the file or put it in IndexedDB. Leaving the page clears pending capture reviews.

Use **Open Island copy** to inspect the layout, warehouse and buff sources without changing the saved plan. Opening it from another page carries only the Island snapshot in a one-time handoff to the same save slot. Save any account facts that you want to keep before leaving the inbox. Use **Replace saved plan** in the Island details to adopt this copy, or **Back to mine** to return without saving it. Guests must use **Load mine** before opening an adoptable copy.

Saved percentages appear under **Saved Island buffs** in the normal page view. The details show the buildings and owned wonders that contributed to the adopted capture. The importer skips totals if it cannot identify a contributor or read its level. It can still open the layout. Warehouse stacks do not grant buffs. Flat bonuses such as deployment capacity do not enter the percentage list.

**Owned decorations** groups saved buffs with a searchable tile grid. Open a decoration to see its count and its contribution in the adopted capture. An adopted capture distinguishes placed copies from warehouse stock. A manual count takes precedence, and editing the plan does not change the captured counts.
The Wonders group includes Golden Sunset Lighthouse and Harbor of Hope. You can record their levels without changing the saved capture totals.
The board and its previews match the game's near and far corners without changing saved grid coordinates.

`js/capture-proposals.mjs` uses `_data/capture-catalogue.json`. Regenerate it with `python .dsh/build-capture-data.py` and the sibling `game-of-kingshot-re/data` tables, or pass that directory as an argument. The catalogue contains selected mined IDs, labels and level bounds, not the full client tables or any observed player data.

The review leaves earlier or undated changes unticked when there is a saved value. `js/capture-destinations.mjs` checks the ledger revision and writes the selected fields in one transaction. The save keeps the confirmed before and after values, their capture times and a digest of the redacted observations for repeat detection. It does not keep account names, addresses or packet bytes.

## Browser checks exercise the shipped worker and destinations

Build with `npm run build`. The import guide check covers idle requests, keyboard focus and a 320 px layout including RTL. The global check imports a mixed batch from Home and Events, checks focus and scroll during background reads, and checks draft replacement and guest isolation. Run the focused checks with:

```sh
node .dsh/screen-import-guide-check.cjs
node .dsh/screen-import-global-check.cjs
node .dsh/screen-import-ui-check.cjs
node .dsh/screen-import-corpus-check.cjs
node .dsh/import-destinations-check.mjs
```

The corpus check runs the real worker against labelled English and Japanese screenshots and an unsupported arena crop. It logs cold and warm read times at 4× CPU throttling without timing gates. This emulates a slower mobile viewport; it does not measure a physical phone. `node .dsh/screen-import-check.cjs` checks adapters against recorded words. Use `node .dsh/import-record.cjs <fixture-name>` to record worker output and `node .dsh/import-signatures.cjs <adapter> <fixtures…>` to compare tile signatures. Manually verify ground truth before promoting recorded output to a test expectation.

Run `node .dsh/capture-kernel-check.mjs`, `node .dsh/capture-proposals-check.mjs`, `node .dsh/capture-ledger-check.mjs` and `node .dsh/capture-ui-check.mjs` for capture support. The browser check exercises the shipped worker, real screenshot review during a capture read, guest isolation and 320 px RTL. To compare a private recording with an independently decoded archive, run `node .dsh/capture-parity-check.mjs <capture> <timed-jsonl>`. It prints counts, not captured values. Do not add real recordings or decoded archives to the checkout.

After `npm run build`, run `node .dsh/island-capture-ui-check.mjs` for the Island copy round trip. It exercises both capture formats, account selection, cross-page and same-page opening, warehouse review, cancelling and confirming replacement, and reloading the plan.
