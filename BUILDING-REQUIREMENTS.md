# Building requirements

`buildings/` answers "what does it take to get this building to that level?", such as Town Center 2 → 3 (House 1 at level 2, 860 wood with the House steps). It is a tool in the page ring, after Pets, with its own sandstone hue and a keep-and-hoist cover (DESIGN.md), a card on home, and a link on the Town Centre's Buildings shelf. Its data and scripts load only on this page.

## Shape

| Piece | Role |
| --- | --- |
| `_data/building_paths.json` | Every level of the 20 upgradable buildings: `needs` (`[building, level]`, a numbered copy such as House 1 as a third item, a single-level building such as the Hero Hall with no level), `cost` of that one step, base `time` in seconds, `unverified` cells, `sources`. Generated with `_data/buildings.json` by `python3 .dsh/build-buildings.py` |
| `js/building-paths-data.liquid` | Publishes it as `window.BuildingPaths`, on this page only |
| `js/building-paths.mjs` | Pure engine: `plan`, `rank`, `encode`/`decode` for links. The rank uses the shared Kingshot building rules. |
| `js/building-paths-sheet.js` | The levels on the shared guest sheet (`js/page-sheet.js`): guest mode and `have=` links |
| `js/pages/building-paths.mjs` | The page's Alpine state (`x-data="buildingPaths"` on `<main>` in `buildings/index.html`): the goal tiles, the plan, the level grid and construction speed |
| `css/buildings.css` | Page hue (terracotta) and layout |

`_data/buildings.json` stays the planner's table (nine buildings, two-source costs only). This file keeps every prerequisite and every cost, and names a cell only one source gives in `unverified`; the page marks those with †. Houses, the Clinic, the resource buildings, the Barricade and Defense Tower and every level past TG 8 are Kingshot Optimizer only.

## The plan

`plan(data, goals, have)` takes one goal `{ building, level }` or several, and the levels the reader has given. Several goals make one plan: their prerequisites are shared and each step is counted once, prerequisites go first and the goal buildings last, in the order given. Two goals on one building keep the higher level; a goal already met drops out, and the plan is `met` when all are.

1. **Quick answer first.** Each goal building is assumed one level below its goal. Every other building is assumed at the least the city can hold: the closure of what the goal building's current level, and each level given, needed on the way. So a goal answers at once with nothing entered, and an assumption never adds work the reader's own city already proves done.
2. **What it takes.** From there the plan raises each building until every step up to the goal has its prerequisites, recursively, and lists every step. A step goes once its prerequisites are reached; prerequisites go before the goal building, in the order first named. A step whose prerequisite no source lists stays as blocked rather than dropped.
3. **Refining.** Each building in the plan is one card: its art, the reader's level (dashed and marked `?` while assumed), the level it must reach, and that run's cost and time. Tapping a level opens one small grid of levels in place of a long select: buildings past level 30 get a tab for 1–30 and one per TG, so any level is at most two taps away and the grid never scrolls on a phone. A prerequisite card says which step needs its top level (Embassy TG 4 "for Command Center TG3-1"), and a goal card names the prerequisites it pulls that high ("needs Embassy TG 4"), so when a goal's total jumps by more than its own card, the reader sees where the rest went (`plan(...).why`). A level set high enough stays listed with a tick, so it can be set back; "not sure" forgets it. Construction speed is optional; without it times are base times.

The goal is a row of building tiles (all 20, art from `img/buildings/`, see its `SOURCES.md`): a tap opens that building's goal level grid (adding it to the goal first if it was not in it), the grid has **Remove from goal** once there are two goals, and the tile badge shows the goal level. The answer (headline, totals, time) is pinned to the foot of the screen while the cards scroll under it, and never takes more than a third of the screen: on a phone the headline is held to two lines (the whole of it in its tooltip), and anything past a third, such as the open event points, scrolls inside it. Each card that still has work carries a ✓ button that accepts the upgrade as done: it sets the building to the level the plan needs (into the save, or the guest copy), and the plan shrinks by it.

Totals add every step's cost; times are per step (each step is its own upgrade) with the construction speed settings below. Saul's Resourceful skill (set under Construction speed, levels 1–5: 3, 6, 9, 12, 15%) takes that share off each step's bread, wood, stone and iron, rounded up per step, never off Truegold or Tempered Truegold; the level rides in the link as `saul=`.

## Construction speed

The **Construction speed** fold builds the time an upgrade really takes, in `BuildingPathsEngine.boost` and `stepSeconds`:

