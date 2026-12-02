# Shared player ledger

The static site loads `js/player-ledger.mjs` before page scripts. `window.PlayerLedger.shared()` returns the shared store; the same module is available through CommonJS for domain checks. Player data remains in browser storage, with no network requests.

## Contract

`bh:player-ledger:v1` stores the `kingshot-player` format with `schemaVersion`, a monotonically increasing `revision`, `updatedAt`, inventory, hero gear, governor gear, governor charms, import history and preferences.

Inventory identifiers are stable, independent of translations. The hero-gear resource adapter uses:

| Engine resource | Inventory identifier | Unit |
| --- | --- | --- |
| `xp` | `hero-gear-xp` | XP, including any remainder |
| `hammers` | `forgehammer` | items |
| `mythic` | `spare-mythic-gear` | items |
| `mithril` | `mithril` | items |

An inventory entry contains `amount`, `status` and `provenance`. Confirmed amounts are nonnegative integers; unknown or unsupported values have a null amount and null provenance. A missing identifier is unknown. Read a balance with `PlayerLedger.confirmed(snapshot, id)`, which returns the confirmed amount or null, or with `store.balance(id)` for the whole entry; never infer a confirmed zero from an absent entry, and do not re-implement the rule in a page or engine.

Hero equipment facts live in `heroGear.pieces`, with provenance keyed by piece ID. Missing pieces are unknown; unread quality, enhancement or mastery fields remain null in confirmed screenshot records and equipment facts. The adapter supplies existing engine defaults for editing and calculation without writing those defaults as confirmed facts. `heroGear.parts` preserves the 10-XP/100-XP split and remainder when its total matches the confirmed XP balance. Governor equipment and charms have distinct sections. Each stays `unsupported` until a level is set, then becomes `tracked`: `governorGear.pieces` (`inf-1` … `arc-2`, level 0–58) and `governorCharms.slots` (`inf-1-1` … `arc-2-3`, level 0–22), each with provenance per item. Missing items are unknown. `governor(kind)`, `setGovernor(kind, levels, source)`, `setGovernorPreference(key, value)` and `resetGovernor()` read and write them; `preferences.governor` holds the planner's goal, troop focus and targets. Governor materials (`satin`, `gilded-threads`, `artisans-vision`, `charm-guide`, `charm-design`) are ordinary inventory balances.

Combat facts serve the battle simulator. `combat.stats` holds your Bonus Details percentages per troop type (`inf`, `cav`, `arc`), each row with all four of `attack`, `lethality`, `defense` and `health` and its own entry in `combat.provenance`. A missing type is unknown. Troops you own are ordinary inventory entries keyed `troop-{type}-t{tier}-tg{tg}` (tier 1–11, TG 0–5), so they share inventory's amount, status and provenance rules and its export/import. Saves written before the section existed have no `combat` key and stay valid; the next write adds it. `combat.overview` holds the Bonus Overview the same way, per troop type plus `squads` (the Squads' rows, which add to every type), each with all four stats and its own `combat.overviewProvenance` entry: the account's stats before any hero is seated, which the Heroes page's lead finder adds each lineup's heroes to. A battle report's Bonus Details already include the heroes sent, so the two are kept apart. Saves without `overview` stay valid.

```js
store.combat(); // { stats, provenance, troops: [{ type, tier, tg, amount, provenance }] }, best tier first per type
store.setCombat({ stats: { inf: { attack: 250, lethality: 163, defense: 250, health: 163 } }, troops: [{ type: 'inf', tier: 10, tg: 0, amount: 120000 }] }, 'manual');
store.setCombat({ overview: { arc: { attack: 300, lethality: 280, defense: 300, health: 270 } } }, 'manual'); // Bonus Overview
```

The simulator's `troop-roster` module edits the troop entries directly, one row per tier you own; clearing a row deletes its key rather than storing an unknown. Its controller (`js/pages/simulator.mjs`) moves stats and troops between the save and the sheet. The simulator reads and writes these only in its fight modes (Mystic Trial, Battle), where the report's left column is you; a bear report's left column is the rally lead's. Loading fills your stats and, per type, the best tier you own; saving stores your stats and each march row as the troops you have at that tier. On a first visit, with no simulator sheet saved, it fills from the ledger automatically.

