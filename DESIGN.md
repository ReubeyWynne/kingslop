---
name: Kingshot, Demystified — dey.ci
description: The Night-Scout's Ledger — Kingshot alliance events, demystified in a dark manuscript voice with one signal hue per event.
colors:
  void: "#0B0E16"
  void-2: "#121726"
  navy: "#1A2B47"
  ink: "#F1E3C2"
  ink-dim: "#C7BC9D"
  ink-muted: "#9D957F"
  amber: "#F5C851"
  amber-dim: "#D3A33E"
  oxblood: "#8C3030"
  hunt-moss: "#AEC878"
  forge-ember: "#E08A3C"
  duel-crimson: "#E05555"
  enemy-steel: "#4E74CB"
  court-amethyst: "#C5A3EE"
  tide-jade: "#5FC8A6"
  tide-jade-dim: "#3E9A7E"
  war-map-blue: "#88A8F0"
  mithril: "#72CBDD"
  banner-rose: "#E68AB4"
  crown-gold: "#F0CE7A"
  crown-gold-dim: "#C69A4E"
typography:
  display:
    fontFamily: "'Cinzel Decorative', 'Cinzel', serif"
    fontWeight: 700
  headline:
    fontFamily: "'Cinzel', 'Georgia', serif"
    fontWeight: 600
  body:
    fontFamily: "'Alegreya', 'Georgia', serif"
    fontWeight: 400
  label:
    fontFamily: "'Alegreya', 'Georgia', serif"
    fontWeight: 700
    letterSpacing: "0.14em"
    textTransform: "uppercase"
rounded:
  none: "0"
  sm: "1px"
  md: "2px"
  lg: "3px"
spacing:
  s: "clamp(1rem, 0.9rem + 0.5vw, 1.3rem)"
  m: "clamp(1.5rem, 1.35rem + 0.75vw, 2rem)"
  l: "clamp(2.2rem, 2rem + 1vw, 3rem)"
  xl: "clamp(4rem, 3.2rem + 4vw, 6rem)"
  measure: "46rem"
components:
  tag-lead:
    textColor: "{colors.amber}"
    typography: "{typography.label}"
  tag-you:
    textColor: "{colors.ink}"
    typography: "{typography.label}"
  rule-num:
    backgroundColor: "{colors.amber}"
    textColor: "{colors.void}"
    rounded: "{rounded.none}"
  toc-active:
    textColor: "{colors.amber}"
  detail-summary:
    textColor: "{colors.amber}"
    typography: "{typography.label}"
  hero-portrait:
    backgroundColor: "{colors.void-2}"
    border: "1px solid {colors.amber-dim}"
    rounded: "{rounded.md}"
  input-field:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
  lang-menu:
    backgroundColor: "{colors.void-2}"
    border: "1px solid {colors.ink-muted}"
    rounded: "{rounded.lg}"
---

# Design System: Kingshot, Demystified — dey.ci

## Overview

**Creative North Star: "The Night-Scout's Ledger"**

The site is a scout's field ledger read by lamplight on a dark night — the ground is a near-black navy (`#0B0E16`), the prose is warm parchment ivory, and every event gets exactly one glowing signal hue that lights the way: gold for the home court, jade for the event cycle, moss for the hunt, amber for the forge, crimson for the duel, amethyst for the court, war-map blue for the simulator, banner rose for the heroes, lapis for the masters, mithril for the gear, laurel for the governor, coral for the pets. You read it like marginalia on a campaign report — rules, proofs, and disclosures set as manuscript notes, not boxes.

It is deliberately **printed, not digitized**: sharp letterpress edges (1–3px radii, never round), ruled data-viz drawn in the world's own grammar (bars, wave rails, bracket ranks, square rule cells), a recurring ❧ fleuron as the brand mark, and drifting ember "dust" motes behind the content. Density is high but the voice stays low — copy reads as a companion explaining the event, with the exact maths tucked behind a disclosure prompt so the page never feels like a chore. **Mobile is the primary target**: the layout, fluid type, and the 46rem measure are all built to be read one-handed during a live event, then scale up gracefully.

