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
| `.dsh/kvk-planner-check.cjs` | The save sections, the arithmetic, the wiring and every `kvkp.*` key in all ten dictionaries |

## Sections

- **Points** is `TownCentre.forLedger(store).best(event)`. Each holding counts once, on the day that it scores most, so the page always agrees with the Town Centre. The day bars come first. Below them, a route table groups the same lines (troops, research, buildings, hero stars and widgets, hero gear, governor gear and charms, masters, pet refinement) with a bar for each route's share and what stays after the event, from the plan that the matching page uses. Research names the Research plan instead of repeating it, so the page does not load the research tables. The missing counts and the line-by-line table sit in two closed folds, because the Town Centre already shows both in full.
- **Fix first** is one sentence per finding, in this order: a pet waiting at its level cap for an Advance; Taming Marks held while a pet is open to refinement; tamed pets past level 10 whose refinement is not recorded; the troop that the priority puts first when it is not the strongest; the troop that the priority puts first when it has the least refinement; and a Spare or Skip hero, master or pet ahead of a Lead one. A Skip pet is left out of the Advance check. The engine's two `pair` findings are not listed as sentences. They mark the matching cells of the Bonus Overview grid below the list, which shows each troop's four stats as square-root bars with the priority picker beside it.
- **Your priorities** sets Lead, Keep up, Spare or Skip for each owned hero, unlocked master and tamed pet, with where it stands and its next step. Hero gear is not listed, because gear belongs to a troop type and moves freely between heroes. Widgets are hero-specific and appear with the hero's stars. Amadeus and Helga take only their own shards, so their rows say so.
- **Pet refinement** records each tamed pet's six slots and the Taming Marks held, adds the slots into account totals per troop and shows what the marks score.

## Stat weights

Stats follow the battle simulator, as the Research plan does. Attack multiplies with lethality and defence with health, so +1% on a stat whose Bonus Overview total is T% is worth 1 ÷ (100 + T) of its pair. Troops are weighted by the hero gear priority profile saved with the player's hero gear (Bear first until one is saved). The page's priority picker changes the view only.

## Refinement

From pet level 10, each pet has six refinement slots: lethality and health for each troop type. The game adds every pet's slots into the account's stats, so they are already part of the Bonus Overview. Each roll spends one Taming Mark. An Advanced Taming Mark scores 15,000 in KvK prep (days 3 and 5) and Strongest Governor (days 3 and 7); a Common Taming Mark scores 1,150. Only kept refines score.

The page records the percentage in each slot and nothing else. Two questions block anything more and need checking in game:

1. Kingshot Guides describes five value colours per slot (grey, green, blue, purple and gold), while Kingshot Mastery describes six grades (Common to Legendary). Their maximums agree up to purple (Epic) and gold (Mythic), but Mastery adds a Legendary maximum above them. The number of colours and the top maximum per pet must be read from the Refine screen.
2. Neither guide publishes roll odds, so the page cannot plan how many marks a slot needs.

## Save

See `pets.refine` and `preferences.kvk` in [PLAYER-LEDGER.md](PLAYER-LEDGER.md).