"Use my heroes and stats" (`js/sim-account.mjs`) reads more of the save for the Battle mode and for the Mystic Trial's Coliseum and Radiant Spire. It reads the Bonus Overview, hero roster, hero gear, Town Centre Truegold, pets, the lead finder's city buffs and joiners, and the troops. It fights each lineup of your strongest heroes against the opponent on the sheet, seats the best one and fills the twelve Bonus Details values with it seated. The Coliseum counts only heroes, hero gear, widgets and the Truegold row, with the trial's Level 10 troops. The Spire adds the overview and pets, and fields your own troops.

Hero collection facts serve the hero directory. `heroes.roster` holds the heroes you own, keyed by catalogue ID, each with `level` (1–200), `stars` (the catalogue's star index, 6 × stars + tier, 0–30), `widget` (0–10) and `skills` (one Expedition level 1–5 per skill, or null until every level is known), with its own entry in `heroes.provenance`. Unread fields are null; a hero missing from the roster is not owned. Per-hero shards are ordinary inventory entries keyed `hero-shards-{hero}`, so they can be counted before the hero is unlocked. Per-hero widgets are `hero-widgets-{hero}` (`PlayerLedger.heroWidgetId`) and choose-a-hero widget chests are `hero-widget-chest-gen{n}` (`PlayerLedger.widgetChestId`). General shards (`mythic-hero-shard`, `epic-hero-shard`, `rare-hero-shard`) and widget parts (`hero-widget`) are the same inventory balances the event planner reads. Saves without a `heroes` key stay valid.

```js
store.heroes(); // { roster: { amadeus: { level, stars, widget, skills } }, provenance, shards: { amadeus: 34 } }
store.setHero('amadeus', { level: 80, stars: 27, widget: 6, skills: [5, 4, 5] }); // null forgets the hero
store.setBalance(PlayerLedger.heroShardId('amadeus'), 34);
```

Master facts serve the Masters page and the Town Centre's Masters shelf. `masters.roster` holds the masters you have unlocked, keyed by ID (`_data/masters.json`), each with `affinity` (0–100 or null), `ready` (true only at affinity 10, 20 … 100, while that level's class is still waiting on Relationship Advancement; any other level clears it. Saves from before 2026-11-04 marked a full bar at 9, 19 … 99, and read as the next level with the class pending), `skills` (four levels, each 0–20 or null until read) and, optionally, `research` (the Special Research level, 0–1000 or null; a record without it has not had it read, and records saved before it existed stay valid), with its own entry in `masters.provenance`. Per-master emblems are inventory entries keyed `master-emblems-{master}` (`PlayerLedger.masterEmblemId`); General Master Emblems are `general-master-emblem` and manuscripts `masters-manuscript`. Saves without a `masters` key stay valid.

```js
store.setMaster('valora', { affinity: 29, ready: true, skills: [3, 2, 0, null] });
store.masters(); // { roster: { valora: { affinity, ready, skills } }, provenance, emblems: { valora: 10 } }
```

Pet facts serve the Pets page. `pets.roster` holds the pets you have tamed, keyed by ID (`_data/pets.json`), each with `level` (1–100 or null until read) and `advanced` (true only at levels 10, 20 … 100, once the Advance that breaks that level cap is done; any other level clears it), with its own entry in `pets.provenance`. How hungry and fond each pet is lives apart from the ledger (`PetCare`, key `ks.pet-care.v1`), because it is play rather than a game fact. Saves without a `pets` key stay valid.

```js
store.setPet('gray-wolf', { level: 20, advanced: true });
store.pets(); // { roster: { 'gray-wolf': { level, advanced } }, provenance, refine, refineProvenance }
```

