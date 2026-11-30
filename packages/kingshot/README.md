# Kingshot capture reader

`@kingslop/kingshot/capture` reads existing Kingshot `.pcap` and `.pcapng` files without a server, runtime dependencies or platform-specific APIs. This package is private while the public API and redistribution terms are reviewed.

```js
import { readCapture } from '@kingslop/kingshot/capture';

const { accounts, warnings } = await readCapture(file.stream(), { signal });
```

`readCapture(input, options)` accepts a `Uint8Array`, an async iterable of byte chunks, or a `ReadableStream<Uint8Array>`. A Node caller can pass a file stream. `options.onProgress` receives the cumulative byte count and `options.signal` can cancel the read. The parser limits packet and block sizes, concurrent flows and queued TCP data. The browser application sets its own file-size limit.

Each `accounts` entry has a capture-local `id`, optional display `name` and `kingdom`, and a `sections` object. Sections `backpack`, `resources`, `heroGear`, `governor`, `heroes`, `masters`, `academy` and `warAcademy` hold `at` and `rows` keyed by numeric game catalogue IDs. The `resources` rows come from the city's `notify_produced_resource_init`. `at` is the packet time in epoch milliseconds or `null`.

`sections.island` holds `at`, `buildings: [{ id, x, y, level?, facing? }]` and `warehouse: [{ id, count, level? }]`. It can also include `clearing: [{ id, value }]`, `cleared: boolean`, equipped `skins: [{ scene, id }]` and `ownedSkins: [{ id, level? }]`. The reader keeps the observed Island data without skin upgrade timers. The caller calculates buffs.

The reader returns the latest complete snapshot that it can attribute for each section. It ignores incremental updates and other players' Island layouts. It does not infer values for absent fields.

The result never contains packets, addresses, raw account IDs, credentials or a generic message dump. Account names and game facts are still private. The caller controls how to display and retain them. The package opens no files or connections and makes no writes. Kingslop's worker adds the mined ID mappings; the site handles review, storage and undo.

`warnings` contains only codes: `truncated`, `unsupportedLink`, `malformed`, `flowLimit`, `unattributed` or `encrypted`. A file that cannot be read rejects with `error.code` set to `invalid`, `truncated`, `cancelled` or `read`. The caller gets no raw error payload. A file without the recorded game login cannot provide attributable account snapshots.

From the Kingslop root, run `node .dsh/capture-kernel-check.mjs` for the synthetic format and transport cases. Use `npm pack ./packages/kingshot --dry-run` to inspect the publication contents. No captures or client schemas belong in the archive.

## Player ledger

`@kingslop/kingshot/ledger` creates, validates and updates v1 snapshots without reading the clock or accessing storage. Pass ISO timestamps when creating a snapshot, applying a review or undoing a receipt.

```js
import { createSnapshot, reviewImport, applyImport, undoImport } from '@kingslop/kingshot/ledger';

const snapshot = createSnapshot({ at });
const review = reviewImport(snapshot, observations, { hash, legacyHash });
const applied = applyImport(snapshot, review, { selected: review.rows.map(row => row.key), at });
const undone = undoImport(applied.snapshot, applied.receipt, { at: undoAt });
```

Observations contain `{ kind, id, value, at }`, where the observation's `at` is in epoch milliseconds or is `null`. The caller supplies the capture fingerprint as a lowercase 64-character hexadecimal hash. Reviews exclude fields that the same capture already confirmed. Apply checks the review's revision and selected fields. Undo restores only fields that still match the receipt and returns the next snapshot with `restored` and `skipped` counts. `validateSnapshot(snapshot)` returns a validated copy with any in-format upgrades applied. The functions never change their inputs.

Run `node .dsh/kingshot-ledger-check.mjs` from the site root.
