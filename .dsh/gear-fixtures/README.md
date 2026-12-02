# Hero overview fixtures

Six original Kingshot screenshots supplied for this feature on 6 October 2026,
`zoe-arrow.jpg` on 31 October 2026, and `petra-s3.jpg`, `marlin-red.jpg` and
`amadeus.jpg` on 2 December 2026 (1290 × 2796, re-encoded at JPEG quality 90).
They contain game screens without player/account identifiers. Game artwork is
published by Century Games. The browser test reads these files through the
production local PaddleOCR worker, with no recognised-word stubs.

| File | Troop | Helm | Gloves | Chest | Boots |
| --- | --- | --- | --- | --- | --- |
| zoe.jpg | Infantry | mythic +69 / mastery 2 | red +20 / mastery 11 | mythic +100 / mastery 6 | mythic +72 / mastery 3 |
| marlin.jpg | Archer | mythic +100 / mastery 6 | mythic +69 / mastery 2 | mythic +69 / mastery 2 | mythic +100 / mastery 6 |
| petra.jpg | Cavalry | mythic +63 / mastery 2 | mythic +39 / mastery 1 | mythic +40 / mastery 1 | mythic +63 / mastery 1 |
| jabel.jpg | Cavalry | epic +0 / mastery 0 | mythic +0 / mastery 0 | mythic +0 / mastery 0 | mythic +0 / mastery 0 |
| diana.jpg | Archer | mythic +0 / mastery 0 | mythic +0 / mastery 0 | mythic +0 / mastery 0 | epic +0 / mastery 0 |
| zoe-arrow.jpg | Infantry | mythic +61 / mastery 3 | red +35 / mastery 11 | mythic +100 / mastery 7 | mythic +65 / mastery 3 |
| howard.jpg | Infantry | mythic +0 / mastery 0 | mythic +0 / mastery 0 | mythic +0 / mastery 0 | mythic +0 / mastery 0 |
| petra-s3.jpg | Cavalry | mythic +78 / mastery 11 | mythic +54 / mastery 10 | mythic +52 / mastery 10 | mythic +79 / mastery 10 |
| marlin-red.jpg | Archer | red +20 / mastery 12 | mythic +85 / mastery 10 | mythic +88 / mastery 10 | mythic +100 / mastery 12 |
| amadeus.jpg | Infantry | mythic +100 / mastery 11 | red +56 / mastery 14 | red +39 / mastery 13 | red +2? / mastery 12 |

Red enhancement is stored as total level 100 + its displayed enhancement.
The troop badge's 16 × 16 luminance signatures in `js/hero-gear-ocr.js` are
extracted from Zoe, Marlin and Petra's helm badges. No hero name is required;
unknown badges leave troop assignment empty for review. Exclusive widgets below
the hero are excluded by the four-piece layout detection.

In `zoe-arrow.jpg` the green upgrade arrow covers the top of the 5 in the red
gloves' +35, so the reader sees +3 and a hook. It cannot tell which digit is
hidden, so the check expects that level flagged for a look rather than read.

In `amadeus.jpg` the arrow hides the last digit of the red boots' enhancement in
the same way, so the corpus check expects that level flagged. The arrow also
covers part of the 9 in the red chest's +39. The reader sees "+3s" and a stray
"1", so it reads the digits again on their own rather than taking the "1".
`node .dsh/screen-import-corpus-check.cjs` reads these three screenshots.
