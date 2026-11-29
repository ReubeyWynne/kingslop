# Governor gear and charms

`governor-gear/` plans governor gear and charm upgrades on a sheet of its own, so an R4 can answer someone else's question and send them the link without touching their own save. It is milestone 5 of [ROADMAP.md](ROADMAP.md).

## Data

`_data/governor.json` holds both tables, checked on 9 October 2026:

- **Gear:** 58 steps per piece, Green 0★ to Red T6 3★, costed in Satin, Gilded Threads and Artisan's Vision. Six pieces, two per troop, share one table; each gives attack and defence to its troop.
- **Charms:** 22 levels per charm, costed in Charm Guides and Charm Designs. Eighteen charms, three on each gear piece, share one table; each gives health and lethality.

Each row is the price of one step, the cumulative stat once it is reached, the governor score at that level and the `sources` that agree on its materials. The tables were compared row by row across Kingshot Data, KS h5joy, Kingshot Scout, the Kingshot wiki, KingShot Guide and Kingshot Optimizer. Every row agrees across at least two of them, except gear Red T6 3★, which only Kingshot Optimizer lists; the page marks it ◇. Rows where a single table disagrees with the rest (KingShot Guide's Blue 2★ to Purple 1★, h5joy from Red T2 3★) were left out of that row's sources.

Governor score comes from Kingshot Data, which rounds to three significant figures. It has no score for gear Red T6 3★ or charm level 22, so plans that reach them show no score.

Set bonuses appear in only one table and are not modelled.

## Planner

`js/governor-engine.mjs` is pure and runs under Node for checks. Levels are indices: 0 is not crafted (or no charm), and index n is the nth table row.

- **plan:** one step at a time, the affordable next level with the most gain for the share of the starting bag it uses. Gain is the stat rise weighted by the troop profile, or the governor score rise for the score profile. Ties go to the heavier troop, then the lower level, then table order. Gear and charms use different materials, so they are planned separately. Unset pieces are left out, never treated as zero.
- **Troop weights** multiply each step's stat gain by its troop (infantry : cavalry : archers). The priority profiles are Hero gear's, with the same names, order, labels and default (owner, 2 Nov: "profiles should be consistent across hero gear and gov gear"). `profiles` in `_data/governor.json` holds them in Hero gear's form, per troop [lethality, health], and `governor-check` asserts it equals `PROFILES` in `js/hero-gear-engine.mjs`. Gear attack counts with the lethality weight and defence with the health weight, as on Hero gear; charm lethality and health with their own. Every governor piece and charm gives its pair at the same percentage, so the troop weight here is lethality plus health:

  | Profile | Weights | For |
  | --- | --- | --- |
  | `bear` (default) | 1 : 1 : 3 | Bear Hunt every two days pays back in hammers, so archers lead at about three times; infantry stays level with cavalry because it still carries Vikings, Alliance Championship and more (owner, 30 Oct) |
  | `growth` | 2.2 : 0.6 : 2.1 | Hero gear's Early growth |
  | `combat` | 2.2 : 1.6 : 1.9 | Hero gear's Early combat |
  | `gen4` | 2.6 : 1.6 : 1.8 | Hero gear's Generation 4+ |
  | `garrison` | 2.8 : 1.1 : 1.9 | Hero gear's Garrison lead |
  | `equal` | 2 : 2 : 2 | Hero gear's Equal stats |
  | `score` | — | the most governor score, for an event day (Governor gear only: hero gear has no score) |
  | `custom` | the player's, 0 to 10 in tenths | a hero meta or any other plan; a troop at 0 never moves |

  Priority is the same select as on Hero gear (`_includes/priority-options.html`, shared), and the weights sit in the same "Advanced: custom weights" fold (`#weights`) at the foot of the answer; picking Custom opens it. Typing a weight makes them custom (preference `weights`, `"1:0.5:3"`; `w=1_0.5_3` in a link). Older saves and links keep working: `goal: 'score'` reads as the score profile, and the retired `even` and `defence` as custom weights of 1 : 1 : 1 and 1 : 0.5 : 0.7.
- **reach:** Cost to reach. Each item with a goal goes to that goal, and an item whose goal is its current level stays where it is. The planner spends up to `scale` times the bag on the rest, less what the goals cost. The scale is the `budget` preference (`'1'`, `'1.5'`, `'2'`, `'3'` or `'5'`, default `'2'`; `b=` in a link), and each material's budget is rounded down to a whole number. A power spike is a planned step worth at least a tenth more for its materials than the level before it on the same item, by the value the planner ranks with. Plan steps carry `value` and `before` (the previous level's value) for this. `spikes` lists the items that take one. Under Bear first and the other stat profiles, every step gains about the same percentage, so a spike comes only from a cheaper level. Under the score profile, the score jumps at Gold T3, Red and each Red tier.
- **chestSplit:** With what I have, with Harvest Custom Chests. Each chest gives one reward of the player's choice: 2,500 Satin, 25 Gilded Threads, 5 Artisan's Vision, 4 Charm Guide or 4 Charm Design (`data.chest.rewards`). The sixth choice, 3 × 1h General Speedup, is not a governor material, so it is never picked. `chestSplit(state, bag, chests, options)` finds how many chests to open as each material so that `plan` gains the most from the bag plus the rewards. It opens no more chests than that gain needs, so a chest that buys nothing stays closed. The search is a coarse grid refined by moving, adding and dropping smaller groups of chests, as Hero gear's `chestSplit` is. Gear and charms are planned apart, so each half of a split is valued once and remembered.
- **chestCover:** Cost to reach, with chests. Each chest opens as the material whose shortfall it covers the largest share of, until nothing is short or no chest is left.
- **readGoals / writeGoals:** goals as one string in `gov=`'s form, a level per gear piece then per charm, with `.` where the planner chooses. They are saved as the `goals` preference and carried as `g=` in a link.
- **toTarget:** materials to bring every set piece, or one troop's (`{ troop }`), to a level, the levels that reaches, and what is still missing from known balances.
- **events:** event days in `_data/event_rules.json` that score "Governor Gear/Charm max score +1", with the score gain multiplied by that day's rate. These are estimates.

