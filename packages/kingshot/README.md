# Kingshot capture, ledger and game rules

`@kingslop/kingshot/capture` reads existing Kingshot `.pcap` and `.pcapng` files without a server, runtime dependencies or platform-specific APIs. This package is private while the public API and redistribution terms are reviewed.

```js
import { readCapture } from '@kingslop/kingshot/capture';

const { accounts, warnings } = await readCapture(file.stream(), { signal });
```

`readCapture(input, options)` accepts a `Uint8Array`, an async iterable of byte chunks, or a `ReadableStream<Uint8Array>`. A Node caller can pass a file stream. `options.onProgress` receives the cumulative byte count and `options.signal` can cancel the read. The parser limits packet and block sizes, concurrent flows and queued TCP data. The browser application sets its own file-size limit.

Each `accounts` entry has a capture-local `id`, optional display `name` and `kingdom`, and a `sections` object. Sections `backpack`, `resources`, `heroGear`, `governor`, `heroes`, `masters`, `academy`, `warAcademy` and `climbtower` (each Mystic Trial room's best cleared stage) hold `at` and `rows` keyed by numeric game catalogue IDs. The `resources` rows come from the city's `notify_produced_resource_init`. `at` is the packet time in epoch milliseconds or `null`.

`sections.island` holds `at`, `buildings: [{ id, x, y, level?, facing? }]` and `warehouse: [{ id, count, level? }]`. It can also include `clearing: [{ id, value }]`, `cleared: boolean`, equipped `skins: [{ scene, id }]` and `ownedSkins: [{ id, level? }]`. The reader keeps the observed Island data without skin upgrade timers. The caller calculates buffs.

The reader returns the latest complete snapshot that it can attribute for each section. It then applies the item, currency and city resource updates that the same login receives, so `backpack`, `currencies` and `resources` show the counts at the end of the capture. It ignores other incremental updates and other players' Island layouts. It does not infer values for absent fields.

The result never contains packets, addresses, raw account IDs, credentials or a generic message dump. Account names and game facts are still private. The caller controls how to display and retain them. The package opens no files or connections and makes no writes. Kingslop's worker adds the mined ID mappings; the site handles review, storage and undo.

`warnings` contains only codes: `truncated`, `unsupportedLink`, `malformed`, `flowLimit`, `unattributed` or `encrypted`. A file that cannot be read rejects with `error.code` set to `invalid`, `truncated`, `cancelled` or `read`. The caller gets no raw error payload. A file without the recorded game login cannot provide attributable account snapshots.

From the Kingslop root, run `node .dsh/capture-kernel-check.mjs` for the synthetic format and transport cases. Use `npm pack ./packages/kingshot --dry-run` to inspect the publication contents. No captures or client schemas belong in the archive.

## The player ledger updates snapshots without storage

`@kingslop/kingshot/ledger` is the public entry for v1 snapshots. It does not read the clock or access storage. Pass ISO timestamps when creating a snapshot, applying an import or undoing a receipt.

```js
import { createSnapshot, reviewImport, applyImport, undoImport } from '@kingslop/kingshot/ledger';

const snapshot = createSnapshot({ at });
const review = reviewImport(snapshot, observations, { hash, legacyHash });
const applied = applyImport(snapshot, review, { selected: review.rows.map(row => row.key), at });
const undone = undoImport(applied.snapshot, applied.receipt, { at: undoAt });
```

Observations contain `{ kind, id, value, at }`, where the observation's `at` is in epoch milliseconds or is `null`. The caller supplies the capture fingerprint as a lowercase 64-character hexadecimal hash. Reviews exclude fields that the same capture already confirmed. Apply checks the review's revision and selected fields. Undo restores only fields that still match the receipt and returns the next snapshot with `restored` and `skipped` counts. `validateSnapshot(snapshot)` returns a validated copy with any in-format upgrades applied. The functions never change their inputs.

Browser adapters that persist imports themselves can use the same domain operations in stages:

- `prepareCapture(snapshot, review, { selected, at })` checks the selection against a validated snapshot and returns an import record without applying it.
- `applyRecord(snapshot, record, { expected, reversible, at })` applies a capture or screenshot record and returns `{ snapshot, receipt }`. A capture requires the expected snapshot revision. Set `reversible` to `false` for a `null` receipt.
- `undoRecord(snapshot, receipt, { at })` returns the same snapshot and counts as `undoImport`. It also returns `source` and a `balances` map from restored inventory IDs to their original import deltas.

Planners can call `confirmed(snapshot, id)` to read a confirmed inventory amount. It returns `null` for an unknown or missing balance and preserves a confirmed zero. Use `troopId`, `heroShardId`, `heroWidgetId`, `widgetChestId` and `masterEmblemId` to construct inventory IDs, and `troopKey` to parse troop IDs.

The read-only `ITEMS`, `HERO_GEAR`, `TROOP_TYPES`, `COMBAT_STATS`, `GOVERNOR`, `HERO`, `MASTER`, `PET`, `REFINE`, `TRAINING`, `GOALS` and `IMPORT_SOURCES` describe fields and allowed values. `snapshotInput` provides predicates for checking changes before editing a draft. For example, `snapshotInput.inventory('bread', null)` accepts clearing a balance, while a negative amount fails. `buildingLevel`, `goal` and `seasonalRecord` check individual field values.

Storage, save slots, inventory history and migration from legacy browser saves remain in the site adapter. Import from `@kingslop/kingshot/ledger` rather than from files inside `ledger/`.

Run `node .dsh/kingshot-ledger-check.mjs` from the site root.

## Game rules work without a ledger or a catalogue

`@kingslop/kingshot/building-levels` exports `buildingLevelRank(level)`. It puts `0`, normal levels, `30-1` through `30-4`, and Truegold levels on one scale. `TG 6`, `TG6` and `TG 6-2` have ranks 60, 60 and 62. Unrecognised labels return `null`. Pass `{ legacy: true }` only for paths that still accept other one-digit substeps. Ranking a label does not validate it for the ledger or check whether a building has that level.

`@kingslop/kingshot/event-rates` reads rate rows from a table supplied by the caller:

- `bestItemRate(days, id)` returns `{ day, rate }` for the first highest-rate item day, or `null`.
- `bestItemRateDays(days, id)` returns `{ rate, days }` with every tied day in table order. It returns `{ rate: 0, days: [] }` for an item that the event does not score.
- `topItemRate(events, id)` returns `{ event, day, rate }` across events, or `null`. It also checks published rates per minute for `speedup-*` IDs. Ties keep the first event and day in table order.
- `scoringRate(row)` returns the published positive integer rate for a score row, or `null`.

Rate queries do not read balances, apply inventory aliases or decide which upgrades a player can afford.

`@kingslop/kingshot/step-allocation` exports `allocateSharedSteps(pool, candidates)`. Each candidate supplies cumulative whole-step costs in `totals` starting at zero, an `own` balance and a `shared` flag. It returns one `{ steps, general }` pick per candidate without changing the inputs. The allocation spends each candidate's own pieces first and maximises total pieces spent. If several allocations spend the same total, it uses the fewest general pieces.

Run `node .dsh/building-paths-check.cjs` and `node .dsh/hero-spend-check.cjs` from the site root to check these rules.