**Key Characteristics:**
- Ink-on-night: parchment ivory prose on a near-black navy ground, one signal hue per event.
- Printed, not digitized: sharp 1–3px letterpress edges, never rounded cards.
- Manuscript voice: bold for emphasis, italic only for the marginal-gloss voice; display faces never italic.
- Ruled data-viz: bars, wave rails, and bracket ranks drawn in the manuscript grammar.
- Flat paper: depth by tonal layering and hairlines; shadows only for things that lift off the page.
- The ❧ fleuron: opens active nav, tags, rank titles, and disclosure prompts.

## Colors

One warm signal hue per event, receding ink-on-night neutrals, and a rubrication red for failure. The signal's rarity is the point — it marks what's active, not decoration.

### Primary
- **Antique Gold** (`#F5C851`, dim `#D3A33E`): the signal on the home page and `/motifs/`.
- **Per-Page Signals** (`_data/contents.json`, generated into `css/themes.css` by `node .dsh/build-themes.cjs`):
  - Kingdom group: **Spring Mint** `#52DB8B` (Town Centre), **Signal Carmine** `#EE7690` (Upgrade Priority), **Glacier Teal** `#49CFCB` (Kingdom Timeline), **Island Sky** `#7DBDF0` (The Island).
  - Events group: **Tide Jade** `#5FC8A6` (Event Cycle, with Strongest Governor sections stepping up to **Crown Gold** `#F0CE7A`), **Moss-Verdigris** `#AEC878` (Bear Hunt), **Ember Orange** `#E08A3C` (Vikings), **Duel Crimson** `#E05555` (Swordland), **Siege Citrine** `#CEE35E` (Castle Battle), **Herald's Brass** `#E2D46E` (KvK Planner), **Regal Mulberry** `#EC74CF` (Seasonal nav/pill).
  - Heroes and battle: **Banner Rose** `#E68AB4` (Heroes), **Mithril** `#72CBDD` (Hero Gear), **Lapis** `#A29BF4` (Masters), **Fox Coral** `#F0907A` (Pets), **War-Map Blue** `#88A8F0` (Simulator).
  - Growth: **Mason's Sandstone** `#D8B08C` (Buildings), **Alchemist's Orchid** `#D98FE0` (Research), **Laurel Green** `#86D48A` (Governor Gear), **Court Amethyst** `#C5A3EE` (VIP).
