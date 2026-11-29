# Screenshot import

The shared header opens one inbox on every page. File selection, image paste and file drop use the same queue as the calculators' import buttons. Pasting into an editor leaves the editor alone. The `#screenshot-help` and `#screenshot-recipe` links open the illustrated guide, separate from the add and save controls.

Opening Import from the header moves focus to the inbox heading as the inbox appears. Pressing Escape inside the inbox minimises it and returns focus to the control that opened it.

## The inbox keeps the active review in place

`js/pages/screen-import.mjs` tracks selection by file ID. Enqueue happens in selection order, before hashing or reading. Another file finishing updates its own thumbnail and status without changing the selected file, focus, review scroll or action positions. Only the review body scrolls. The original crop stays beside each value, or above a group of fields that share evidence. Low-confidence fields start out unticked. The review can show only fields that need checking or all fields.

`js/import-queue.js` keeps original files, proposals, crops and thumbnail blobs in the `bh-screen-import` IndexedDB queue. It waits for the transaction to commit and uses memory if storage fails. Queued and interrupted files resume after navigation. Session storage holds selection, per-file scroll, edits in progress and one undo for this tab. Unknown, failed and superseded files remain visible until removed. Failed files can be retried.

## Confirmed values go directly to their destination

| Screenshot | Destination | Rule |
| --- | --- | --- |
| Overview Resources | Inventory | The rightmost In Stock total already includes items. Do not add the columns. Rounded values keep the precision that the game shows. |
| Overview Speedups | Inventory | Store minutes per kind. Read explicit duration units. |
| Backpack | Inventory | Compare whole tiles against known tracked item signatures. Never add duplicate tiles or apply a newer screenshot's count twice. |
| Pet List | Pet roster | Match the portrait and read its level badge. |
| Hero Gear | Hero gear | Record the included fields per piece. Review red enhancement as `+N`; store `100 + N`. |
| Governor Profile | Governor gear and charms | Match the cards, grades, stars and charms, and record them in one transaction. |
| Bonus Overview | `combat.overview` | Save a troop or Squads row only when all four values are confirmed from the screenshot. Keep other rows in review. The same image may later contribute a different complete row. |
| Battle Details | `bh:sim:v1` | Confirm before replacing a populated report. Apply only selected report fields. Do not write combat facts or guess a troop split from the example values. |

`js/import-destinations.mjs` validates the reviewed proposals and chooses the destination without looking for a page's DOM. The importer uses the current ledger, so account fields on a guest sheet go to its in-memory store. The Battle Simulator draft remains separate from both the player ledger and its backups. Open destination pages refresh through their store or draft subscriptions rather than an import DOM event.

Confirmed ledger imports are keyed by the original file's SHA-256. For overlapping inventory images, the newer confirmed observation takes precedence. Undo restores the fields and provenance that still match the last import, without reverting unrelated subsequent edits. See [the ledger contract](PLAYER-LEDGER.md#migration-and-recovery).

## Game art and labels reduce the amount of OCR

The inbox loads `js/screen-import-reader.mjs` only when a file needs reading. It decodes the original once. The adapters in `js/import-adapters/` classify from low-resolution pixels where possible, then read cropped numbers or levels. They fall back to PaddleOCR with a full-screen read for unclaimed layouts. The worker uses the local v6 tiny models. An unrecognised screen does not switch the whole session to WASM. The worker falls back to WASM on inference errors.

[`js/import-art.json`](js/import-art.json) maps canonical IDs to small images, game language aliases and matching templates. The importer uses game labels independently of the site's display language. It can corroborate an unreadable Resources row label with its icon when the heading and both numeric columns identify that layout. Review icons identify the item; only original screenshot crops are evidence for its value.

For Governor Profile, geometry gates a single prepared descriptor file. Rebuild it with `node .dsh/build-governor-import-art.cjs` using the existing gear and charm art. Imports never fetch the individual governor gear and charm images for recognition. Rebuild the mined catalogue with `python .dsh/build-import-art.py` and the local game extraction inputs described in [art and label sources](img/screen-import/catalog/SOURCES.md).

Later widget chests, Tempered Truegold, Truegold Dust and newer pets have catalogue art. They still need labelled, rendered tiles before they can be added to the Backpack or Pet List matcher. Atlas sprites do not include the tile backgrounds and placement in screenshots. The governor corpus also needs red profiles and charms beyond level 6. Keep unverified matches out of the confirmed defaults.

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
