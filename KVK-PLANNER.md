# KvK planner

The KvK planner (`kvk-planner/`) reads the shared player save and answers four questions for KvK prep or Strongest Governor. It shows where the save scores, what that spending leaves the account for good, what holds the account back, and how the player ranks their heroes, masters and pets. It is a tool page outside the page ring, so the ledger drawer links it, as it does Upgrade priority and the Town Centre.

## Shape

| Piece | Role |
| --- | --- |
| `js/kvk-plan.mjs` | Pure engine: `refinement`, `priorities`, `keep`, `weights`, `overview` and `bottlenecks` |
| `js/pages/kvk-planner.mjs` | The page's Alpine controller (`x-data="kvkPlanner"` on `<main>`) and its English words |
| `kvk-planner/index.html` | The sections, How it works and Sources |
| `css/kvk-planner.css` | Herald's Brass (`#E2D46E`, dim `#B0A44E`) and the page's layout |
| `_data/kvk_planner.json` | The refinement guides cited under Sources |
| `_data/pet_refinement.json` | The refinement bands, the level that opens each one, and each group's caps |
| `.dsh/kvk-planner-check.cjs` | The save sections, the arithmetic, the wiring and every `kvkp.*` key in all ten dictionaries |

## Sections

- **Points** is `TownCentre.forLedger(store).best(event)`. Each holding counts once, on the day that it scores most, so the page always agrees with the Town Centre. The day bars come first. Below them, a route table groups the same lines (troops, research, buildings, hero stars and widgets, hero gear, governor gear and charms, masters, pet refinement) with a bar for each route's share and what stays after the event, from the plan that the matching page uses. Research names the Research plan instead of repeating it, so the page does not load the research tables. The missing counts and the line-by-line table sit in two closed folds, because the Town Centre already shows both in full.
- **Fix first** is one sentence per finding, in this order: a pet waiting at its level cap for an Advance; Taming Marks held while a pet is open to refinement; tamed pets past level 10 whose refinement is not recorded; the troop that the priority puts first when it is not the strongest; the troop that the priority puts first when it has the least refinement; and a Spare or Skip hero, master or pet ahead of a Lead one. A Skip pet is left out of the Advance check. The engine's two `pair` findings are not listed as sentences. They mark the matching cells of the Bonus Overview grid below the list, which shows each troop's four stats as square-root bars with the priority picker beside it.
- **Your priorities** sets Lead, Keep up, Spare or Skip for each owned hero, unlocked master and tamed pet, with where it stands and its next step. Hero gear is not listed, because gear belongs to a troop type and moves freely between heroes. Widgets are hero-specific and appear with the hero's stars. Amadeus and Helga take only their own shards, so their rows say so.
- **Pet refinement** records each tamed pet's six slots and the Taming Marks held, adds the slots into account totals per troop and shows what the marks score.

## Stat weights

Stats follow the battle simulator, as the Research plan does. Attack multiplies with lethality and defence with health, so +1% on a stat whose Bonus Overview total is T% is worth 1 ÷ (100 + T) of its pair. Troops are weighted by the hero gear priority profile saved with the player's hero gear (Bear first until one is saved). The page's priority picker changes the view only.

## Refinement

From pet level 10, each pet has six refinement slots: lethality and health for each troop type. The game adds every pet's slots into the account's stats, so they are already part of the Bonus Overview. A Refine costs one Common Taming Mark and an Adv. Refine one Advanced Taming Mark, and each one rerolls all six slots. An Advanced Taming Mark scores 15,000 in KvK prep (days 3 and 5) and Strongest Governor (days 3 and 7); a Common Taming Mark scores 1,150. Only kept refines score.

Each slot sits in a band: Common, Uncommon, Rare, Epic, Mythic or Legendary. The Refine screen shows a slot as `value/cap`, and the cap names the band. The caps come from the client tables of game version 1.14.27, where refinement is called "wash". They are in `_data/pet_refinement.json`. Each pet belongs to one of seven refinement groups, and the bands open at pet levels 10, 20, 30, 40 and 50, with Mythic and Legendary both at 50. The table below lists the cap of each band for each group.

| Pets | Common | Uncommon | Rare | Epic | Mythic | Legendary |
|---|---|---|---|---|---|---|
| Gray Wolf | 1.01 | 2.01 | 3.35 | 4.69 | 6.70 | 8.70 |
| Lynx, Bison | 2.01 | 4.02 | 6.70 | 9.39 | 13.41 | 17.40 |
| Cheetah, Moose | 3.02 | 6.03 | 10.06 | 14.08 | 20.11 | 26.00 |
| Lion, Grizzly Bear | 4.36 | 8.72 | 14.53 | 20.34 | 29.05 | 38.00 |
| Giant Rhino, Mighty Bison | 6.70 | 13.41 | 22.35 | 31.28 | 44.69 | 58.00 |
| Great Moose, Alpha Black Panther, Regal White Lion, Ironclad War Elephant | 7.37 | 14.75 | 24.58 | 34.41 | 49.16 | 63.90 |
| Ironclad War Bear | 8.72 | 17.43 | 29.05 | 40.67 | 58.10 | 75.50 |

Seven Refine screens read on 30 Nov 2026 match these caps. Titan Roc shares the last group in the client tables, but the site does not list that pet yet.

The page takes a slot as the screen shows it (`4.71/6.03`) and stores `[value, cap]`. A value typed alone keeps the cap already saved, as long as it still fits under it. Each slot shows a bar from 0 to its cap and its band. Each pet shows the highest band that its level opens.

The page does not plan marks per slot. The client has a roll table for each group, band and mark, but the server does the rolling, and how a roll turns into a percentage is not confirmed. The client also has no roll tables for Legendary or for the last two groups.

## Save

See `pets.refine` and `preferences.kvk` in [PLAYER-LEDGER.md](PLAYER-LEDGER.md).