- Every page derives `--void`, `--void-2`, `--amber-dim`, `--ember`, `--chrome`, and `--signal-*` from its single colour entry in `_data/contents.json`. Never write manual `html[data-page="..."]` theme blocks outside `css/themes.css` (except `css/seasonal.css`'s explicit Halloween and Fantasy Theater sub-themes).

### Secondary
- **Enemy Steel-Blue** (`#4E74CB`, dim `#3C5CA6`): the other side in Swordland; **Battle Red** (`#E05555`) is the enemy kingdom in KVK. Used sparingly to name the opponent.

### Neutral
- **Navy-Black Night** (`#0B0E16`): the ground (`--void`).
- **One Step Up** (`#111521` base, tinted 6% per page): `--void-2`, fields and raised surfaces behind content.
- **Kingshot Deep Navy** (`#1A2B47`): `--navy`, the deep accent.
- **Parchment Ivory** (`#F1E3C2`): `--ink`, the prose color.
- **Dim Ivory** (`#C7BC9D`): `--ink-dim`, secondary text.
- **Muted Ivory** (`#9D957F`): `--ink-muted`, tertiary (≥5.4:1 on void).
- **Rubrication Red** (`#8C3030`): `--oxblood`, failure marks and rubrication, never the primary signal.

### Named Rules
**The One Signal Rule.** Each page wears one signal hue (`--amber`). Everything active uses that hue; everything else recedes to ink on night.

**The Ink-On-Night Rule.** Prose is parchment ivory on navy-black night. Never put gray text on a colored background, and never use pure black or pure white.

## Typography

**Display Font:** Cinzel Decorative (with Cinzel, serif fallback) — `--display`
**Mid Display Font:** Cinzel (variable 400–900, with Georgia serif fallback) — `--display-2`
**Body Font:** Alegreya (400/700, true italic; with Georgia serif fallback) — `--body`
**Arabic override:** Amiri body + Aref Ruqaa display (via `html[lang="ar"]`)

**Character:** Roman inscriptional letterforms for display (Cinzel has **no italic**) and a warm serif for prose and controls. Latin and Cyrillic are covered by Alegreya and Cinzel; CJK and Thai fall back to system serif.

### Editorial Scale (`--step-*`)
- **Display** (`--step-4`, `clamp(2.25rem, 1.05rem + 6vw, 4.8rem)`): page `h1` heroes, calibrated to fit on a 320px phone.
- **Section Headline** (`--step-3`, `min(clamp(2.6rem, 2.4rem + 1vw, 3.5rem), 9.6vw)`): section `h2` headings.
- **Subhead & Readouts** (`--step-2` / `--step-1`): prose `h3`, bracket ranks, rule numerals.
- **Body** (`--step-0`, `clamp(1.2rem, 1.12rem + 0.4vw, 1.38rem)`): prose at ≤46rem measure.
- **Gloss & Rail** (`--step--1`, `clamp(1.05rem, 0.98rem + 0.35vw, 1.2rem)`): marginal notes, TOC rail, prose tags.

### Dense-UI Scale (`--ui-*`)
Tool workspaces, tables, chips, and controls take fixed tokens from `css/styles.css` rather than ad-hoc `rem` values:
- `--ui-kpi` (`1.55rem`): KPI strip figures and headline totals (`tabular-nums`).
- `--ui-lg` (`1.3rem`): planner half headings (`.sheet-side > h2`, `.sheet-answer > h2`) and modal dialog titles.
- `--ui-md` (`1rem`): inputs, selects, and primary list rows (16px floor prevents mobile browser zoom).
- `--ui-fold` (`0.95rem`): calculator and `page-notes` disclosure summaries (`details.fold > summary`).
- `--ui-sm` (`0.875rem`): buttons, segmented tabs, scrollable rails, chips, and table cells.
- `--ui-xs` (`0.75rem`, minimum text floor): table column headers, field labels, and `.kicker` micro-captions.

### Named Rules
**The Manuscript Voice Rule.** Emphasis is **bold**, never italic. Italic is reserved for the marginal-gloss voice (`.note`, `.gen-gloss`, `.egg-note`, `.forge-n`, `.paw-trophy`, `.rev`, `.d-formula`).

**The Display Never Italics Rule.** Cinzel has no italic; never italicise display or headline text.

**The Small-Caps Label Rule.** Labels, tags, and prompts are uppercase with wide letter-spacing; body copy stays lower-case.

## Layout

A single centered measure column on a dark field. Prose runs inside a **46rem** (`--maxw`) column; multi-column planners widen to their workspace frame while keeping text blocks within measure.

- **Rhythm:** fluid spacing scale `--space-s/m/l/xl`.
- **Topbar:** 3rem sticky bar (`--chrome`), brand on the start track, `.ev-switch` centered from 1800px up, and compact controls on the end track (`Import`, `❧` contents trigger, language picker; `.kingdom-context` hides below 600px so the page brand fits without truncation).
- **TOC rail:** sticky below the topbar with horizontal scroll and soft edge-fade masks when links overflow on phones.
- **Section carets:** `.section h2::before` sits out of flow in the inline-start margin so multi-line headings stay flush left on every line.

### Named Rules
**The Measure Rule.** Prose never exceeds 46rem.

**The Strip Budget Rule.** The desktop event switcher caps its label type so all languages fit beside the masthead from 1800px up; below 1800px `❧` opens the full contents sheet.

## Elevation & Depth

**Flat paper, lift only what floats.** Depth comes from tonal layering (`--void` → `--void-2` → `1px` hairlines), not drop shadows.

- **Tier 0 (`--void`):** page night ground for prose, headings, and open ledgers.
- **Tier 1 (`--void-2` + hairline, `.surface-panel`):** raised trays, dossier drawers, and secondary fields. Zero drop shadow.
- **Tier 2 (`--shadow-float` + `1px` hairline):** reserved strictly for genuine floats (`dialog.modal-dialog`, `.lang-menu`, `.ledger`, `.page-pill`, `.import-sheet`, `.rpt-sheet`, `.site-guide`, `.toast`, `.egg-note`, and `.hero-portrait`).

### Named Rules
**The Flat-By-Default Rule.** Surfaces are flat at rest. Shadows appear only on genuine floats or active portrait hover halos.

**The Thin-Line + Lift Rule.** Every float pairs a `1px` hairline border with a dark shadow.

## Shapes

Sharp letterpress edges (`--radius-none` `0px` to `--radius-lg` `3px`). Inputs are squared ink lines (`0px`); buttons, chips, and segmented tabs take `2px`; menus and modal dialogs take `3px`. Circular `50%` radii are limited to small status/shared-by dots and `?` badges.

### Named Rules
**The Sharp Edge Rule.** Radius stays 0–3px. Never pill-round a button, chip, tab, or card.

## Components (`css/primitives.css` & `/motifs/`)

Shared controls live in `css/primitives.css` and are demonstrated live on `/motifs/`. Page stylesheets compose these classes and position layout; CI (`.dsh/design-system-check.cjs`) blocks page CSS from restyling primitive chrome.

### Buttons & Disclosures
- **Buttons (`.btn`):** 44px minimum height, `--ui-sm`, `2px` radius, `1px` `--signal-line` outline by default. `.btn-solid` (filled `--amber` with `--void` ink) is reserved for primary modal or form commits. `.btn-prompt` renders a borderless margin prompt with a hover underline. `.btn-danger` marks destructive resets.
- **Disclosures (`details.fold`):** uppercase `--ui-fold` prompt in `--amber` opened by `❧` over a `1px` signal hairline. Every static `<details>` has a stable `id` for deep linking.

### Tabs & Chips
- **Segmented tabs (`.seg-tabs`):** 2–4 equal-width choices in a `1px` hairline bar; active tab (`aria-selected="true"` or `aria-pressed="true"`) gets a `2px` `--amber` bottom rule and `--signal-tint` wash.
- **Scrollable rail (`.tab-rail-wrap > .tab-rail`):** 5+ categories on a single underline rail with horizontal touch scroll and an inline-end fade mask.
- **Chips (`.chip-group > .chip`):** 44px touch height, muted hairline at rest, `--amber` border + `--signal-tint` when pressed.

### Fields, KPI Strips, Tables & Modals
- **Fields (`.field`):** uppercase `--ui-xs` label above either a transparent bottom-ruled `input` (`--ui-md`, `tabular-nums`) or a `--void-2` hairline `select`.
- **KPI strip (`.kpi-strip`):** hairline-divided `<dl>` readout row in `--ui-kpi` `tabular-nums`; `[data-primary]` highlights the lead figure.
- **Ruled tables (`.ruled-table-wrap > .ruled-table`):** uppercase `--ui-xs` headers, `--rule-subtle` row dividers, right-aligned `.num` figures that never shorten, `.sig` signal values, and `tr[data-unknown]` dashed rows.
- **Modal dialogs (`dialog.modal-dialog`):** centered `--void-2` float with `.modal-head` and `.modal-actions`.

### Navigation
- **Topbar & TOC:** every calculator's TOC rail lists its sections and ends with `How it works · Sources & confidence`.

### Calculator frame
- **Calculator first:** every calculator opens with the planner frame Hero gear set: the title and lede, the guest row, then yours beside the answer (`.sheet-workspace`), which become two tabs on a phone. Heroes, Masters and Pets use it for their KvK points, Masters and Pets with a chip for each master or pet you own. On Heroes, Your heroes is the whole roster (by generation and rarity, marking what you own, where you edit each copy) under Your bag, in the wider column, so a hero is shown once on the page; their directories follow below in the frame they had.
- **Two heading sizes, by role:** the display heading for whole page sections (Browse heroes, How it works, Sources), and the small `1.3rem` heading for a planner's halves, with `.sheet-subhead` under it. No third size.
- **The answer is short:** a total, what is still unknown, the event table and the per-item table, ending in the checked line. Explanations sit in How it works.

### Icons
- **Two sizes:** `--icon-tile` (40px) for an item in a strip, bill or bag, and `--icon-inline` (24px) inside a line of text. No other icon size, and no smaller tile on a phone; hide the caption instead.

### Numbers
- **Tiles shorten, tables never do:** a figure in a strip, bill or bag tile reads in the reader's short form from 10,000 (48.2K, 1.58B, three digits), with the exact figure as its title; below 10,000 it stays exact. Tables, sentences and fold summaries show the whole figure. One helper paints a tile: `BH.tile(node, n, nothing)` or `BH.tileText(n, nothing)`.
- **? and —:** `?` where the reader has not entered the count, `—` where there is nothing to do (a cost or shortfall of nothing). An amount held of 0 stays 0.

### Signature Components
- **Rule cells** — square amber numerals (`3.8rem`) stamping each of the "four rules"; a reversed oxblood cell (`.rev`) marks the failure/rubrication case.
- **The ❧ Fleuron** — the brand mark: opens active TOC links, lead/you tags, rank titles, and disclosure prompts.
- **Ruled data-viz** — sqrt bars (`.bar-fill`), timing wave rails (`.seg`), and reward bracket ranks (`.brackets`) drawn in the manuscript grammar, dim-to-full-signal brightness by rank.
- **Hero portraits** — `4.4rem`, `1px` amber-dim border, `2px` radius, inset signal glow + `0 6px 18px` float; hover lifts with a `0 0 22px` signal halo.
- **The Dust** — drifting ember motes per theme (gold fireflies, ember sparks, crimson motes, candlelight, survey motes) behind the content.
- **The Forge stamp** — a small hammer icon + italic count marking Forgehammer rewards.

## Animation style

All authored animations must use the site's distinct ASCII character-grid style. The campfire is the reference. `.dsh/build-ascii.py` samples a procedural flame field offline into 72 stepped frames that loop seamlessly, adds sparse flicker patches that only ever add hot glyphs, and adds sparks that climb cell by cell. Every other scene follows the same approach.

**The scenes.** Each has one job and one place:

| Scene | Where | What moves |
| --- | --- | --- |
| Campfire | home hero, Home contents-page cover | flame frames, coal glyphs, cell-stepped sparks |
| Hearth | above every page footer | the campfire's own flame field, sampled small, over a coal bed glowing in the log on its own loop, with sparks climbing into two clear rows above |
| Forge | Bear Hunt rewards, Hero Gear cover, screenshot-reading loader | three hand-drawn hammer poses, a hot bar, cell-stepped sparks |
| Moon | Event Cycle hero and cover | a 112-frame lunar cycle, fixed crater relief and earthshine, the 28-day clock; stars twinkling on their own loop, and a wisp of cloud stepping across a cell at a time that draws glyphs only on open sky and veils the disc (a generated, stepped mask) where it crosses it |
| Charm, banner, crown, dice | the hero of their page and its contents-page cover | a longship on two seas (a slow far swell and a quicker near chop, each its own layer) with its pennant snapping on a third loop and its shields catching the light, a glint along a crown's band, cloth ripple in four glyph heights, two dice tumbling over their corners and landing in a puff of dust |
| Helm | Heroes hero and contents-page cover | wind running back through a Spartan helm's horsehair crest, the dome catching light |
| Tome | Masters hero and contents-page cover | an open book on a lectern, a glint reading along one line of each page in turn, then the spine catching the light; twinkles hold fixed cells around it |
| Pets | Contents-page cover | a gray wolf portrait in seven inks on a fixed character grid |
| Keep | Building requirements hero and contents-page cover | a keep between two towers with a hoist gantry on its battlement: a block comes out of the gate on the hook, rides the rope up a row a frame, is taken in through the gap with a glint, and the empty hook drops back for the next; the tower windows light now and then, each on its own beat |
| Flask | Research hero and contents-page cover | a round flask on the study bench: two strings of bubbles rise through the liquid a row a frame, out of step, and pop in the surface; a wisp of vapour climbs the neck and drifts off above the mouth in a free row; a glint shows inside the glass under the shoulder |
| Seal | Governor Gear hero and contents-page cover | a quartered heater shield, a shine sweeping across it on a slant, then its corners and point catching the light |
| Castle | Castle Battle hero and contents-page cover | blue cloth banners, small warm gate lamps, and seeded irregular fireballs with varied flight times, targets, tails, impact strength and smoke drift; independent cloth, lamp and siege periods prevent a shared scene reset |
| March | Bear Hunt and Vikings bands, Vikings cover | a column walking in step, one cell per pose, with a pennant bearer; on the Vikings band it walks in front of a dim, soft skyline of hills on its own layer, cut away around each figure |
| Aurora | Bear Hunt hero and contents-page cover | the Great Bear seen straight overhead, traced star to star now and then, behind a still pane of night, with a faint haze, a far ribbon and a near green ribbon with pink and violet ray tips stacked in front, each on its own loop |
| Ursa, sky (prototype) | Bear Hunt hero and march band | a walking bear drawn as a crowd of stars, its brightest lights joined like a star chart, each star twinkling in place; a band of stars wheeling left in three depths, linking to near neighbours, with a Dipper as its landmark |
| Ambient twinkles | behind every page and the contents page | glyphs waking at fixed places |
| Swipe | the guide's first note (`_includes/site-guide.html`) | a fingertip pressing down on the right, sliding left a cell per frame with a short trail towards two fixed chevrons, lifting, then resting; frame 0 is mid-slide |

**The pipeline.** `.dsh/build-ascii.py` generates the shared stills, each scene's motion parts and `_includes/ascii/campfire.html`. `_data/ascii_motion.json` maps scene selectors to their motion files. Never hand-edit these files. After first paint, `_includes/head.html` fetches motion for scenes that enter the viewport and for the cover when the reader opens the contents page. The browser downloads no motion files under reduced motion. The contents page does not use the separate baked pet portrait sheets. `css/ascii.css` holds layout, colour and placement. CI checks generated output and animation style. Run `node .dsh/ascii-capture.cjs --delivery` against a built site to check which files the browser requests.

- Animate by changing complete character frames or sparse glyph layers with CSS `steps(1, end)`. Preserve a coherent silhouette and a fixed monospace grid.
- Sparks and other moving marks may jump between integer character cells (`ch`/`em`) with stepped timing. Ambient twinkles change glyphs at fixed positions.
- Never skew, rotate, stretch, squash, scale, bend, bob, bounce or smoothly drift the artwork or its glyph layers. Do not use animated transforms or scroll-driven scaling as a substitute for ASCII frames.
- Use HTML and CSS for runtime animation. Offline generators may produce frames; JavaScript must not drive ASCII animation through frame loops, timers, Web Animations or canvas. The separate 3D pet habitat is not an ASCII scene.
- Smooth background colour interpolation is explicitly allowed. It must blend colours rather than flash between palettes; this does not permit smooth deformation or movement of ASCII artwork.
- Centre navigation scenes within their cards and keep headings and descriptions clear of the art. Fixed placement and responsive sizing must preserve character proportions.
- The page nav has two parts, the pill and the contents page (`js/page-deck.js`, `_includes/page-nav.html`). Both move only with CSS transitions of `opacity` and `transform`, so Safari and Chrome run them the same way on the compositor. They use no view transitions, no animation loops and no gesture that drags a sheet open.
- The pill stays out of sight until a sideways swipe calls it up. The swipe must travel at least 44 px, twice as far across as down. It must not start within 24 px of either screen edge, where the system's own back swipe lives, or on anything that scrolls sideways. The pill rises from the bottom and goes again after four seconds without a touch, or as soon as the page scrolls down. Its arrows link to the previous and next pages of the ring in `_data/nav.json`, and a quick flick along it takes the same step. Its centre names the page above a row of marks, one per page of the ring in that page's own colour, with a diamond for this page. It is a flat slip of the ledger: the `--void-2` field, a hairline in the page's colour, a 2px radius and the wide dark shadow that every float pairs with its hairline. It has no gradient, glow or blur. Tapping the name or ❧ opens the contents page.
- The contents page lists every page in four groups (`_data/contents.json`): your kingdom, the events, heroes and battle, and growth. Home sits above them, and the Town Centre leads the first group. It includes the pages outside the ring, so nothing needs a second menu. The current page heads the list as a cover with its own ASCII scene, which runs only while the contents page is open, and its row is marked. A page without a scene gets a short cover with its name only. The contents page is a modal `<dialog>` that fades in over the whole screen while its groups rise 8 px in turn. Below 1800 px, ❧ in the topbar opens it; wider screens keep the ledger beside the page links. Its bar holds the save slots and a close button.
- The contents page closes the way a phone's sheets do. Pulling the list down from its top takes the page with the finger, and letting go past 110 px or with a flick closes it; a smaller pull springs back. The close button, Escape and the browser's Back close it with the same fade, and so does a tap on the current page's row. Under reduced motion it opens and closes without fading.
- Layer a scene whose parts have different rhythms. The campfire is the model: flame, coals, flicker patches and sparks each run on their own loop, so the whole never visibly repeats. A layer that must not overprint another either keeps to cells the other never uses (a fixed silhouette, a free row) or is generated on a period that divides the other's, so it can be cut away around it frame by frame (the raid's skyline). A veil over a layer is a stepped mask, never glyphs printed on top of glyphs.
- Draw rotation as poses. A hammer swing, for example, is three hand-drawn frames on a fixed grip, never one drawing rasterised or transformed at an angle.
- Respect `prefers-reduced-motion` and retain a legible static ASCII frame when animation is disabled.