- **The base figure**, either the Construction Speed in the game's Bonus Overview (read with no temporary boost running), or **Add it up** from its parts: VIP (none, VIP 4–8 +10%, VIP 9+ +20%), Saul's construction skill (levels 1–5: +3, 6, 9, 12, 15%; the Saul row shows in both modes because its cost discount always applies, but its speed is only added here) and research with alliance tech as one figure (Tooling Up, Adaptive Tools).
- **Boosts when each upgrade starts** (an upgrade's time is fixed when it starts): the Gray Wolf's Construction Aide (levels 1–5: +5, 7, 9, 12, 15%, `_data/pets.json`), the Chief Minister (+10%, +15%† while the kingdom holds the High King, `_data/troops.json`), the Ground Works decree (+10%), KvK (+5%) and the Double Time decree (−20% time).
- **Pan's Master Architect** (levels 1–5: 2, 3, 4, 6, 8 hours off every new upgrade, after speed bonuses, `_data/masters.json`). Its level comes from the save's Masters (`masters.roster.pan.skills[2]`) until it is set here.

Speed bonuses add up and divide each step's base time; Double Time then multiplies it by 0.8 (Kingshot Optimizer: "applied multiplicatively … on top of the additive modifiers"); Pan's hours come off each step last, never below zero. Pan after Double Time is our reading of "after speed bonuses"; † the High King's construction value is one alliance's report. VIP, Gray Wolf, Ground Works and KvK values match Kingshot Optimizer's building calculator and Kingshot Mastery's VIP table.

## Event points

The pinned answer also says what the plan scores in events, through the shared event points table (`js/event-points.js` over `_data/event_rules.json`). For KvK prep, Strongest Governor and Alliance Brawl it takes the days that pay most for the plan's Truegold and Tempered Truegold (2,000 and 30,000 a piece in prep and Strongest Governor, 1,250 Truegold in the Brawl), and adds the construction speedups that would finish the plan's time at the construction speed set above (30 a minute, 18 in the Brawl). The first figure is what spending the Truegold scores; the second assumes every upgrade is finished with speedups. The answer shows them in the shared table, a column per event with its best days and a row each for Spent and Sped up, inside a fold (`#reqs-points`) that starts closed so the pinned answer stays short on a phone; its summary line carries the most any one event pays ("up to 11.04m"). Truegold and Tempered Truegold counts under 100,000 read exactly (4,332, not 4.3k). Each resource in the total shows what your save holds (`PlayerLedger.confirmed`), marked when it falls short, and the time says how far your construction and general speedups go.

## Save, guest mode and links

Levels set here are the shared save's `buildings.levels` (see `PLAYER-LEDGER.md`), so the Town Centre and Upgrade priority read them. A goal on one of the nine planner buildings can be added to Upgrade priority's goals.

The **Guest mode** switch above the goal tiles reloads the page with `?guest`, which runs it on the shared guest sheet (`js/page-sheet.js`, see INTERACTIONS.md "Sheets"), a copy of the save held in memory: nothing reaches `localStorage` until **Save as mine**, which writes the sheet's levels to the save; switching off reloads without it. The address carries the goals and speed (`?goal=town-center:TG2,barracks:TG2&speed=40&dt=1&pan=5`: the whole speed bonus, Double Time, Pan's level; the first links' `?b=town-center&to=TG2` still open), so **Copy link** sends the goal and each reader sees it against their own levels. **Copy link with these levels** adds `have=embassy:TG1-2,house-1:2`, and such a link opens in guest mode, starting from those levels alone, so the sender's save never shows and the reader's is never touched. In guest mode the address follows every edit. Outside guest mode the last goals (`bh:building-goals`) and the construction speed settings (`bh:construction`; the first single figure, `bh:construction-speed`, still reads) are kept in `localStorage` as a per-device convenience, so the page opens as it was left. A link's speed applies to that visit only until the reader changes it; guest mode never writes either key.

## Checks

- `node .dsh/building-paths-check.cjs`: the generated paths, ranks, the Town Center 3 answer, assumptions, ordering against prerequisites to TG 8, several goals sharing prerequisites, links old and new (Double Time and Pan included), the construction speed model, page wiring and every `reqs.*` and building name key in all 10 dictionaries.
- `node .dsh/building-paths-ui-check.cjs` (after a Jekyll build): the quick answer in view at once, no selects, every card with its art, the level grid fitting a phone without scrolling, refining into the save, a second goal tile added and removed, the guest switch both ways, adding to Upgrade priority's goals, guest links that leave the save alone, the met state, speed, goals and speed settings kept for the next visit (and not overwritten by a guest link), the speed panel, a tap in the page deck's gap opening the middle card, every language at 320px, screenshots in `.dsh/buildings-preview/`.
