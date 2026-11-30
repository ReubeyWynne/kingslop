# KvK planner

The KvK planner (`kvk-planner/`) reads the shared player save as an account and plans KvK prep or Strongest Governor around it. It answers what the account is built for, what +1% of each stat is worth for those roles, what to hold for what is coming, what to stop feeding, which moves build the account for good, and what they score. It is a tool page outside the page ring, so the ledger drawer links it, as it does Upgrade priority and the Town Centre.

## Shape

| Piece | Role |
| --- | --- |
| `js/kvk-account.mjs` | The account reading: `army`, `build`, `infer`, `mix`, `values`, `bear`, `roulette` and `holds` |
| `js/kvk-plan.mjs` | The points: `keep` splits the Town Centre's best lines into routes with what each leaves for good |
| `js/pet-refinement.mjs` | Pet refinement: each pet's slots, bands and caps, and what Taming Marks score |
| `js/pages/kvk-planner.mjs` | The page's Alpine controller (`x-data="kvkPlanner"` on `<main>`) and its English words |
| `kvk-planner/index.html` | The sections, How it works and Sources |
| `css/kvk-planner.css` | Herald's Brass (`#E2D46E`, dim `#B0A44E`) and the page's layout |
| `_data/kvk_stat_values.json` | Stat values from the battle simulator, written by `.dsh/kvk-stat-values.mjs` |
| `_data/pet_refinement.json` | The refinement bands, the level that opens each one, and each group's caps |
| `.dsh/kvk-planner-check.cjs` | The save sections, the account reading, the routes, the wiring and every `kvkp.*` key in all ten dictionaries |

## Sections

- **Your account** shows the Town Centre level, the troops, the gems and the Mythic General Shards from the save. A table gives each troop type's build as pips: troop count, red hero gear, average charm level and average governor gear level. A one-line verdict names the roles that the save points to, and a fold lists the evidence. The player can change the roles (Bear lead, Rally lead, Garrison lead, Joiner), the focus (More Bear, As my save reads, Towards PvP) and the spending from here (Less, The same, More). These choices are saved in `preferences.kvk.plan`.
- **What +1% is worth** is a troop-by-stat grid out of 10, with a bar that shows how the roles mix the four fights. When Bear lead is on, cells show how much Bear damage more archers and +1% archer attack add, and a fold sets the number of Bear rallies.
- **Hold and stop** lists what to keep back (Mythic General Shards for the next generation's heroes, Truegold for the next TG level, gems past the roulette) and what runs ahead of the roles (governor gear or red hero gear on a troop type worth less than 0.6 times the best one).
- **The plan** ranks the event's routes by what they build for the chosen roles, then by points. Each move shows its days and what stays after the event. Train troops also shows the Bear damage that the new archers add.
- **Points** is `TownCentre.forLedger(store).best(event)` plus the Hero Roulette. Each line counts once, on the day that it scores most, so each day bar adds up to the total and the page always agrees with the Town Centre. Each bar is stacked by route. The missing counts and the line-by-line table sit in two closed folds.

## Roles

`infer(snapshot)` reads the roles from the Bonus Overview and the charms. The save reads as a Bear lead when archer attack plus lethality is at least 1.08 times every other troop's pair, or when archer charms average at least one level above the rest. It reads as a Garrison lead when infantry defence plus health leads every attack pair, and as a Rally lead when the attack pairs are within 8% of each other and Bear lead is off. Joiner is always on, because everyone joins rallies.

## Stat values

`.dsh/kvk-stat-values.mjs` runs the battle simulator on one reference account: a Bear-lead player on server day 184, at T10 and TG4. It measures four fights.

| Fight | How it runs | Value of +1% |
| --- | --- | --- |
| Bear Trap | The exact Bear model, with the army split over 7 rallies | % more Bear damage |
| Rally lead | Full rounds with hero skills, widgets and four joiner skills, against a garrison | Change in survivors as a share of the army |
| Garrison | The same, defending against a rally | The same |
| Home defence | The same, defending with the home army and no joiners | The same |

Each side's troop mix in the three PvP fights is the best one that a 10% sweep finds, alternating twice between the sides. So the values do not depend on the mix in any battle report. Each value is averaged over three seeds of 3,000 battles each, 469,800 battles in all. The page scales each fight so that its best stat is 10, then mixes the fights by role: Bear lead adds Bear Trap, Rally lead adds rally, Garrison lead adds garrison, and home defence is always present. Joining adds nothing, because a rally fights with its leader's stats. Focus and spending tilt the mix towards Bear or towards the PvP fights.

## Bear Trap

Players split their army evenly over their Bear rallies, with a token 1,000 infantry in each so that skills activate. No rally holds more than 100,000 troops. `bear(troops, rallies)` gives each rally's troops, the room left under the cap, and the damage gain from more archers. Damage grows with the square root of each troop type's count, so extra archers first fill the spare room and then push cavalry out.

## Hero Roulette

Each spin scores 8,000 points on days 2 and 3 of KvK prep, up to 150 spins a day, so at most 300 spins score. Chests count spins across all heroes, at 5, 15, 35, 70 and 120 spins. Players get one free spin each day, and each Lucky Chip is another. Paid spins cost 1,500 gems, or 13,500 for ten. `roulette(snapshot, spending)` stops at 120 spins unless spending is More, and then it spends the gems up to 300 spins.

## Refinement

The Pets page records refinement (`pets/#refinement`, `x-data="petRefinement"` in `js/pages/pet-den.mjs`), and a capture import fills it. From pet level 10, each pet has six refinement slots: lethality and health for each troop type. The game adds every pet's slots into the account's stats, so they are already part of the Bonus Overview. A Refine costs one Common Taming Mark and an Adv. Refine one Advanced Taming Mark, and each one rerolls all six slots. An Advanced Taming Mark scores 15,000 in KvK prep (days 3 and 5) and Strongest Governor (days 3 and 7); a Common Taming Mark scores 1,150. Only kept refines score.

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

The widget takes a slot as the screen shows it (`4.71/6.03`) and stores `[value, cap]`. A value typed alone keeps the cap already saved, as long as it still fits under it. Each slot shows a bar from 0 to its cap and its band. Each pet shows the highest band that its level opens.

The site does not plan marks per slot. The client has a roll table for each group, band and mark, but the server does the rolling, and how a roll turns into a percentage is not confirmed. The client also has no roll tables for Legendary or for the last two groups.

## Save

See `pets.refine` and `preferences.kvk.plan` in [PLAYER-LEDGER.md](PLAYER-LEDGER.md).