**Pet habitat.** `js/pet-habitat.js` draws fourteen full-body meshes and their surroundings into one depth-tested WebGL 2 canvas, then shades the scene in ASCII. The clearing is an animated picker. Select an animal to zoom into a single-pet visit with Feed, Pet and Play. Reduced motion disables idle and camera animation. The same care controls remain available without WebGL.

### Animation quality

Following the rules is not enough; a scene also has to look good frame by frame. These are the bar every scene is held to. The items marked *(checked)* fail CI.

- **Look at every frame before you push.** Build the site and run `node .dsh/ascii-capture.cjs --frames`. It pauses every animation and steps it one authored frame at a time, writing exact PNGs to `.dsh/ascii-preview/`. Read the whole loop, not just frame 0. *(checked: a scene that overflows a 320px screen, leaves the centre of its rail, or holds one frame for its whole loop fails)*
- **Walks plant their feet.** A walking figure advances exactly as far per pose as its planted foot recedes, so the foot stays on one ground cell from contact to contact and nothing moonwalks. Every leg pose is a real walk pose: contact, push-off, passing, reach. No crossed `X` legs, and no pose that only one figure in a crowd is in. *(checked in `march()`)*
- **Crowds move in step.** Figures in a band share one walk phase. Out-of-step legs on repeated figures read as flicker, not a column.
- **Travelling figures step at 6 fps or more.** A one-cell jump at 3 fps reads as a stutter. Ambient scenes (a moon's phases, a blink) may be slower. *(checked)*
- **Poses keep their pivot and their parts.** A posed rotation keeps the pivot glyph (a hammer's grip) on the same cell in every pose, and a part (the hammer's head) keeps its size from pose to pose. Impact effects start at the point of contact. *(the forge's grip is checked in `forge()`)*
- **Rigid parts stay rigid.** A straight part (a handle, a pole, a spear) is drawn in every pose as one glyph run repeated at a constant step. Switching runs part-way (`` `. `` then `` `-- ``) draws a curve, and the part reads as bending. Effects never draw across the object that makes them: sparks fly around the hammer, not over its handle. *(both checked in `forge()`)*
- **Emblems read at a glance.** Each emblem is the thing it names in its most familiar silhouette: a crown is a band with points and jewels, the Vikings charm is a longship under a striped sail with shields on the rail, the helm is a crested Spartan helm in profile, a die shows its top and front faces, the governor's seal is a quartered heater shield. Draw anything that faces the viewer symmetrical about the centre column, and check it from across the room at 9px before animating it.
- **Every frame fits its box.** No frame may be wider or taller than the `ch`/`em` box `css/ascii.css` gives the scene, so nothing is clipped. Art sits on the box's rows deliberately: a figure stands on a ground row, not floating with a gap below. *(checked)*
- **Single strokes only.** Drawings are raw strings; a `\\` there draws two backslashes. *(checked)*
- **One signal hue.** Scenes take colour from the page's tokens (`--amber`, `--amber-dim`, `--ink-dim`, `--ink-muted`), so a scene never brings another page's colour along. Fire scenes keep a literal fire palette, and the Bear Hunt aurora keeps the literal colours of a real display; Castle's cloth uses the separate muted heraldic blue `--castle-cloth` to distinguish it from the warm lamps and projectiles. *(checked)*
- **Every mark belongs to the drawing.** A twitch, flick or glint changes glyphs on the part that moves, inside the silhouette. A glyph that blinks on outside the outline reads as a rendering fault. Embers glow where the fire is, not under the logs.
- **Saturation needs texture.** A sampled field that saturates (a flame's base) becomes a flat row of `@`. Move the sampling window or cap the ramp until the densest row still varies.
- **Repetition needs rhythm.** A tiled band repeats on a period that divides its tile (ground included, so seams vanish) and carries a landmark, such as a pennant bearer, so it reads as a procession rather than wallpaper.

## Do's and Don'ts

### Do:
- **Do** use the one event signal hue (`--amber`) for everything active and let ink-on-night carry the rest.
- **Do** keep prose at ≤46rem measure and the type fluid down to a 320px phone — mobile is the primary reader.
- **Do** use bold for emphasis and reserve italic for the marginal-gloss voice.
- **Do** draw numbers and ranks as ruled data-viz (bars, rails, brackets) that dim to full signal by rank.
- **Do** use the ❧ fleuron as the mark that opens active nav, tags, rank titles, and disclosures.
- **Do** keep radius at 1–3px and square the rule cells and fields.

### Don't:
- **Don't** use more than one signal hue on a page — the enemy/misc colors (steel-blue, battle red) only name the other side.
- **Don't** put gray text on a colored background, or use pure black/white.
- **Don't** nest cards or wrap content in boxes — depth is tonal layering and hairlines, not card chrome.
- **Don't** add ambient drop shadows or glows to flat surfaces — lift only what floats.
- **Don't** italicise display or headline text (Cinzel has no italic).
- **Don't** break the 46rem measure to fit more on a line.

## Hero directory integration

The directory adds a ninth navigation entry. The desktop strip now starts at 1600px, with a 62rem masthead width allowance; the shared drawer carries navigation below that width. The complete strip and directory are checked in all 10 languages at phone, tablet and desktop widths. The directory is a roster, not a scroll: heroes sit as portrait tiles in one band per generation with its rank in a narrow gutter (generation 1 split by rarity tier; from 651px the tiers sit side by side and later generations pair up), rarity reads as border brightness (legendary full signal, epic dim, rare muted), and tapping a tile opens one dossier at a time across the full row on a void-2 field. A single banner-rose signal hue throughout.


### Halloween seasonal page

The Halloween candy calculator uses the purple, green and orange palette requested by the user on 28 October 2026. Purple is the background and secondary navigation, green marks expected rewards, and orange marks candy and purchase costs. This page is an explicit exception to the single signal hue rule. It retains the existing typography, ruled tables and stepped character art.