Pet refinement sits beside the roster. `pets.refine` maps a pet ID to its slots as the Refine screen shows them: `inf-lethality`, `inf-health`, `cav-lethality`, `cav-health`, `arc-lethality` and `arc-health`, each a percentage from 0 to 100 with at most two decimals. When the cap after the slash was read too, the slot is `[percentage, cap]`, and the percentage is never above the cap. The cap names the slot's band (`_data/pet_refinement.json`). A slot not read is absent. Each pet's record has its own entry in `pets.refineProvenance`. `setPetRefine(pet, slots)` merges slots over what is saved, a slot set to null is forgotten, and null for the whole record forgets every slot. Forgetting the pet also forgets its slots. Saves without `refine` stay valid. Taming Marks are ordinary inventory balances (`advanced-taming-mark`, `common-taming-mark`).

```js
store.setPetRefine('gray-wolf', { 'arc-lethality': 4.69 });
store.setPetRefine('gray-wolf', { 'arc-lethality': null }); // forgets one slot
```

`preferences.kvk` holds the KvK planner's choices. `plan` is `{ roles, focus, spending, rallies }`: roles from `bear`, `rally`, `garrison` and `joiner`, focus `bear` or `pvp`, spending `less` or `more`, and 1 to 20 Bear rallies. A field that is absent follows what the save suggests. `setKvkPlan(changes)` merges fields, and null forgets one. `tiers` (`{ 'hero:amadeus': 1 }`, written by `setKvkTier`) is kept for older saves, and the planner no longer reads it. `kvk()` returns `{ tiers, plan }`, and the section is absent when both are empty. See [KVK-PLANNER.md](KVK-PLANNER.md).

Research facts serve the Research page. `research.levels` maps a research key from `_data/research.json` (`a` and the game id for the Academy, `w` for the War Academy) to its level (0 for not started, up to its top level, at most 100), with its own entry in `research.provenance`; an absent key has not been read. `research.speed` is the research speed (%) from the game's Bonus Overview, absent until given. Saves without a `research` key stay valid.

```js
store.setResearch({ a3092: 5, w7001: 3 }); // null forgets a level
store.setResearchSpeed(65.3);              // null forgets it
store.research(); // { levels: { a3092: 5, w7001: 3 }, provenance, speed: 65.3 }
```

`store.islandBuffs()` reads `island.buffs` and `island.provenance`. Buff keys are the game's attribute IDs as strings, and values are percentages, such as `1.5` for 1.5%. Missing entries are unknown. A reviewed capture can record 0% when a previously saved buff no longer applies. Older saves without `island` remain valid.

Island buffs are separate contributions, not account totals. Do not add them to the game's Bonus Overview, combat stats or observed speed totals. Editing or adopting a planner layout never changes them.

Building levels serve the Town Centre. `buildings.levels` maps a building ID (`town-center`, `embassy`, `barracks`, `range`, `stable`, `command-center`, `infirmary`, `war-academy`, `academy`, as in `_data/buildings.json`) to the game's own level ID: `0` (not built), `1`…`30`, `30-1`…`30-4`, `TG 1`, `TG1-1`…`TG1-4`, … `TG 10` (`PlayerLedger.buildingLevel` checks one). Each level has its own entry in `buildings.provenance`. A building missing from the map has not been counted yet. Building requirements (`BUILDING-REQUIREMENTS.md`) also writes the other buildings a prerequisite names, by their `_data/building_paths.json` id (`sawmill`, `quarry`, `storehouse` …), with a numbered copy as `house-1`, `house-3`; the Town Centre and its planner read only the nine above. Truegold, Tempered Truegold and the four resources stay ordinary inventory balances. Upgrade priorities live in `preferences.buildings`: `tiers` maps a building to 1 (Lead), 2 (Keep up), 3 (Spare) or 0 (Skip), and `order` is the tie-break order. Missing entries take the defaults in `BuildingSpend.DEFAULT_TIERS`. Saves without a `buildings` key stay valid.

```js
store.buildings(); // { levels: { 'town-center': 'TG 3' }, provenance }
store.setBuilding('town-center', 'TG3-1'); // null forgets the level
store.setBuildings({ embassy: 'TG 3', barracks: 'TG 3' }); // several at once, one revision
store.setBuildingPriorities({ tiers: { infirmary: 0, 'command-center': 2 }, order: ['range', 'barracks', 'stable'] });
```