`js/pages/governor-planner.mjs` holds the page's Alpine controllers: `govPlanner` for the answer and `govSheet` for the section (the loose leaf, the bag's ink and seal, and screenshots read by the import dock). `js/pages/governor-profile.mjs` is the shared profile (see Page). `js/governor-sheet.js` says what a sheet holds for the share link. Materials use `ledger-form`.

## Sheet and links

Without a link the page works on the player's save and every edit saves as it goes, as Hero gear does. A link (`?gov=…`), `?guest` or Start blank puts it on a sheet through the shared guest sheet (`js/page-sheet.js`, see INTERACTIONS.md "Sheets"): `js/governor-sheet.js` describes the governor link to it, and every module on the page (profile, planner, materials, the import dock) uses the sheet's store until Save as mine.

`Governor.encodeLink(sheet)` and `Governor.readLink(search)` carry a sheet in the address: `gov=` is 24 characters, one per gear piece then one per charm in table order (`0`–`9`, `a`–`z`, `A`–`Z` for the level, `.` for not set); `bag=` holds the five materials in table order joined by `.` (blank is not counted), then the Harvest Custom Chests as a sixth value, which is left off when blank so that a five-value link stays valid; `p`, `gt` and `ct` carry the troop profile and targets only when they differ from the defaults. A link that cannot be read falls back to a sheet copied from the save and says so. In-game chat takes 512 UTF-16 units; the fullest possible sheet is 143 characters with `https://dey.ci`, and `governor-check` keeps it under 160 so later additions still leave room.

On a sheet every edit rewrites the address with `replaceState`, so the address is always the share link; on your save the address stays clean. Your save needs no bar. On a sheet a slim notice at the top of the planner says which it is (a shared sheet, a blank sheet, or an unreadable link) with Save as mine and Load mine beside it; Copy share link and Start blank are small links under the materials. The notice, the links and the confirm dialog come from `_includes/page-sheet.html` and sit inside the planner section, whose root lists both `governor-sheet` and `page-sheet`, outside the nested ledger-form and planner modules. Load mine and Start blank reload the page on the other kind of sheet. The screenshot upload sits above the profile. Save as mine asks first, then replaces the governor levels and choices in the save and goes back to it; a material the sheet has not counted keeps the saved number. The upload box, workspace, tabs, bill strip and folds are `css/sheet.css`, shared with Hero gear; the notice and links are `css/page-sheet.css`. The page carries no next-step note and no empty state.

## Page

One column on a phone, two on a wide screen, no tabs between the gear and the answer and no box that scrolls, so a screenshot holds both.