Training facts serve the Town Centre's troop days. `training.facts` holds `speed` (the Bonus Overview Training Speed without temporary buffs, a percentage), `capacity` (troops one camp trains per batch, at least 1) and a tier from 1 to 11 for each camp, keyed by troop type (`inf`, `cav`, `arc`), each with its own entry in `training.provenance`. A missing fact has not been counted yet. `preferences.training` holds the plans: `buff: true` to use the 3,000-gem capacity buff, `position` (`advisor` for Noble Advisor or `minister` for Chief Minister), `highKing: true` when your kingdom holds the High King, and `mobilize: true` when your king uses Mobilize on event days. Each is absent when off. Saves without a `training` key stay valid.

```js
store.training(); // { facts: { speed: 182.5, capacity: 1150, inf: 10 }, provenance, buff: false, position: null, highKing: false, mobilize: false }
store.setTraining('arc', 11); // null forgets the fact
store.setTrainingBuff(true);
store.setTrainingPlan('position', 'advisor'); // null or false turns a plan off
```

`preferences.priority` holds the Upgrade priority page's choices. `role` is `lead`, `joiner` or `farm`, absent until a player picks one (the page then assumes a joiner). `goals` is the player's ordered list of upgrade goals, at most 20, one per target: `{ kind, target, level }` where `kind` is `building` (target a building id, level a level id such as `TG 5`), `hero` (a hero key and star index 1–30), `hero-gear` (a piece id and enhancement level 1–200), `governor-gear` (`inf-1` … `arc-2`, level 1–58), `governor-charm` (`inf-1-1` … `arc-2-3`, level 1–22), `pet` (a pet id and level 1–100) or `master` (a master id and affinity 1–100). Each part is absent when unset, and the section is absent when both are. See [UPGRADE-PRIORITY.md](UPGRADE-PRIORITY.md#goals).

```js
store.priority(); // { role: 'lead', goals: [{ kind: 'building', target: 'town-center', level: 'TG 5' }] } or { role: null, goals: [] }
store.setPriorityRole('farm'); // null forgets it; anything else is rejected
store.setPriorityGoals([{ kind: 'pet', target: 'gray-wolf', level: 50 }]); // the whole list; [] forgets it
```

`preferences.heroGear` holds only optimisation/UI choices. Resource bags and piece lists are derived from the ledger, not duplicated in preferences. A write touches changed facts and explicitly edited fields, preserving unrelated inventory and provenance. `source` distinguishes manual, legacy, screenshot, capture, plan, reset and file edits.

## Kingdom context

`preferences.kingdom` stores manually selected kingdom unlocks independently of owned account facts. `kingdom()` / `setKingdom(profile, expectedRevision)` read and write it. See [KINGDOM-PROGRESSION.md](KINGDOM-PROGRESSION.md) for its nullable fields, legacy generation migration, shared availability resolver and first consumers.

## Store API

```js
const store = window.PlayerLedger.shared();
const snapshot = store.snapshot();
const hammers = store.balance('forgehammer');
store.setBalance('forgehammer', 120);
store.setBalance('unreadable-item', null);
const unsubscribe = store.subscribe(next => render(next));
```

Writes notify subscribers and emit `player-ledger:change`. Browser storage events refresh other tabs on the same save slot. `player-ledger:error` reports an unreadable external storage update. Writes compare the expected revision to reject stale plans. `localStorage` does not provide an atomic compare-and-swap across simultaneously writing tabs.

`heroGear(engine)` projects equipment, resources and preferences into the existing engine format. `writeHeroGear(input, engine, options)` accepts `expectedRevision`, explicit `resource`/`piece` edits, provenance `source`, `all` for an intentional reset, and confirmed screenshot `records`.

## Each tab stays on one save slot

Open **Save slots** from the page deck or its fallback menu to name the current save, create an empty one or open another. The tab keeps its choice when it reloads. The default slot keeps the original storage keys, and named slots have separate ledgers, history, planner drafts, screenshot queues and Undo. Switching slots does not move any data.

Guest sheets keep their ledger changes, inbox and simulator draft in memory. **Load mine** returns to the tab's selected save. **Save as mine** shows the destination before writing. Backups export one slot's ledger and inventory history, without the slot's name or ID.

## Migration and recovery

The default store's first read migrates a valid `bh:hero-gear:v1` save, even when another tool accesses the store first. It retains gear, resource balances, XP parts and preferences. The original entry remains unchanged. Named slots never read that entry. Invalid legacy saves, corrupt unified saves, future schema versions and storage failures do not replace the saved bytes with defaults.

`exportJSON()` exports the whole player ledger with its inventory history beside it, as a top-level `history` (`{ schemaVersion: 1, entries }`, see [Inventory history](#inventory-history)). The existing export button downloads `kingshot-player.json`. `importJSON(data, engine, expectedRevision)` validates a unified save before replacing it. It also accepts the old hero-gear format and updates only hero equipment, resources and preferences. A valid file history replaces the local history; a malformed history or unknown history version changes nothing. A file without `history` preserves the local history and records the import like any other write. `backup()` returns the same object that `exportJSON()` serialises. Save-file undo uses that backup. Hero gear reset affects only that tool's equipment, resources and preferences.

Screenshot imports write only confirmed fields. The history records the original file's SHA-256, timestamp, source type and before/after values. `applyImport(record, expectedRevision, true)` writes the record and its fields in one revision, with `screenshot` provenance and the record's `importId`. It returns the data needed by `undoImport`, which restores only fields that still match the import. Unrelated later writes stay in place.

| Source type | Record fields |
| --- | --- |
| `backpack` | `inventoryDelta` |
| `hero-gear` | `itemDelta` |
| `pets` | `petDelta` |
| `governor` | `governorGearDelta`, `governorCharmsDelta` |
| `bonus-overview` | `overviewDelta` |
| `capture` | `inventoryDelta`, `itemDelta`, `governorGearDelta`, `governorCharmsDelta`, `heroesDelta`, `mastersDelta`, `researchDelta`, `islandBuffsDelta` |

Screenshot delta entries are `{ before, after }`, keyed by the item, piece, slot or row. For pets, a level marks the pet tamed and retains its Advance only if the level is unchanged. A confirmed screenshot cannot overwrite its previous import. A Bonus Overview file can add complete rows if those rows were not previously recorded for that hash. Battle Details go to the simulator draft and do not enter ledger history or backups. See [File import](SCREENSHOT-IMPORT.md).

Capture delta entries can also carry an ISO `observedAt`. Capture provenance keeps that time separate from the save time in `at`. The capture hash comes from redacted observations rather than the original bytes. A repeat save can confirm other fields from the same capture, but cannot save a field that its record already contains. Undo removes the receipt only for a field that it restores. No recording, account name or filename enters the ledger or its backups.

## Inventory history

Every committed write also appends confirmed inventory changes to a separate key, `bh:player-history:v1` (`{ schemaVersion: 1, entries }`). An entry is `{ at, id, before, after, source }`: the save's `updatedAt`, the inventory id, the confirmed amount before (`null` when it was unknown) and after, and the write's provenance source. Becoming unknown is not recorded, and nothing outside `inventory` is. Entries from the last 28 days are kept whole; older ones fold to the first and last change per id per UTC day, and the log keeps at most 8,000 entries. The history is written after the save and inside its own `try`, so a full or failing storage never blocks a save, and an unreadable history starts again empty. `history(id)` returns the entries, oldest first, optionally for one id.

It travels with the save file (see [Migration and recovery](#migration-and-recovery)). The Upgrade priority page's savings section reads it for daily income rates and projections to the next KvK prep or Strongest Governor (see [UPGRADE-PRIORITY.md](UPGRADE-PRIORITY.md#savings)).

## Validation

Run `node .dsh/player-ledger-check.cjs`, `node .dsh/import-destinations-check.mjs` and `node .dsh/hero-gear-check.cjs`. Site CI also builds Eleventy and checks same-page notifications, cross-tab balances, export, rejected future-schema files, import, undo and reload.