- **The governor** is `_includes/governor/profile.html` with `js/pages/governor-profile.mjs` and `css/governor-profile.css`, the same component the Town Centre's Governor shelf uses: the in-game arrangement (hat, armour and ring on the left; amulet, trousers and staff on the right; gear and charm score between), each piece as its card with stars, its level, and three charms drawn with the game's charm art, where shape is the level and colour the troop (green infantry, blue cavalry, yellow archer), the level number small beside each. Tapping a piece opens one editor for the piece and its charms. "All gear" and "All charms" sit right under the board and apply as soon as a level is picked. The controller writes whatever store the page works on: the sheet here, the save on the Town Centre.
- **The answer** asks one of two questions. "With what I have" spends the bag by the chosen troop profile; "Cost to reach" shows where up to twice the bag takes each piece by the same priority, and the bill shows what that needs and what is short. In this mode each row's end level, and each charm's, is an ink-well select (`select.gov-goal`). The planner's pick shows in ghost ink as its first option, and every level from the current one up follows. Picking a level sets a goal for that item, and picking the ghost option again clears it. A piece or charm whose plan takes a power spike carries the best-day mark (❧). The priority orders both questions. Either way it shows each piece once, gear from → to and each charm from → to (pieces that do not move are dimmed), then one bill: what it spends and leaves, or what it needs and what is still short, the governor score gained, and the event points table (`js/event-points.js`, the same table as Hero gear's): a row for gear and a row for charms, a column each for KvK prep, Strongest Governor and Alliance Brawl, each cell the best day's points with the day under it. A dash is an event that does not score that kind; a ? would be a day that scores it without a published rate. Gear on KvK prep day 5 (Power Boost) is 36 a point, read from the in-game event list (owner's screenshots, 2 Nov 2026); charms are 70 on prep days 1, 3 and 4. Each moved gear piece shows its percentage gained, small, at the end of its name line. Beside the score, a tap-to-name mark (`#governor-gain`) shows the largest gain, and tapping it lists the attack and defence, and the lethality and health, that each troop gains. There is no step queue. The `gearTarget` and `charmTarget` preferences, and `gt` and `ct` in a link, are still read for older saves and links, but nothing uses them.
- **The Needs bill** in Cost to reach carries the budget as an ink-well in its heading ("within 2× your bag", in ghost ink until you pick one). Under each material, a ruled bar fills with the share of the need that the bag covers. The scarcest material of gear, and of charms, is drawn in full signal, and a covered need in a plain rule, so a material that runs out sooner than the others for its use stands out. A covered need says how many are spare.
- **Harvest Custom Chests** are counted in the bag beside the materials (`inventory.harvest-chest`). When the bag holds chests, a strip under the bill shows how many the plan opens as each material and what they give, and a tile for the chests that stay closed. The bill counts their rewards in what is spent, left and short. Marking gear or charms applied opens that kind's chests, adds their rewards and spends the cost, and undo closes them again.

- **Read a Governor Profile screenshot** sits above the profile: pick, drop or paste a shot (a paste works anywhere on the site) and the site's import dock reads it. It is known by its cards and read by matching this page's own art: each card's tier, grade badge and stars, and each charm's outline, look and size against its troop's 22 charms. The dock shows each card and charm cut out beside the level read, flags the unsure ones, and on apply writes whatever the page is working on (your save, or the sheet from a link); undo puts it back. See step 15 of [SCREENSHOT-IMPORT.md](SCREENSHOT-IMPORT.md).

Art is game artwork listed in [img/governor/SOURCES.md](img/governor/SOURCES.md); each gear card is the zero-star art for its tier and grade, and the stars are drawn on it.

## Ledger

Saved levels live in `governorGear.pieces` and `governorCharms.slots` of the shared ledger, with provenance per item. A section stays `unsupported` until the first level is set. Planner choices live in `preferences.governor`. See [PLAYER-LEDGER.md](PLAYER-LEDGER.md).

## Checks

- `node .dsh/governor-check.cjs`: table shape and totals, plans and troop profiles, targets, event rates, sheet links, ledger validation, dictionaries and that every card and gem image exists.
- `node .dsh/governor-ui-check.cjs` after a Jekyll build: the shared profile and its editor, charm art, set all, the answer under Bear first and custom weights with a troop at 0, cost to reach with a goal set and cleared, no inner scroll, saving as you go, the share link, start blank and load mine, a visitor opening the link and saving it as theirs, an unreadable link, the page's own upload area, a Governor Profile screenshot dropped there, read through the dock onto the governor and undone, RTL and phone widths.
- `node .dsh/governor-ocr-check.cjs` after a Jekyll build: every screenshot in `.dsh/governor-fixtures/` read against its `truth.json` (no confident misread, 95% or better right) and the Governor Gear screen turned away. `--signatures` prints the charm outlines behind `SEEN` in `js/governor-ocr.js`.

Page copy is English in every language, like hero gear; navigation, the home card and the deck cover are translated into all 17.
