# QuoteMaister Geometry Engine — Stage C4: comparison with the formulas in use

Generated from **synthetic data only** (owner's decision Q4, issue #36) by `tests/unit/geo/c4Report.mjs`. Regenerate with
`C4_WRITE_REPORT=1 npx tsx tests/unit/geo_stage_c4.test.mjs`. No real project was read. Nothing under `lib/` or `app/` was
changed: the formulas in use were called as they are (F6 / F7 are run from their routes' source text).
Reproducible: fixed seeds, no clock and no network — a second run gives this file byte for byte (the test checks it; only the
`symbol:line` numbers of §3 follow the code and are masked in that check).

## 1. Result

|  | count |
|---|---|
| `new-suspect` (an engine number disagreeing with its independent oracle) | **0** |
| unexplained differences (a residual no named cause accounts for) | **0** |
| components whose class differs from the cause registry | **0** |
| clean random rooms compared (seed `20261214`) | 5000 of 5000 |
| Stage B generator rooms compared (seed `20261213`, garbage on purpose) | 4451 of 5000 |
| scenarios | 11 |

Every engine number C4 compares was first checked against the independent oracles (C1–C3c, exact rationals) on the migrated
canonical room; only then was the old number compared with it. Every difference old − new is split into named components;
each component has exactly one class, fixed by the cause registry (§5). The old formula is restated term by term and the
restatement is asserted equal to F1 on every room.

Tolerances (docs/QM2-GEO-MEASURE.md §4): |a − b| ≤ max(abs, 1e-12 · |b|) with abs = 1e-9" (length), 0.000001 sq in (area), 0.001 cu in (volume).
Display rounding is not a tolerance: `roomAreas` (F2) against F1 is its own class, `numeric` — 0.1 sq ft and the 1/10 000" parse.

## 1a. Defects found in the formulas in use (legacy-error — recorded, not fixed)

Each defect is a cause of the registry (§5) or a declared text flaw (§7), counted in this run. Nothing is fixed in C4: every
fix changes a formula in use and needs the owner's approval first. D15 (F7 and the Ukrainian «висота») is a defect of its own.

| # | formula | what goes wrong | evidence in this run |
|---|---|---|---|
| D1 | F1 | a partition end within its thickness of the room's outline is taken for an end on a wall: the end surface and the wall behind it are lost | 936 components (end-near) |
| D2 | F1 | glass partitions are skipped, so the wall area behind a glass edge stays in the walls / paint area | 123 components (glass-contact); S5: 48 sq in |
| D3 | F1 | at T / L / X junctions the hidden face strips, the end against the other partition and the full centre-line face length are counted | 363 components (strips, end-junction, face-length, low-top); S11 T: −384 sq in net; L: two errors that cancel |
| D4 | F1 | a doorway reaching a partition's end, or wider than the partition, is taken off in full (2 × width × height) | 368 components (end-door, door-clipped) |
| D5 | F1 | a partition end on a door or window: the shared area is taken off twice | 251 components (contact-opening) |
| D6 | F1 / F2 / F4 | the per-wall table (walls A–D, sent to the AI room plan) uses the full length or width: wrong for a drawn outline and for a wall with a niche or a cut corner | 9613 components (side-full, side-outline); S7 |
| D7 | F1 / F2 / F4 | an opening without a wall letter is put on wall A in the per-wall table, wherever the sketch draws it | 2734 components (opening-no-wall) |
| D8 | F1 | an implausible count (2⁶⁰, negative, infinite) multiplies an opening's area; the walls net is then clamped to 0 | 3004 components (opening-count, net-clamp) |
| D9 | F1 | a partition thickness stored as text makes every wall total NaN | 606 components (old-nan) |
| D10 | F1 | a negative partition total is clamped to 0 (the error is hidden, not reported) | 112 components (partition-clamp) |
| D11 | F1 | an end on a wall that lies beyond its thickness from the old outline (a partition that ran past the wall) is counted as a free end | 51 components (end-unseen) |
| D12 | F6 / F7 | only the first group of doors and the first group of windows in a text are read | F6 t4, F7 t4 |
| D13 | F6 / F7 | a door or window written without a count ("door 3x7") is not read | F6 t5, F7 t5 |
| D14 | F6 / F7 | a text that mixes ft and inches is read entirely as ft (a 32 × 80-inch door becomes 32 × 80 ft; walls net clamped to 0) | F6 t6, F7 t6 |
| D15 | F7 (`app/api/parse-estimate/route.ts`) | **the Ukrainian height word «висота» (and «стеля») is not read**: both height patterns use `\w`, which does not match Cyrillic letters, so the estimate gets no verified room areas at all; F6 has a third pattern that does read it | F7 t3; §7a: every UK room text — F7 nothing, F6 read |
| D16 | F5 | in a text that mixes ft and inches, a height in inches is read as ft (96 in → 96 ft) | F5 b5 |
| D17 | F5 / F6 / F7 | Polish and Spanish texts are not read at all (room, height, door, window and unit words are English / Ukrainian only); F5 reads a shower size only after the English word "shower" | §7a |
| D18 | F1 | overlapping openings are summed (the shared area counted twice) and an opening taller than its wall is counted in full — found by reading the code; not compared here because the migration asks about such openings and keeps none | code: lib/geometry/measure.ts openings sum |

## 2. Migration path (decision Q1)

Old room → Stage B migration → Geometry Engine. A question was answered with its first option — a synthetic choice, so a
difference that rests on it is `missing-parameter`, never a verdict on either formula. The direct canonical goldens of §8 tell a
migration error from a measurement error.

| population | ready at once | needed decisions | incomplete (not migrated) | refused (invalid / no id) | actually compared |
|---|---|---|---|---|---|
| clean | 4004 | 996 | 0 | 0 | 5000 |
| Stage B generator | 559 | 3998 | 389 | 160 | 4451 |

## 3. Inventory of the formulas in use that depend on geometry (requirement 1)

| # | formula | file:line | what it computes | engine counterpart |
|---|---|---|---|---|
| F1 | measureRoom / measureRooms (the legacy engine) | `lib/geometry/measure.ts:27` | floor / ceiling = L × W ± niches and cut corners, or the outline's shoelace; perimeter; walls gross = perimeter × H + the partitions' faces, free ends and low tops (inner walls); walls net = gross − Σ openings (≥ 0); volume = floor × H; walls A–D of the L × W rectangle | grossFloor / grossCeiling / perimeter (C1); totals.wallsGross and walls[] (C2); partitionSurfaces (C3b.2); exposed.* and volume.* (C3c) |
| F2 | roomAreas, surveyToPrompt | `lib/survey.ts:45` | F1 rounded to 0.1 sq ft (parse to 1/10 000"); surveyToPrompt writes F2's floor, walls (net, with partitions), ceiling and perimeter into the calculator / AI text | the same quantities, with status |
| F3 | areasOf and the v2 survey summaries | `lib/v2/survey.ts:35` | F2 for the v2 screens | as F2 |
| F4 | room plan → AI | `app/api/room-plan/route.ts:29` | sends F2's areas (floor, walls, ceiling, perimeter, wallsByWall) to the model, which derives task quantities from them | status-aware quantities (contract in docs/QM2-GEO-C4-REPORT.md) |
| F5 | calculateBathroomAreas / applyBathroomMeasurements | `lib/bathroomGeometry.ts:14` | from free text: shower walls = (side + 2 × depth) × H (two walls: side + depth), pan, floor total and outside the pan, paint = 2(L + W)H − shower walls − 20 + ceiling; depth 30" when not said; every output rounded to 0.01 | floor / ceiling / walls gross; no shower zone (fixtures not modelled) |
| F6 | calculateRoomAreas / applyCalcMeasurements (calculator) | `app/api/parse-calculator-estimate/route.ts:89` | from free text: walls net = 2(L + W)H − (first door group) − (first window group), ceiling = L × W; sets paint_walls_sqft / paint_ceiling_sqft | exposed.wallsTotal, grossCeiling |
| F7 | calculateRoomAreas / applyVerifiedMeasurements (estimates) | `app/api/parse-estimate/route.ts:55` | as F6, with two height patterns instead of three | as F6 |
| F8 | recipePacks / recipeCost / buildShoppingList; paint_room_floor_sqft | `lib/materials.ts:332` | packs per task unit (sq ft / lin ft / each) with waste in the recipe (paint: sq ft × coats / coverage × 1.1; tile × 1.1–1.12); the shopping list rounds every product up to whole packs; paint_room_floor_sqft assumes walls = floor × 384 / 144 | none: consumes quantities (in sq ft) — never geometry itself |
| F9 | plan, fit and sketch tools | `lib/v2/roomPlan.ts:43` | outline, parts and partitions edited on screen; they feed F1 / F2 | the canonical room (Stage A / B) |

Every call outside the engine (comments excluded), as found in the code when this report was generated; the test fails if a call is not listed or a listed one is gone (0 unlisted, 0 stale):

| file | formula | role | symbol:line |
|---|---|---|---|
| `lib/geometry/measure.ts` | F1 | definition | wallsByWall:22, measureRoom:27, wallsByWall:68, wallsByWall:74, wallsByWall:81, measureRooms:86, measureRoom:89 |
| `lib/survey.ts` | F2 | definition; surveyToPrompt → calculator and AI text | measureRoom:3, roomAreas:45, measureRoom:46, wallsByWall:47, wallsByWall:48, wallsByWall:52, surveyToPrompt:64, roomAreas:67 |
| `lib/v2/survey.ts` | F3 | v2 survey summaries | roomAreas:6, roomAreas:34, roomAreas:35, areasOf:35, roomAreas:39, roomAreas:47 |
| `app/api/room-plan/route.ts` | F4 | AI prompt: per-wall areas | wallsByWall:29 |
| `components/SurveyEditor.tsx` | F2 / F4 | survey screen; sends roomAreas to /api/room-plan | roomAreas:8, roomAreas:263, roomAreas:309 |
| `components/RoomSketch.tsx` | F2 | sketch: areas shown | roomAreas:10, roomAreas:218 |
| `components/FloorDraft.tsx` | F2 | floor plan: areas of the selected room | roomAreas:7, roomAreas:108 |
| `app/v2/(owner)/tools/plan/page.tsx` | F2 | v2 plan: areas and survey total floor | roomAreas:12, roomAreas:57, roomAreas:137 |
| `app/v2/(owner)/tools/survey/page.tsx` | F3 | v2 survey screen | areasOf:12, areasOf:39, areasOf:101 |
| `app/v2/(owner)/estimates/new/page.tsx` | F2 | v2 estimate from the survey text | surveyToPrompt:3, surveyToPrompt:28 |
| `components/QuoteCraftApp.tsx` | F2 / F8 | survey → calculator text; shopping list | surveyToPrompt:41, buildShoppingList:57, surveyToPrompt:2170 |
| `lib/bathroomGeometry.ts` | F5 | definition | calculateBathroomAreas:14, applyBathroomMeasurements:188, calculateBathroomAreas:225 |
| `app/api/parse-calculator-estimate/route.ts` | F5 / F6 | calculator route: bathroom and room paint quantities | calculateBathroomAreas:8, applyBathroomMeasurements:8, calculateRoomAreas:89, applyCalcMeasurements:156, calculateRoomAreas:157, paint_room_floor_sqft:305, applyBathroomMeasurements:397, calculateBathroomAreas:398, applyCalcMeasurements:398 |
| `app/api/parse-estimate/route.ts` | F5 / F7 | estimates route | applyBathroomMeasurements:5, calculateRoomAreas:55, applyVerifiedMeasurements:127, calculateRoomAreas:128, applyBathroomMeasurements:438, applyVerifiedMeasurements:445 |
| `lib/materials.ts` | F8 | definition | paint_room_floor_sqft:131, recipeCost:315, recipePacks:332 |
| `lib/shoppingList.ts` | F8 | shopping list (pack rounding) | recipePacks:1, buildShoppingList:14, recipePacks:23 |
| `lib/catalog.ts` | F8 | catalog: material cost per unit | recipeCost:2, paint_room_floor_sqft:149, recipeCost:338 |

## 4. Differences by quantity and class (requirements 2–6)

Records (one per room and quantity): `agree` = no difference; a record with components of several classes is `mixed`.
Gross, net, exposed and finish quantities are separate rows.

### Clean random rooms

| quantity | agree | legacy-error | semantics | numeric | missing-parameter | unsupported-geometry | mixed | unexplained |
|---|---|---|---|---|---|---|---|---|
| ceiling (gross) | 4794 | 0 | 0 | 0 | 206 | 0 | 0 | 0 |
| ceiling vs exposed ceiling | 3528 | 0 | 1219 | 0 | 148 | 105 | 0 | 0 |
| floor (gross) | 5000 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| floor vs exposed floor | 3451 | 0 | 1500 | 0 | 0 | 49 | 0 | 0 |
| inner walls (partitions) | 3309 | 114 | 788 | 0 | 475 | 49 | 265 | 0 |
| openings | 4045 | 0 | 0 | 0 | 955 | 0 | 0 | 0 |
| perimeter | 5000 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| room walls gross | 4612 | 0 | 0 | 0 | 388 | 0 | 0 | 0 |
| roomAreas floor | 3 | 0 | 0 | 4997 | 0 | 0 | 0 | 0 |
| roomAreas inner walls | 3657 | 0 | 0 | 1343 | 0 | 0 | 0 | 0 |
| roomAreas openings | 1037 | 0 | 0 | 3963 | 0 | 0 | 0 | 0 |
| roomAreas perimeter (ft) | 111 | 0 | 0 | 4889 | 0 | 0 | 0 | 0 |
| roomAreas walls | 1 | 0 | 0 | 4611 | 0 | 0 | 0 | 0 |
| roomAreas walls gross | 5 | 0 | 0 | 4607 | 0 | 0 | 0 | 0 |
| volume (gross) | 4427 | 0 | 0 | 0 | 573 | 0 | 0 | 0 |
| volume vs net air | 2979 | 0 | 1355 | 0 | 550 | 116 | 0 | 0 |
| walls A–D net of openings (each) | 13642 | 4278 | 0 | 0 | 378 | 0 | 150 | 0 |
| walls gross (old field) | 3267 | 0 | 1345 | 0 | 388 | 0 | 0 | 0 |
| walls net (old field) vs exposed walls + partition finish | 2858 | 394 | 197 | 0 | 1240 | 49 | 262 | 0 |

Components (the parts the differences are split into): legacy-error 5738, semantics 7530, numeric 24410, missing-parameter 5551, unsupported-geometry 368, new-suspect 0. Of the missing-parameter components, 0 are a residual the engine itself marks as resting on an assumption or a decision (its reason codes), taken only after every named cause.

### Stage B generator rooms

| quantity | agree | legacy-error | semantics | numeric | missing-parameter | unsupported-geometry | mixed | unexplained |
|---|---|---|---|---|---|---|---|---|
| ceiling (gross) | 3396 | 0 | 0 | 0 | 1055 | 0 | 0 | 0 |
| ceiling vs exposed ceiling | 2660 | 0 | 710 | 0 | 875 | 80 | 126 | 0 |
| floor (gross) | 3561 | 0 | 0 | 0 | 890 | 0 | 0 | 0 |
| floor vs exposed floor | 2783 | 0 | 753 | 0 | 737 | 33 | 145 | 0 |
| inner walls (partitions) | 3297 | 227 | 41 | 0 | 734 | 37 | 115 | 0 |
| openings | 1287 | 356 | 0 | 0 | 2189 | 0 | 619 | 0 |
| perimeter | 4077 | 0 | 0 | 0 | 374 | 0 | 0 | 0 |
| room walls gross | 3551 | 149 | 0 | 0 | 739 | 0 | 12 | 0 |
| roomAreas floor | 181 | 0 | 0 | 4270 | 0 | 0 | 0 | 0 |
| roomAreas inner walls | 3472 | 0 | 0 | 830 | 0 | 0 | 0 | 0 |
| roomAreas openings | 1098 | 0 | 0 | 3348 | 0 | 0 | 0 | 0 |
| roomAreas perimeter (ft) | 93 | 0 | 0 | 4358 | 0 | 0 | 0 | 0 |
| roomAreas walls | 534 | 0 | 0 | 3338 | 0 | 0 | 0 | 0 |
| roomAreas walls gross | 7 | 0 | 0 | 3869 | 0 | 0 | 0 | 0 |
| volume (gross) | 3062 | 0 | 0 | 0 | 1389 | 0 | 0 | 0 |
| volume vs net air | 2352 | 0 | 583 | 0 | 1326 | 78 | 112 | 0 |
| walls A–D net of openings (each) | 7810 | 6553 | 0 | 0 | 714 | 0 | 1023 | 0 |
| walls gross (old field) | 2781 | 149 | 770 | 0 | 677 | 0 | 74 | 0 |
| walls net (old field) vs exposed walls + partition finish | 878 | 383 | 12 | 0 | 2302 | 38 | 838 | 0 |

Components (the parts the differences are split into): legacy-error 12400, semantics 3524, numeric 20013, missing-parameter 17372, unsupported-geometry 266, new-suspect 0. Of the missing-parameter components, 6407 are a residual the engine itself marks as resting on an assumption or a decision (its reason codes), taken only after every named cause.

### Scenarios

| quantity | agree | legacy-error | semantics | numeric | missing-parameter | unsupported-geometry | mixed | unexplained |
|---|---|---|---|---|---|---|---|---|
| ceiling (gross) | 14 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| ceiling vs exposed ceiling | 7 | 0 | 7 | 0 | 0 | 0 | 0 | 0 |
| floor (gross) | 14 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| floor vs exposed floor | 7 | 0 | 7 | 0 | 0 | 0 | 0 | 0 |
| inner walls (partitions) | 7 | 0 | 4 | 0 | 0 | 0 | 3 | 0 |
| openings | 14 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| perimeter | 14 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| room walls gross | 14 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| roomAreas floor | 12 | 0 | 0 | 2 | 0 | 0 | 0 | 0 |
| roomAreas inner walls | 10 | 0 | 0 | 4 | 0 | 0 | 0 | 0 |
| roomAreas openings | 11 | 0 | 0 | 3 | 0 | 0 | 0 | 0 |
| roomAreas perimeter (ft) | 12 | 0 | 0 | 2 | 0 | 0 | 0 | 0 |
| roomAreas walls | 5 | 0 | 0 | 9 | 0 | 0 | 0 | 0 |
| roomAreas walls gross | 8 | 0 | 0 | 6 | 0 | 0 | 0 | 0 |
| volume (gross) | 14 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| volume vs net air | 6 | 0 | 8 | 0 | 0 | 0 | 0 | 0 |
| walls A–D net of openings (each) | 47 | 9 | 0 | 0 | 0 | 0 | 0 | 0 |
| walls gross (old field) | 8 | 0 | 6 | 0 | 0 | 0 | 0 | 0 |
| walls net (old field) vs exposed walls + partition finish | 9 | 4 | 1 | 0 | 0 | 0 | 0 | 0 |

Components (the parts the differences are split into): legacy-error 24, semantics 42, numeric 26, missing-parameter 0, unsupported-geometry 0, new-suspect 0. Of the missing-parameter components, 0 are a residual the engine itself marks as resting on an assumption or a decision (its reason codes), taken only after every named cause.

## 5. Cause registry

Each cause has one class; a component with another class fails the test. `—` = the class comes from the engine's reason codes
(unsupported-geometry for an approved refusal, missing-parameter for missing data) or is inherited from the floor / perimeter.

A cause with 0 in every population cannot arise on the migration path today (for example overlapping openings: Stage B asks
about them and keeps none, so the old double count is never compared); it stays in the registry for the direct comparisons to come.

| cause | class | clean | Stage B | scenarios | pattern |
|---|---|---|---|---|---|
| old-nan | legacy-error | 0 | 606 | 0 | `thickness stored as text` |
| no-old-shape | — | 0 | 0 | 0 | `^old gives no (floor\|ceiling\|perimeter): length or width unreadable$` |
| no-height | missing-parameter | 2254 | 2464 | 0 | `^no stored height` |
| inner-in-gross | semantics | 1345 | 832 | 6 | `^the old field adds the partitions' surfaces` |
| opening-overlap | legacy-error | 0 | 0 | 0 | `overlapping openings` |
| opening-outside | legacy-error | 0 | 0 | 0 | `opening area outside` |
| opening-count | legacy-error | 0 | 2096 | 0 | `an implausible count` |
| opening-carried | missing-parameter | 2348 | 6843 | 0 | `openings (the migration did not carry over\|placed by a decision)` |
| opening-no-wall | legacy-error | 0 | 2734 | 0 | `an opening with no wall letter` |
| partition-missing | missing-parameter | 0 | 425 | 0 | `^old partition d+ not in the model$` |
| glass-contact | legacy-error | 107 | 15 | 1 | `^glass partition .*: its ends cover the room wall` |
| bench | semantics | 248 | 48 | 2 | `^bench / shelf slab` |
| face-length | legacy-error | 68 | 103 | 2 | `: face length` |
| door-clipped | legacy-error | 0 | 142 | 0 | `: doorway (old: 2 × width` |
| niche-opening | legacy-error | 0 | 0 | 0 | `niche opening counted as face` |
| strips | legacy-error | 88 | 6 | 4 | `face strips hidden by another partition` |
| items-overlap | legacy-error | 0 | 0 | 0 | `shared area of doorway` |
| end-contact-semantics | semantics | 1251 | 27 | 12 | `the wall area behind an end on a wall — old: taken off the partition` |
| end-contact-size | legacy-error | 0 | 1 | 0 | `the covered wall area differs from thickness × height` |
| end-near | legacy-error | 746 | 190 | 0 | `an end within its thickness of the room's outline but not on a wall` |
| end-door | legacy-error | 0 | 226 | 0 | `a doorway reaching the end` |
| end-free | legacy-error | 0 | 0 | 0 | `: free end (old: thickness × height` |
| end-unseen | legacy-error | 0 | 51 | 0 | `an end on a wall that the old formula does not see as one` |
| end-junction | legacy-error | 10 | 2 | 6 | `an end against another partition` |
| contact-near | semantics | 0 | 0 | 0 | `wall contact of an end near the outline` |
| contact-junction | legacy-error | 0 | 0 | 0 | `wall contact at an end against another partition` |
| contact-free | legacy-error | 0 | 0 | 0 | `wall contact at a free end` |
| low-top | legacy-error | 44 | 28 | 2 | `top of a low partition` |
| bottom | legacy-error | 0 | 0 | 0 | `bottom surface (above the floor)` |
| reveals | semantics | 612 | 188 | 0 | `doorway reveals` |
| partition-clamp | legacy-error | 0 | 112 | 0 | `clamps a negative partition total` |
| contact-opening | legacy-error | 247 | 4 | 0 | `a partition end on a door or window` |
| contact-twice | legacy-error | 0 | 0 | 0 | `two partitions covering the same wall area` |
| net-clamp | legacy-error | 0 | 908 | 0 | `clamps (walls net\|the net) at 0` |
| side-full | legacy-error | 1432 | 3033 | 1 | `the old per-wall table uses the full side` |
| side-outline | legacy-error | 2996 | 2143 | 8 | `the old per-wall table assumes a length × width rectangle` |
| side-assumed | missing-parameter | 0 | 0 | 0 | `length or height assumed` |
| exposed-floor | semantics | 2719 | 1734 | 14 | `old (floor\|ceiling) = gross; the engine's exposed` |
| net-air | semantics | 1355 | 695 | 8 | `old volume = gross; net air leaves out` |
| assumed | missing-parameter | 0 | 6407 | 0 | `^new value rests on an assumption or a decision` |
| unavailable | — | 1317 | 1499 | 0 | `^new value unavailable: ` |
| display | numeric | 24410 | 20013 | 26 | `^roomAreas rounds to 0.1` |

## 6. Largest differences per class (reproducible)

Source: `clean` = `c4Generator(seed).room()` called index + 1 times; `stageB` = `generator(seed).survey()` called index + 1 times, then the room id.

**legacy-error**

| source | quantity | cause | amount | old | new (status) |
|---|---|---|---|---|---|
| stageB seed 20261213 #1073 room-3 | openings | opening o3-2: an implausible count (-1152921504606847000) multiplies its area in the old sum | -97,349,809,545,240,640,000,000,000,000 sqin | -97,349,809,545,240,640,000,000,000,000 | 4,525.3906 (provisional) |
| stageB seed 20261213 #1551 room-3 | openings | opening o3-2: an implausible count (12345678901234567890) multiplies its area in the old sum | 44,895,832,929,270,830,000,000 sqin | 44,895,832,929,270,830,000,000 | 2,910.5625 (provisional) |
| stageB seed 20261213 #1551 room-3 | walls net (old field) vs exposed walls + partition finish | opening o3-2: an implausible count (12345678901234567890) multiplies its area in the old sum | -44,895,832,929,270,830,000,000 sqin | 0 | 60,829.2734 (provisional) |
| stageB seed 20261213 #1551 room-3 | walls net (old field) vs exposed walls + partition finish | the old formula clamps walls net at 0 | 44,895,832,929,270,830,000,000 sqin | 0 | 60,829.2734 (provisional) |
| stageB seed 20261213 #1551 room-3 | wall A net of openings | wall A: the old formula clamps the net at 0 | 44,895,832,929,270,830,000,000 sqin | 0 | 13,802.9219 (provisional) |

<details><summary>input of the first row</summary>

```json
{"id":"room-3","name":"Room 3","length":58.1875,"width":"87,5625","height":"103.4375\"","openings":[{"id":"o3-3","name":"Двері-арка","w":"37 15/16","h":"45.4375","count":1,"wallId":"","at":62.3125,"sill":52.625},{"id":"o3-2","name":"Puerta","w":"1e9","h":"84,4375","count":-1152921504606847000,"wall":"A","t":0.375,"sill":32.1875,"swing":"sideways"},{"id":"o3-1","name":"Window door","w":"43.75\"","h":"131.875\"","wall":"D","t":0.8125}],"photos":[],"notes":"","outline":{"pts":[[0,0],[58.1875,0],[58.1875,41.08125],[31.39375,41.08125],[31.39375,87.5625],[0,87.5625]]},"walls":[{"id":"w3-2","x1":23.6875,"y1":10.8125,"x2":42.9375,"y2":10.8125,"th":"x"},{"id":"w3-1","x1":19.75,"y1":73.4375,"x2":34.625,"y2":73.4375}],"floorPos":{"x":68.875,"y":220.0625}}
```

</details>

**semantics**

| source | quantity | cause | amount | old | new (status) |
|---|---|---|---|---|---|
| clean seed 20261214 #1480 r1480 | volume vs net air | old volume = gross; net air leaves out the partitions' volume | 241,545.8848 cuin | 1,855,593.2849 | 1,614,047.4001 (exact) |
| clean seed 20261214 #1708 r1708 | volume vs net air | old volume = gross; net air leaves out the partitions' volume | 213,604.4531 cuin | 3,605,806.3184 | 3,392,201.8652 (exact) |
| clean seed 20261214 #766 r766 | volume vs net air | old volume = gross; net air leaves out the partitions' volume | 213,158.666 cuin | 5,111,254.7578 | 4,898,096.0918 (exact) |
| clean seed 20261214 #1685 r1685 | volume vs net air | old volume = gross; net air leaves out the partitions' volume | 198,973.3975 cuin | 3,298,866.4651 | 3,099,893.0676 (provisional) |
| clean seed 20261214 #561 r561 | volume vs net air | old volume = gross; net air leaves out the partitions' volume | 191,024.625 cuin | 2,492,129.4009 | 2,301,104.7759 (exact) |

<details><summary>input of the first row</summary>

```json
{"id":"r1480","name":"Room 1480","length":"18' 6 15/16","width":"72.8125\"","height":"114 5/16","openings":[{"id":"o1480-1","name":"Door","w":"2' 2 5/16","h":"74.3125\"","count":1,"wall":"D","t":0.40683965646581705}],"photos":[],"notes":"","walls":[{"id":"p1480-2","x1":1.8125,"y1":29.4375,"x2":186.78125,"y2":29.4375,"th":6},{"id":"p1480-1","x1":0,"y1":49.4375,"x2":222.9375,"y2":49.4375}]}
```

</details>

**numeric**

| source | quantity | cause | amount | old | new (status) |
|---|---|---|---|---|---|
| stageB seed 20261213 #272 room-0 | roomAreas openings | roomAreas rounds to 0.1 (and parses to 1/10 000") | 32,768 sqft | 241,699,216,574,707,000,000 | 241,699,216,574,707,040,000 (display) |
| stageB seed 20261213 #886 room-0 | roomAreas openings | roomAreas rounds to 0.1 (and parses to 1/10 000") | -32,768 sqft | 292,412,816,726,995,200,000 | 292,412,816,726,995,170,000 (display) |
| stageB seed 20261213 #1398 room-0 | roomAreas openings | roomAreas rounds to 0.1 (and parses to 1/10 000") | 16,384 sqft | 137,522,503,906,519,170,000 | 137,522,503,906,519,190,000 (display) |
| stageB seed 20261213 #1754 room-1 | roomAreas openings | roomAreas rounds to 0.1 (and parses to 1/10 000") | 16,384 sqft | 145,071,104,232,768,820,000 | 145,071,104,232,768,830,000 (display) |
| stageB seed 20261213 #1788 room-0 | roomAreas openings | roomAreas rounds to 0.1 (and parses to 1/10 000") | 16,384 sqft | 134,510,431,531,175,660,000 | 134,510,431,531,175,670,000 (display) |

<details><summary>input of the first row</summary>

```json
{"id":"room-0","name":"Room 0","length":129.8125,"width":"157,125","height":"102,5","openings":[{"id":"o0-3","name":"Arch","w":32,"h":"31.1875","wall":"Z"},{"id":"o0-2","name":"Двері-арка","w":"33 9/16","h":"38,5","count":1,"wall":"A","t":0.8125,"swing":"sideways"},{"id":"o0-1","name":"Двері-арка","w":"45.5625\"","h":"5' 1 14/16","count":"12345678901234567890","wall":"C","sill":33.875,"swing":"in"}],"photos":[],"notes":"","parts":[{"id":"p0-1","name":"cut","kind":"cut","length":"12 11/16","depth":"10 8/16"}],"walls":[{"id":"w0-2","x1":29.75,"y1":73.6875,"x2":87.25,"y2":73.6875,"th":"x","niche":{"at":1,"w":8,"h":12,"y":40,"side":1,"shelves":2}},{"id":"w0-1","x1":-19.9375,"y1":-33.125,"x2":83.375,"y2":-33.125,"glassTop":true}]}
```

</details>

**missing-parameter**

| source | quantity | cause | amount | old | new (status) |
|---|---|---|---|---|---|
| stageB seed 20261213 #1551 room-3 | wall A net of openings | wall A: openings placed by a decision or not carried over | -44,895,832,929,270,830,000,000 sqin | 0 | 13,802.9219 (provisional) |
| stageB seed 20261213 #886 room-0 | wall C net of openings | wall C: openings placed by a decision or not carried over | -42,107,445,608,687,310,000,000 sqin | 0 | 19,187.2188 (provisional) |
| stageB seed 20261213 #1351 room-1 | wall A net of openings | wall A: openings placed by a decision or not carried over | -37,243,248,121,600,883,000,000 sqin | 0 | 7,471.1406 (provisional) |
| stageB seed 20261213 #1448 room-3 | wall B net of openings | wall B: openings placed by a decision or not carried over | -36,390,817,573,717,200,000,000 sqin | 0 | 13,053.2852 (provisional) |
| stageB seed 20261213 #272 room-0 | wall C net of openings | wall C: openings placed by a decision or not carried over | -34,804,687,186,757,810,000,000 sqin | 0 | 13,305.7813 (provisional) |

<details><summary>input of the first row</summary>

```json
{"id":"room-3","name":"Room 3","length":"134.3125\"","width":"15' 8 13/16","height":"95,6875","openings":[{"id":"o3-2","name":"Przejście","w":"26.9375","h":"135\"","count":"12345678901234567890","wall":"A","hinge":"right"},{"id":"prototype","name":"Okno","w":"21 8/16","h":"67,6875","count":2,"wallId":"e2","at":null}],"photos":[],"notes":"","parts":[{"id":"p3-1","name":"niche","kind":"add","length":"9.3125\"","depth":"9,9375","wall":"B","pos":"start"}],"floorPos":{"x":-98.6875,"y":60.5625}}
```

</details>

`new-suspect`: **0**. Any would be listed here with its input and block C4 (decision Q2).

## 7. Free-text formulas F5 / F6 / F7 (decision Q3)

Each text is built from known numbers and declares the flaw it exercises. The formula is first checked against its own documented
formula on those numbers (an undeclared mismatch fails), then against the engine on the same room drawn as a canonical room.
F6 is `calculateRoomAreas` at `app/api/parse-calculator-estimate/route.ts:89`, F7 at `app/api/parse-estimate/route.ts:55`.

| formula | text | quantity | formula's value | compared with | class | cause |
|---|---|---|---|---|---|---|
| F6 calculator | t1 | net walls (own formula, known numbers) | 307 | 307 | agree |  |
| F6 calculator | t1 | net walls vs engine exposed walls | 307 | 307 | agree |  |
| F6 calculator | t1 | ceiling vs engine gross ceiling | 120 | 120 | agree |  |
| F7 estimates | t1 | net walls (own formula, known numbers) | 307 | 307 | agree |  |
| F7 estimates | t1 | net walls vs engine exposed walls | 307 | 307 | agree |  |
| F7 estimates | t1 | ceiling vs engine gross ceiling | 120 | 120 | agree |  |
| F7 estimates | t1 | gross walls vs engine walls gross | 352 | 352 | agree |  |
| F6 calculator | t2 | net walls (own formula, known numbers) | 322.2222 | 322.2222 | agree |  |
| F6 calculator | t2 | net walls vs engine exposed walls | 322.2222 | 322.2222 | agree |  |
| F6 calculator | t2 | ceiling vs engine gross ceiling | 120 | 120 | agree |  |
| F7 estimates | t2 | net walls (own formula, known numbers) | 322.2222 | 322.2222 | agree |  |
| F7 estimates | t2 | net walls vs engine exposed walls | 322.2222 | 322.2222 | agree |  |
| F7 estimates | t2 | ceiling vs engine gross ceiling | 120 | 120 | agree |  |
| F7 estimates | t2 | gross walls vs engine walls gross | 352 | 352 | agree |  |
| F6 calculator | t3 | net walls (own formula, known numbers) | 408 | 408 | agree |  |
| F6 calculator | t3 | net walls vs engine exposed walls | 408 | 408 | agree |  |
| F6 calculator | t3 | ceiling vs engine gross ceiling | 154 | 154 | agree |  |
| F7 estimates | t3 | all | — | — | legacy-error | a Ukrainian height word («висота 9 фут») is not read: the estimates route's two height patterns use \w, which does not match Cyrillic letters (the calculator route has a third pattern that does) — the formula gives nothing |
| F6 calculator | t4 | net walls (own formula, known numbers) | 331 | 313.5 | legacy-error | only the first group of doors (or windows) in the text is read; a second one is left out (17.5) |
| F6 calculator | t4 | net walls vs engine exposed walls | 331 | 313.5 | legacy-error | only the first group of doors (or windows) in the text is read; a second one is left out (17.5) |
| F6 calculator | t4 | ceiling vs engine gross ceiling | 120 | 120 | agree |  |
| F7 estimates | t4 | net walls (own formula, known numbers) | 331 | 313.5 | legacy-error | only the first group of doors (or windows) in the text is read; a second one is left out (17.5) |
| F7 estimates | t4 | net walls vs engine exposed walls | 331 | 313.5 | legacy-error | only the first group of doors (or windows) in the text is read; a second one is left out (17.5) |
| F7 estimates | t4 | ceiling vs engine gross ceiling | 120 | 120 | agree |  |
| F7 estimates | t4 | gross walls vs engine walls gross | 352 | 352 | agree |  |
| F6 calculator | t5 | net walls (own formula, known numbers) | 352 | 331 | legacy-error | a door or window written without a count ("door 3x7") is not read (21) |
| F6 calculator | t5 | net walls vs engine exposed walls | 352 | 331 | legacy-error | a door or window written without a count ("door 3x7") is not read (21) |
| F6 calculator | t5 | ceiling vs engine gross ceiling | 120 | 120 | agree |  |
| F7 estimates | t5 | net walls (own formula, known numbers) | 352 | 331 | legacy-error | a door or window written without a count ("door 3x7") is not read (21) |
| F7 estimates | t5 | net walls vs engine exposed walls | 352 | 331 | legacy-error | a door or window written without a count ("door 3x7") is not read (21) |
| F7 estimates | t5 | ceiling vs engine gross ceiling | 120 | 120 | agree |  |
| F7 estimates | t5 | gross walls vs engine walls gross | 352 | 352 | agree |  |
| F6 calculator | t6 | net walls (own formula, known numbers) | 0 | 334.2222 | legacy-error | the text mixes ft and inches: every number is read as ft (an 32x80-inch door becomes 32 × 80 ft) (-334.2222) |
| F6 calculator | t6 | net walls vs engine exposed walls | 0 | 334.2222 | legacy-error | the text mixes ft and inches: every number is read as ft (an 32x80-inch door becomes 32 × 80 ft) (-334.2222) |
| F6 calculator | t6 | ceiling vs engine gross ceiling | 120 | 120 | agree |  |
| F7 estimates | t6 | net walls (own formula, known numbers) | 0 | 334.2222 | legacy-error | the text mixes ft and inches: every number is read as ft (an 32x80-inch door becomes 32 × 80 ft) (-334.2222) |
| F7 estimates | t6 | net walls vs engine exposed walls | 0 | 334.2222 | legacy-error | the text mixes ft and inches: every number is read as ft (an 32x80-inch door becomes 32 × 80 ft) (-334.2222) |
| F7 estimates | t6 | ceiling vs engine gross ceiling | 120 | 120 | agree |  |
| F7 estimates | t6 | gross walls vs engine walls gross | 352 | 352 | agree |  |
| F6 calculator | t7 | all | — | — | missing-parameter | the text has no height: the formula gives nothing (no default) |
| F7 estimates | t7 | all | — | — | missing-parameter | the text has no height: the formula gives nothing (no default) |
| F6 calculator | t8 | net walls (own formula, known numbers) | 352 | 352 | agree |  |
| F6 calculator | t8 | net walls vs engine exposed walls | 352 | 352 | agree |  |
| F6 calculator | t8 | ceiling vs engine gross ceiling | 120 | 120 | agree |  |
| F7 estimates | t8 | net walls (own formula, known numbers) | 352 | 352 | agree |  |
| F7 estimates | t8 | net walls vs engine exposed walls | 352 | 352 | agree |  |
| F7 estimates | t8 | ceiling vs engine gross ceiling | 120 | 120 | agree |  |
| F7 estimates | t8 | gross walls vs engine walls gross | 352 | 352 | agree |  |
| F5 calculateBathroomAreas | b1 | showerWalls (own formula, known numbers) | 80 | 80 | agree |  |
| F5 calculateBathroomAreas | b1 | pan (own formula, known numbers) | 12.5 | 12.5 | agree |  |
| F5 calculateBathroomAreas | b1 | floorTotal (own formula, known numbers) | 40 | 40 | agree |  |
| F5 calculateBathroomAreas | b1 | floorOutside (own formula, known numbers) | 27.5 | 27.5 | agree |  |
| F5 calculateBathroomAreas | b1 | paintArea (own formula, known numbers) | 148 | 148 | agree |  |
| F5 calculateBathroomAreas | b1 | ceiling (own formula, known numbers) | 40 | 40 | agree |  |
| F5 calculateBathroomAreas | b1 | floor total vs engine gross floor | 40 | 40 | agree |  |
| F5 calculateBathroomAreas | b1 | ceiling vs engine gross ceiling | 40 | 40 | agree |  |
| F5 calculateBathroomAreas | b1 | paint area vs engine (exposed walls − F5 shower walls + ceiling) | 148 | 150.2222 | semantics | a fixed 20 sq ft door allowance instead of the drawn doors and windows (-2.2222) |
| F5 calculateBathroomAreas | b1 | shower walls / pan / floor outside the pan | 80 | — | no-counterpart | the engine has no shower zone, tub or pan: these quantities need fixtures in the model (missing quantity) |
| F5 calculateBathroomAreas | b2 | showerWalls (own formula, known numbers) | 112 | 112 | agree |  |
| F5 calculateBathroomAreas | b2 | pan (own formula, known numbers) | 24 | 24 | agree |  |
| F5 calculateBathroomAreas | b2 | floorTotal (own formula, known numbers) | 80 | 80 | agree |  |
| F5 calculateBathroomAreas | b2 | floorOutside (own formula, known numbers) | 56 | 56 | agree |  |
| F5 calculateBathroomAreas | b2 | paintArea (own formula, known numbers) | 236 | 236 | agree |  |
| F5 calculateBathroomAreas | b2 | ceiling (own formula, known numbers) | 80 | 80 | agree |  |
| F5 calculateBathroomAreas | b2 | floor total vs engine gross floor | 80 | 80 | agree |  |
| F5 calculateBathroomAreas | b2 | ceiling vs engine gross ceiling | 80 | 80 | agree |  |
| F5 calculateBathroomAreas | b2 | paint area vs engine (exposed walls − F5 shower walls + ceiling) | 236 | 238.2222 | semantics | a fixed 20 sq ft door allowance instead of the drawn doors and windows (-2.2222) |
| F5 calculateBathroomAreas | b2 | shower walls / pan / floor outside the pan | 112 | — | no-counterpart | the engine has no shower zone, tub or pan: these quantities need fixtures in the model (missing quantity) |
| F5 calculateBathroomAreas | b3 | showerWalls (own formula, known numbers) | 56 | 56 | agree |  |
| F5 calculateBathroomAreas | b3 | pan (own formula, known numbers) | 12 | 12 | agree |  |
| F5 calculateBathroomAreas | b3 | floorTotal (own formula, known numbers) | 63 | 63 | agree |  |
| F5 calculateBathroomAreas | b3 | floorOutside (own formula, known numbers) | 51 | 51 | agree |  |
| F5 calculateBathroomAreas | b3 | paintArea (own formula, known numbers) | 243 | 243 | agree |  |
| F5 calculateBathroomAreas | b3 | ceiling (own formula, known numbers) | 63 | 63 | agree |  |
| F5 calculateBathroomAreas | b3 | floor total vs engine gross floor | 63 | 63 | agree |  |
| F5 calculateBathroomAreas | b3 | ceiling vs engine gross ceiling | 63 | 63 | agree |  |
| F5 calculateBathroomAreas | b3 | paint area vs engine (exposed walls − F5 shower walls + ceiling) | 243 | 245.2222 | semantics | a fixed 20 sq ft door allowance instead of the drawn doors and windows (-2.2222) |
| F5 calculateBathroomAreas | b3 | shower walls / pan / floor outside the pan | 56 | — | no-counterpart | the engine has no shower zone, tub or pan: these quantities need fixtures in the model (missing quantity) |
| F5 calculateBathroomAreas | b4 | showerWalls (own formula, known numbers) | 80.94 | 80.9444 | numeric | rounded to 0.01 sq ft (-0.0044) |
| F5 calculateBathroomAreas | b4 | pan (own formula, known numbers) | 13.33 | 13.3333 | numeric | rounded to 0.01 sq ft (-0.0033) |
| F5 calculateBathroomAreas | b4 | floorTotal (own formula, known numbers) | 44.44 | 44.4444 | numeric | rounded to 0.01 sq ft (-0.0044) |
| F5 calculateBathroomAreas | b4 | floorOutside (own formula, known numbers) | 31.11 | 31.1111 | numeric | rounded to 0.01 sq ft (-0.0011) |
| F5 calculateBathroomAreas | b4 | paintArea (own formula, known numbers) | 157.61 | 157.6111 | numeric | rounded to 0.01 sq ft (-0.0011) |
| F5 calculateBathroomAreas | b4 | ceiling (own formula, known numbers) | 44.44 | 44.4444 | numeric | rounded to 0.01 sq ft (-0.0044) |
| F5 calculateBathroomAreas | b4 | shower depth | 30 | 36 | missing-parameter | the text has no shower depth: the formula assumes 30 inches |
| F5 calculateBathroomAreas | b4 | floor total vs engine gross floor | 44.44 | 44.4444 | numeric | rounded to 0.01 sq ft (each F5 output is rounded; a sum of three may move by 0.015) (-0.0044) |
| F5 calculateBathroomAreas | b4 | ceiling vs engine gross ceiling | 44.44 | 44.4444 | numeric | rounded to 0.01 sq ft (each F5 output is rounded; a sum of three may move by 0.015) (-0.0044) |
| F5 calculateBathroomAreas | b4 | paint area vs engine (exposed walls − F5 shower walls + ceiling) | 157.61 | 159.8378 | semantics+numeric | a fixed 20 sq ft door allowance instead of the drawn doors and windows (-2.2222); rounded to 0.01 sq ft (each F5 output is rounded; a sum of three may move by 0.015) (-0.0056) |
| F5 calculateBathroomAreas | b4 | shower walls / pan / floor outside the pan | 80.94 | — | no-counterpart | the engine has no shower zone, tub or pan: these quantities need fixtures in the model (missing quantity) |
| F5 calculateBathroomAreas | b5 | showerWalls (own formula, known numbers) | 960 | 80 | legacy-error | the text mixes ft and inches: a height in inches is read as ft (880) |
| F5 calculateBathroomAreas | b5 | pan (own formula, known numbers) | 12.5 | 12.5 | agree |  |
| F5 calculateBathroomAreas | b5 | floorTotal (own formula, known numbers) | 40 | 40 | agree |  |
| F5 calculateBathroomAreas | b5 | floorOutside (own formula, known numbers) | 27.5 | 27.5 | agree |  |
| F5 calculateBathroomAreas | b5 | paintArea (own formula, known numbers) | 1,556 | 148 | legacy-error | the text mixes ft and inches: a height in inches is read as ft (1,408) |
| F5 calculateBathroomAreas | b5 | ceiling (own formula, known numbers) | 40 | 40 | agree |  |
| F5 calculateBathroomAreas | b5 | floor total vs engine gross floor | 40 | 40 | agree |  |
| F5 calculateBathroomAreas | b5 | ceiling vs engine gross ceiling | 40 | 40 | agree |  |
| F5 calculateBathroomAreas | b5 | paint area vs engine (exposed walls − F5 shower walls + ceiling) | 1,556 | 40 | semantics+legacy-error | a fixed 20 sq ft door allowance instead of the drawn doors and windows (-2.2222); the text mixes ft and inches: a height in inches is read as ft (1,518.2222) |
| F5 calculateBathroomAreas | b5 | shower walls / pan / floor outside the pan | 960 | — | no-counterpart | the engine has no shower zone, tub or pan: these quantities need fixtures in the model (missing quantity) |

Flaws found (legacy-error): **second-group** — only the first group of doors (or windows) in the text is read; a second one is left out; **no-count** — a door or window written without a count ("door 3x7") is not read; **mixed-units** — the text mixes ft and inches: every number is read as ft (an 32x80-inch door becomes 32 × 80 ft); **mixed-units-height** — the text mixes ft and inches: a height in inches is read as ft; **cyrillic-height** — a Ukrainian height word («висота 9 фут») is not read: the estimates route's two height patterns use \w, which does not match Cyrillic letters (the calculator route has a third pattern that does) — the formula gives nothing.

## 7a. Dimension text recognition in EN, UK, PL, ES — baseline for a future fix

Regression cases for the text formulas in the four QuoteMaister languages (`tests/unit/geo/c4Lang.mjs`). `want` is what the
person meant; `outcome` is what the formula reads **today**: `read` (right numbers), `wrong` (numbers, but wrong ones) or
`nothing`. The regression keeps these outcomes, so a future fix shows as a reviewed change; the target is `read` everywhere.

| lang | case | formula | text | outcome today | reads | meant |
|---|---|---|---|---|---|---|
| EN | room-ft | F6 | Paint room 12x10 ft, ceiling 8 ft, 1 door 3x7 | read | wallNet 331, ceiling 120 | wallNet 331, ceiling 120 |
| EN | room-ft | F7 | Paint room 12x10 ft, ceiling 8 ft, 1 door 3x7 | read | wallNet 331, ceiling 120 | wallNet 331, ceiling 120 |
| EN | room-in | F6 | Paint bedroom 144 x 120 inches, height 96 inches, 1 door 32x80 | read | wallNet 334.2222, ceiling 120 | wallNet 334.2222, ceiling 120 |
| EN | room-in | F7 | Paint bedroom 144 x 120 inches, height 96 inches, 1 door 32x80 | read | wallNet 334.2222, ceiling 120 | wallNet 334.2222, ceiling 120 |
| EN | bath | F5 | Bathroom 96x60 inches, ceiling 96 inches, shower 60x30 inches | read | floorTotal 40, showerWalls 80 | floorTotal 40, showerWalls 80 |
| EN | bath-shower | F5 | Bathroom 96x60 inches, ceiling 96 inches, shower 40x36 inches | read | floorTotal 40, showerWalls 74.67 | floorTotal 40, showerWalls 74.6667 |
| UK | room-ft | F6 | Пофарбувати кімнату 12 на 10 фут, висота 8 фут, 1 двері 3 на 7 | read | wallNet 331, ceiling 120 | wallNet 331, ceiling 120 |
| UK | room-ft | F7 | Пофарбувати кімнату 12 на 10 фут, висота 8 фут, 1 двері 3 на 7 | **nothing** | — | wallNet 331, ceiling 120 |
| UK | room-ft-стеля | F6 | Пофарбувати кімнату 12 на 10 фут, стеля 8 фут, 1 двері 3 на 7 | read | wallNet 331, ceiling 120 | wallNet 331, ceiling 120 |
| UK | room-ft-стеля | F7 | Пофарбувати кімнату 12 на 10 фут, стеля 8 фут, 1 двері 3 на 7 | **nothing** | — | wallNet 331, ceiling 120 |
| UK | room-in | F6 | Пофарбувати спальню 144 на 120 дюймів, висота 96 дюймів, 1 двері 32 на 80 | read | wallNet 334.2222, ceiling 120 | wallNet 334.2222, ceiling 120 |
| UK | room-in | F7 | Пофарбувати спальню 144 на 120 дюймів, висота 96 дюймів, 1 двері 32 на 80 | **nothing** | — | wallNet 334.2222, ceiling 120 |
| UK | bath | F5 | Ванна кімната 96 на 60 дюймів, висота 96 дюймів, душ 60 на 30 дюймів | read | floorTotal 40, showerWalls 80 | floorTotal 40, showerWalls 80 |
| UK | bath-shower | F5 | Ванна кімната 96 на 60 дюймів, висота 96 дюймів, душ 40 на 36 дюймів | **wrong** | floorTotal 40, showerWalls 80 | floorTotal 40, showerWalls 74.6667 |
| PL | room-ft | F6 | Pomalować pokój 12 x 10 stóp, wysokość 8 stóp, 1 drzwi 3x7 | **nothing** | — | wallNet 331, ceiling 120 |
| PL | room-ft | F7 | Pomalować pokój 12 x 10 stóp, wysokość 8 stóp, 1 drzwi 3x7 | **nothing** | — | wallNet 331, ceiling 120 |
| PL | room-in | F6 | Pomalować sypialnię 144 x 120 cali, wysokość 96 cali, 1 drzwi 32x80 | **nothing** | — | wallNet 334.2222, ceiling 120 |
| PL | room-in | F7 | Pomalować sypialnię 144 x 120 cali, wysokość 96 cali, 1 drzwi 32x80 | **nothing** | — | wallNet 334.2222, ceiling 120 |
| PL | bath | F5 | Łazienka 96 x 60 cali, wysokość 96 cali, prysznic 60x30 cali | **nothing** | — | floorTotal 40, showerWalls 80 |
| PL | bath-shower | F5 | Łazienka 96 x 60 cali, wysokość 96 cali, prysznic 40x36 cali | **nothing** | — | floorTotal 40, showerWalls 74.6667 |
| ES | room-ft | F6 | Pintar habitación 12 x 10 pies, altura 8 pies, 1 puerta 3x7 | **nothing** | — | wallNet 331, ceiling 120 |
| ES | room-ft | F7 | Pintar habitación 12 x 10 pies, altura 8 pies, 1 puerta 3x7 | **nothing** | — | wallNet 331, ceiling 120 |
| ES | room-in | F6 | Pintar dormitorio 144 x 120 pulgadas, altura 96 pulgadas, 1 puerta 32x80 | **nothing** | — | wallNet 334.2222, ceiling 120 |
| ES | room-in | F7 | Pintar dormitorio 144 x 120 pulgadas, altura 96 pulgadas, 1 puerta 32x80 | **nothing** | — | wallNet 334.2222, ceiling 120 |
| ES | bath | F5 | Baño 96 x 60 pulgadas, altura 96 pulgadas, ducha 60x30 pulgadas | **nothing** | — | floorTotal 40, showerWalls 80 |
| ES | bath-shower | F5 | Baño 96 x 60 pulgadas, altura 96 pulgadas, ducha 40x36 pulgadas | **nothing** | — | floorTotal 40, showerWalls 74.6667 |

| language / formula | read | wrong | nothing |
|---|---|---|---|
| EN F6 | 2 | 0 | 0 |
| EN F7 | 2 | 0 | 0 |
| EN F5 | 2 | 0 | 0 |
| UK F6 | 3 | 0 | 0 |
| UK F7 | 0 | 0 | 3 |
| UK F5 | 1 | 1 | 0 |
| PL F6 | 0 | 0 | 2 |
| PL F7 | 0 | 0 | 2 |
| PL F5 | 0 | 0 | 2 |
| ES F6 | 0 | 0 | 2 |
| ES F7 | 0 | 0 | 2 |
| ES F5 | 0 | 0 | 2 |

To fix later: 16 of 26 cases.

## 8. Eleven construction scenarios (requirement 7)

### S1 — rectangular room 12' × 10' × 8', one door, one window

|  | quantity | by hand | engine: direct canonical | engine: migrated | old (F1) |
|---|---|---|---|---|---|
| room | grossFloor | 17,280 — 144 × 120 = 17 280 | 17,280 | 17,280 | — |
| room | perimeter | 528 — 2 × (144 + 120) = 528 | 528 | 528 | — |
| room | wallsGross | 50,688 — 528 × 96 = 50 688 | 50,688 | 50,688 | — |
| room | openings | 4,288 — 32 × 80 + 36 × 48 = 2 560 + 1 728 = 4 288 | 4,288 | 4,288 | — |
| room | exposedWalls | 46,400 — 50 688 − 4 288 = 46 400 | 46,400 | 46,400 | — |
| room | exposedFloor | 17,280 — no partitions: = gross | 17,280 | 17,280 | — |
| room | grossVolume | 1,658,880 — 17 280 × 96 = 1 658 880 | 1,658,880 | 1,658,880 | — |
| room | netAir | 1,658,880 — no partitions: = gross | 1,658,880 | 1,658,880 | — |
| room | oldWallsNet | 46,400 — F1: 50 688 − 4 288 (the same) | — | — | 46,400 |

| calculator | task | engine quantity | value and status |
|---|---|---|---|
| paint-walls | `paint_walls_sqft` (sq ft) | exposed.wallsTotal + partitionSurfaces.finish.total | room: 46,400 + 0 |
| paint-ceiling | `paint_ceiling_sqft` (sq ft) | exposed.ceiling.exposed | room: 17,280 |
| flooring | `lvp_install_sqft` (sq ft) | exposed.floor.exposed | room: 17,280 |
| floor-tile | `floor_tile_sqft` (sq ft) | exposed.floor.exposed | room: 17,280 |
| wall-tile | `wall_tile_sqft` (sq ft) | exposed.walls[] + partitions[].faces / ends / top | room: 46,400 |
| drywall | `drywall_install_sqft` (sq ft) | totals.wallsGross + partitions[].faces | room: 50,688 |
| baseboard | `baseboard_install` (lin ft) | — | **missing quantity**: a linear run along the walls less the door widths (and around partitions) — the engine measures no linear runs yet |
| door-casing | `(trim)` (lin ft) | — | **missing quantity**: the perimeter of each opening as a linear run — not measured |
| shower-zone | `br_wall_tile_sqft / br_pan_mosaic_sqft` (sq ft) | — | **missing quantity**: the shower / tub zone (pan, tiled shower walls): fixtures and zones are not in the model |

Missing parameters: none. Consequence for the estimate and purchasing: every quantity exact; the old formula and the engine agree.

### S2 — bathroom 8' × 5' × 8', door 30 × 80, window 24 × 36

|  | quantity | by hand | engine: direct canonical | engine: migrated | old (F1) |
|---|---|---|---|---|---|
| room | grossFloor | 5,760 — 96 × 60 = 5 760 | 5,760 | 5,760 | — |
| room | perimeter | 312 — 2 × 156 = 312 | 312 | 312 | — |
| room | wallsGross | 29,952 — 312 × 96 = 29 952 | 29,952 | 29,952 | — |
| room | openings | 3,264 — 2 400 + 864 = 3 264 | 3,264 | 3,264 | — |
| room | exposedWalls | 26,688 — 29 952 − 3 264 = 26 688 | 26,688 | 26,688 | — |
| room | exposedFloor | 5,760 — = gross | 5,760 | 5,760 | — |
| room | oldWallsNet | 26,688 — F1: the same | — | — | 26,688 |

| calculator | task | engine quantity | value and status |
|---|---|---|---|
| paint-walls | `paint_walls_sqft` (sq ft) | exposed.wallsTotal + partitionSurfaces.finish.total | room: 26,688 + 0 |
| paint-ceiling | `paint_ceiling_sqft` (sq ft) | exposed.ceiling.exposed | room: 5,760 |
| flooring | `lvp_install_sqft` (sq ft) | exposed.floor.exposed | room: 5,760 |
| floor-tile | `floor_tile_sqft` (sq ft) | exposed.floor.exposed | room: 5,760 |
| wall-tile | `wall_tile_sqft` (sq ft) | exposed.walls[] + partitions[].faces / ends / top | room: 26,688 |
| drywall | `drywall_install_sqft` (sq ft) | totals.wallsGross + partitions[].faces | room: 29,952 |
| baseboard | `baseboard_install` (lin ft) | — | **missing quantity**: a linear run along the walls less the door widths (and around partitions) — the engine measures no linear runs yet |
| door-casing | `(trim)` (lin ft) | — | **missing quantity**: the perimeter of each opening as a linear run — not measured |
| shower-zone | `br_wall_tile_sqft / br_pan_mosaic_sqft` (sq ft) | — | **missing quantity**: the shower / tub zone (pan, tiled shower walls): fixtures and zones are not in the model |

Missing parameters: shower / tub zone (F5 computes it from the text; the drawn room has no fixtures). Consequence for the estimate and purchasing: room areas exact; the shower zone (tile walls, pan) is not in the engine — F5 stays the source for it until fixtures are modelled.

### S3 — shower with a partition: 36" wet wall from wall A, 4.5" thick, full height

|  | quantity | by hand | engine: direct canonical | engine: migrated | old (F1) |
|---|---|---|---|---|---|
| room | grossFloor | 7,200 — 120 × 60 = 7 200 | 7,200 | 7,200 | — |
| room | partitionFinish | 7,344 — faces 2 × 36 × 96 = 6 912; free end 4.5 × 96 = 432; end on wall A hidden → 7 344 | 7,344 | 7,344 | — |
| room | exposedFloor | 7,038 — 7 200 − 36 × 4.5 = 7 038 | 7,038 | 7,038 | — |
| room | exposedWalls | 34,128 — room walls 2 × (120 + 60) × 96 = 34 560, less the end on A 4.5 × 96 = 432 → 34 128 | 34,128 | 34,128 | — |
| room | partitionVolume | 15,552 — 36 × 4.5 × 96 = 15 552 | 15,552 | 15,552 | — |
| room | netAir | 675,648 — 691 200 − 15 552 = 675 648 | 675,648 | 675,648 | — |
| room | oldInner | 6,912 — F1: 6 912 − 432 (end on the wall) + 432 (free end) = 6 912 | — | — | 6,912 |
| room | oldWallsNet | 41,472 — F1: 34 560 + 6 912 = 41 472 | — | — | 41,472 |

|  | quantity | old | new | class | components |
|---|---|---|---|---|---|
| room | walls gross (old field) | 41,472 | 34,560 (exact) | semantics | semantics: the old field adds the partitions' surfaces (inner walls) to the room walls (6,912) |
| room | inner walls (partitions) | 6,912 | 7,344 (exact) | semantics | semantics: partition p end a: the wall area behind an end on a wall — old: taken off the partition; new: taken off the room wall (exposed walls) (-432) |
| room | floor vs exposed floor | 7,200 | 7,038 (exact) | semantics | semantics: old floor = gross; the engine's exposed floor leaves out the partitions' footprint (162) |
| room | ceiling vs exposed ceiling | 7,200 | 7,038 (exact) | semantics | semantics: old ceiling = gross; the engine's exposed ceiling leaves out the partitions' footprint (162) |
| room | volume vs net air | 691,200 | 675,648 (exact) | semantics | semantics: old volume = gross; net air leaves out the partitions' volume (15,552) |

| calculator | task | engine quantity | value and status |
|---|---|---|---|
| paint-walls | `paint_walls_sqft` (sq ft) | exposed.wallsTotal + partitionSurfaces.finish.total | room: 34,128 + 7,344 |
| paint-ceiling | `paint_ceiling_sqft` (sq ft) | exposed.ceiling.exposed | room: 7,038 |
| flooring | `lvp_install_sqft` (sq ft) | exposed.floor.exposed | room: 7,038 |
| floor-tile | `floor_tile_sqft` (sq ft) | exposed.floor.exposed | room: 7,038 |
| wall-tile | `wall_tile_sqft` (sq ft) | exposed.walls[] + partitions[].faces / ends / top | room: 34,128 |
| drywall | `drywall_install_sqft` (sq ft) | totals.wallsGross + partitions[].faces | room: 34,560 |
| baseboard | `baseboard_install` (lin ft) | — | **missing quantity**: a linear run along the walls less the door widths (and around partitions) — the engine measures no linear runs yet |
| door-casing | `(trim)` (lin ft) | — | **missing quantity**: the perimeter of each opening as a linear run — not measured |
| shower-zone | `br_wall_tile_sqft / br_pan_mosaic_sqft` (sq ft) | — | **missing quantity**: the shower / tub zone (pan, tiled shower walls): fixtures and zones are not in the model |

Missing parameters: curb and glass door: drawn only if modelled as partitions. Consequence for the estimate and purchasing: the old walls net equals exposed walls + partition finish (34 128 + 7 344 = 41 472); the old inner walls put the wall contact on the partition (semantics).

### S4 — shower bench: slab 24" × 12", 3" thick, top at 18", free in the room

|  | quantity | by hand | engine: direct canonical | engine: migrated | old (F1) |
|---|---|---|---|---|---|
| room | partitionFinish | 792 — faces 2 × 24 × 3 = 144; ends 2 × 12 × 3 = 72; top and bottom 2 × 24 × 12 = 576 → 792 | 792 | 792 | — |
| room | exposedFloor | 7,200 — a slab off the floor covers no floor: 7 200 | 7,200 | 7,200 | — |
| room | partitionVolume | 864 — 24 × 12 × 3 = 864 | 864 | 864 | — |
| room | oldInner | 0 — F1 skips benches (float): 0 | — | — | 0 |

|  | quantity | old | new | class | components |
|---|---|---|---|---|---|
| room | inner walls (partitions) | 0 | 792 (exact) | semantics | semantics: bench / shelf slab b: the old formula skips it; the engine measures its finish surfaces (-792) |
| room | walls net (old field) vs exposed walls + partition finish | 34,560 | 35,352 (exact) | semantics | semantics: bench / shelf slab b: skipped by the old formula (its surfaces, less the wall it covers) (-792) |
| room | volume vs net air | 691,200 | 690,336 (exact) | semantics | semantics: old volume = gross; net air leaves out the partitions' volume (864) |

| calculator | task | engine quantity | value and status |
|---|---|---|---|
| paint-walls | `paint_walls_sqft` (sq ft) | exposed.wallsTotal + partitionSurfaces.finish.total | room: 34,560 + 792 |
| paint-ceiling | `paint_ceiling_sqft` (sq ft) | exposed.ceiling.exposed | room: 7,200 |
| flooring | `lvp_install_sqft` (sq ft) | exposed.floor.exposed | room: 7,200 |
| floor-tile | `floor_tile_sqft` (sq ft) | exposed.floor.exposed | room: 7,200 |
| wall-tile | `wall_tile_sqft` (sq ft) | exposed.walls[] + partitions[].faces / ends / top | room: 34,560 |
| drywall | `drywall_install_sqft` (sq ft) | totals.wallsGross + partitions[].faces | room: 34,560 |
| baseboard | `baseboard_install` (lin ft) | — | **missing quantity**: a linear run along the walls less the door widths (and around partitions) — the engine measures no linear runs yet |
| door-casing | `(trim)` (lin ft) | — | **missing quantity**: the perimeter of each opening as a linear run — not measured |
| shower-zone | `br_wall_tile_sqft / br_pan_mosaic_sqft` (sq ft) | — | **missing quantity**: the shower / tub zone (pan, tiled shower walls): fixtures and zones are not in the model |

Missing parameters: a bench against a wall (face on the room wall): see the not-yet-computable list. Consequence for the estimate and purchasing: the old formula has no bench surfaces at all (semantics: it measures walls); tile for a bench comes from the engine only.

### S5 — glass partition: 40" panel from wall A, 0.5" glass

|  | quantity | by hand | engine: direct canonical | engine: migrated | old (F1) |
|---|---|---|---|---|---|
| room | partitionFinish | 0 — glass is never a finish surface: 0 | 0 | 0 | — |
| room | glassTotal | 7,728 — glass faces 2 × 40 × 96 = 7 680 + free edge 0.5 × 96 = 48 → 7 728 (glass, apart) | 7,728 | 7,728 | — |
| room | exposedWalls | 41,424 — 41 472 − 0.5 × 96 = 41 424 (the panel's edge covers wall A) | 41,424 | 41,424 | — |
| room | oldInner | 0 — F1 skips glass: 0 | — | — | 0 |
| room | oldWallsNet | 41,472 — F1: 41 472 (the wall area behind the glass edge stays in — legacy-error 48) | — | — | 41,472 |

|  | quantity | old | new | class | components |
|---|---|---|---|---|---|
| room | walls net (old field) vs exposed walls + partition finish | 41,472 | 41,424 (exact) | legacy-error | legacy-error: glass partition g: its ends cover the room wall; the old formula skips glass and leaves that wall area in (48) |
| room | floor vs exposed floor | 11,520 | 11,500 (exact) | semantics | semantics: old floor = gross; the engine's exposed floor leaves out the partitions' footprint (20) |
| room | ceiling vs exposed ceiling | 11,520 | 11,500 (exact) | semantics | semantics: old ceiling = gross; the engine's exposed ceiling leaves out the partitions' footprint (20) |
| room | volume vs net air | 1,105,920 | 1,104,000 (exact) | semantics | semantics: old volume = gross; net air leaves out the partitions' volume (1,920) |

| calculator | task | engine quantity | value and status |
|---|---|---|---|
| paint-walls | `paint_walls_sqft` (sq ft) | exposed.wallsTotal + partitionSurfaces.finish.total | room: 41,424 + 0 |
| paint-ceiling | `paint_ceiling_sqft` (sq ft) | exposed.ceiling.exposed | room: 11,500 |
| flooring | `lvp_install_sqft` (sq ft) | exposed.floor.exposed | room: 11,500 |
| floor-tile | `floor_tile_sqft` (sq ft) | exposed.floor.exposed | room: 11,500 |
| wall-tile | `wall_tile_sqft` (sq ft) | exposed.walls[] + partitions[].faces / ends / top | room: 41,424 |
| drywall | `drywall_install_sqft` (sq ft) | totals.wallsGross + partitions[].faces | room: 41,472 |
| baseboard | `baseboard_install` (lin ft) | — | **missing quantity**: a linear run along the walls less the door widths (and around partitions) — the engine measures no linear runs yet |
| door-casing | `(trim)` (lin ft) | — | **missing quantity**: the perimeter of each opening as a linear run — not measured |
| shower-zone | `br_wall_tile_sqft / br_pan_mosaic_sqft` (sq ft) | — | **missing quantity**: the shower / tub zone (pan, tiled shower walls): fixtures and zones are not in the model |

Missing parameters: none. Consequence for the estimate and purchasing: paint area differs from the old one by the glass edge on the wall (48 sq in).

### S6 — room with doors and windows: 15' × 12' × 9', 2 doors, 3 windows (one written as count 2)

|  | quantity | by hand | engine: direct canonical | engine: migrated | old (F1) |
|---|---|---|---|---|---|
| room | wallsGross | 69,984 — 2 × 324 × 108 = 69 984 | — | 69,984 | — |
| room | openings | 9,600 — 2 880 + 2 400 + 3 456 + 864 = 9 600 | — | 9,600 | — |
| room | exposedWalls | 60,384 — 69 984 − 9 600 = 60 384 | — | 60,384 | — |
| room | oldWallsNet | 60,384 — F1: the same | — | — | 60,384 |

| calculator | task | engine quantity | value and status |
|---|---|---|---|
| paint-walls | `paint_walls_sqft` (sq ft) | exposed.wallsTotal + partitionSurfaces.finish.total | room: 60,384 + 0 |
| paint-ceiling | `paint_ceiling_sqft` (sq ft) | exposed.ceiling.exposed | room: 25,920 |
| flooring | `lvp_install_sqft` (sq ft) | exposed.floor.exposed | room: 25,920 |
| floor-tile | `floor_tile_sqft` (sq ft) | exposed.floor.exposed | room: 25,920 |
| wall-tile | `wall_tile_sqft` (sq ft) | exposed.walls[] + partitions[].faces / ends / top | room: 60,384 |
| drywall | `drywall_install_sqft` (sq ft) | totals.wallsGross + partitions[].faces | room: 69,984 |
| baseboard | `baseboard_install` (lin ft) | — | **missing quantity**: a linear run along the walls less the door widths (and around partitions) — the engine measures no linear runs yet |
| door-casing | `(trim)` (lin ft) | — | **missing quantity**: the perimeter of each opening as a linear run — not measured |
| shower-zone | `br_wall_tile_sqft / br_pan_mosaic_sqft` (sq ft) | — | **missing quantity**: the shower / tub zone (pan, tiled shower walls): fixtures and zones are not in the model |

Missing parameters: door / window casing as a linear run. Consequence for the estimate and purchasing: agree; casing and baseboard (linear runs) are missing quantities.

### S7 — L-shaped room (drawn outline): 15' × 12' with a 7' × 4' corner out

|  | quantity | by hand | engine: direct canonical | engine: migrated | old (F1) |
|---|---|---|---|---|---|
| room | grossFloor | 21,888 — 180 × 96 + 96 × 48 = 17 280 + 4 608 = 21 888 | 21,888 | 21,888 | — |
| room | perimeter | 648 — 180 + 96 + 84 + 48 + 96 + 144 = 648 | 648 | 648 | — |
| room | wallsGross | 62,208 — 648 × 96 = 62 208 | 62,208 | 62,208 | — |
| room | grossVolume | 2,101,248 — 21 888 × 96 = 2 101 248 | 2,101,248 | 2,101,248 | — |

|  | quantity | old | new | class | components |
|---|---|---|---|---|---|
| room | wall A net of openings | 17,280 | — (absent) | legacy-error | legacy-error: the old per-wall table assumes a length × width rectangle; for a drawn outline its walls A–D are not the room's walls (the model has no wall from this side) |
| room | wall B net of openings | 13,824 | — (absent) | legacy-error | legacy-error: the old per-wall table assumes a length × width rectangle; for a drawn outline its walls A–D are not the room's walls (the model has no wall from this side) |
| room | wall C net of openings | 17,280 | — (absent) | legacy-error | legacy-error: the old per-wall table assumes a length × width rectangle; for a drawn outline its walls A–D are not the room's walls (the model has no wall from this side) |
| room | wall D net of openings | 13,824 | — (absent) | legacy-error | legacy-error: the old per-wall table assumes a length × width rectangle; for a drawn outline its walls A–D are not the room's walls (the model has no wall from this side) |

| calculator | task | engine quantity | value and status |
|---|---|---|---|
| paint-walls | `paint_walls_sqft` (sq ft) | exposed.wallsTotal + partitionSurfaces.finish.total | room: 62,208 + 0 |
| paint-ceiling | `paint_ceiling_sqft` (sq ft) | exposed.ceiling.exposed | room: 21,888 |
| flooring | `lvp_install_sqft` (sq ft) | exposed.floor.exposed | room: 21,888 |
| floor-tile | `floor_tile_sqft` (sq ft) | exposed.floor.exposed | room: 21,888 |
| wall-tile | `wall_tile_sqft` (sq ft) | exposed.walls[] + partitions[].faces / ends / top | room: 62,208 |
| drywall | `drywall_install_sqft` (sq ft) | totals.wallsGross + partitions[].faces | room: 62,208 |
| baseboard | `baseboard_install` (lin ft) | — | **missing quantity**: a linear run along the walls less the door widths (and around partitions) — the engine measures no linear runs yet |
| door-casing | `(trim)` (lin ft) | — | **missing quantity**: the perimeter of each opening as a linear run — not measured |
| shower-zone | `br_wall_tile_sqft / br_pan_mosaic_sqft` (sq ft) | — | **missing quantity**: the shower / tub zone (pan, tiled shower walls): fixtures and zones are not in the model |

Missing parameters: none. Consequence for the estimate and purchasing: floor and walls agree; the old per-wall table (A–D of 180 × 144) is wrong for the L (legacy-error).

### S8 — two rooms with partitions (a survey)

|  | quantity | by hand | engine: direct canonical | engine: migrated | old (F1) |
|---|---|---|---|---|---|
| r1 | partitionFinishR1 | 9,984 — r1: faces 2 × 50 × 96 = 9 600 + free end 384 = 9 984 | — | 9,984 | — |
| r2 | partitionFinishR2 | 13,824 — r2: faces 2 × 70 × 96 = 13 440 + free end 384 = 13 824 | — | 13,824 | — |
| survey | totalFloor | 25,344 — 11 520 + 13 824 = 25 344 (F1 measureRooms, gross) | — | 25,344 | 25,344 |
| survey | totalExposedFloor | 24,864 — 25 344 − 200 − 280 = 24 864 | — | 24,864 | — |

|  | quantity | old | new | class | components |
|---|---|---|---|---|---|
| r1 | walls gross (old field) | 51,072 | 41,472 (exact) | semantics | semantics: the old field adds the partitions' surfaces (inner walls) to the room walls (9,600) |
| r1 | inner walls (partitions) | 9,600 | 9,984 (exact) | semantics | semantics: partition p1 end a: the wall area behind an end on a wall — old: taken off the partition; new: taken off the room wall (exposed walls) (-384) |
| r1 | floor vs exposed floor | 11,520 | 11,320 (exact) | semantics | semantics: old floor = gross; the engine's exposed floor leaves out the partitions' footprint (200) |
| r1 | ceiling vs exposed ceiling | 11,520 | 11,320 (exact) | semantics | semantics: old ceiling = gross; the engine's exposed ceiling leaves out the partitions' footprint (200) |
| r1 | volume vs net air | 1,105,920 | 1,086,720 (exact) | semantics | semantics: old volume = gross; net air leaves out the partitions' volume (19,200) |
| r2 | walls gross (old field) | 59,520 | 46,080 (exact) | semantics | semantics: the old field adds the partitions' surfaces (inner walls) to the room walls (13,440) |
| r2 | inner walls (partitions) | 13,440 | 13,824 (exact) | semantics | semantics: partition p2 end a: the wall area behind an end on a wall — old: taken off the partition; new: taken off the room wall (exposed walls) (-384) |
| r2 | floor vs exposed floor | 13,824 | 13,544 (exact) | semantics | semantics: old floor = gross; the engine's exposed floor leaves out the partitions' footprint (280) |
| r2 | ceiling vs exposed ceiling | 13,824 | 13,544 (exact) | semantics | semantics: old ceiling = gross; the engine's exposed ceiling leaves out the partitions' footprint (280) |
| r2 | volume vs net air | 1,327,104 | 1,300,224 (exact) | semantics | semantics: old volume = gross; net air leaves out the partitions' volume (26,880) |

| calculator | task | engine quantity | value and status |
|---|---|---|---|
| paint-walls | `paint_walls_sqft` (sq ft) | exposed.wallsTotal + partitionSurfaces.finish.total | r1: 41,088 + 9,984; r2: 45,696 + 13,824 |
| paint-ceiling | `paint_ceiling_sqft` (sq ft) | exposed.ceiling.exposed | r1: 11,320; r2: 13,544 |
| flooring | `lvp_install_sqft` (sq ft) | exposed.floor.exposed | r1: 11,320; r2: 13,544 |
| floor-tile | `floor_tile_sqft` (sq ft) | exposed.floor.exposed | r1: 11,320; r2: 13,544 |
| wall-tile | `wall_tile_sqft` (sq ft) | exposed.walls[] + partitions[].faces / ends / top | r1: 41,088; r2: 45,696 |
| drywall | `drywall_install_sqft` (sq ft) | totals.wallsGross + partitions[].faces | r1: 41,472; r2: 46,080 |
| baseboard | `baseboard_install` (lin ft) | — | **missing quantity**: a linear run along the walls less the door widths (and around partitions) — the engine measures no linear runs yet |
| door-casing | `(trim)` (lin ft) | — | **missing quantity**: the perimeter of each opening as a linear run — not measured |
| shower-zone | `br_wall_tile_sqft / br_pan_mosaic_sqft` (sq ft) | — | **missing quantity**: the shower / tub zone (pan, tiled shower walls): fixtures and zones are not in the model |

Missing parameters: none. Consequence for the estimate and purchasing: per room as S3; the survey totals are sums of rooms (measureRooms) — the engine has no survey total yet (each room measured alone).

### S9 — niches: a 30" × 10" niche in wall A; a partition with a niche (depth unknown)

|  | quantity | by hand | engine: direct canonical | engine: migrated | old (F1) |
|---|---|---|---|---|---|
| room | grossFloor | 11,820 — 11 520 + 30 × 10 = 11 820 | — | 11,820 | — |
| room | perimeter | 452 — 432 + 2 × 10 = 452 | — | 452 | — |
| room | wallsGross | 43,392 — 452 × 96 = 43 392 | — | 43,392 | — |
| partition niche | nicheFinish | — — partition niche: depth not in the model → finish total unavailable (never 0) | — | unavailable (niche-depth-unknown) | — |

|  | quantity | old | new | class | components |
|---|---|---|---|---|---|
| room | wall A net of openings | 11,520 | 8,640 (exact) | legacy-error | legacy-error: wall A: the old per-wall table uses the full side (length or width); a niche or cut corner on this side is ignored (2,880) |

| calculator | task | engine quantity | value and status |
|---|---|---|---|
| paint-walls | `paint_walls_sqft` (sq ft) | exposed.wallsTotal + partitionSurfaces.finish.total | room: 43,392 + 0; partition niche: 40,320 + unavailable (niche-depth-unknown) |
| paint-ceiling | `paint_ceiling_sqft` (sq ft) | exposed.ceiling.exposed | room: 11,820; partition niche: 10,944 |
| flooring | `lvp_install_sqft` (sq ft) | exposed.floor.exposed | room: 11,820; partition niche: 10,944 |
| floor-tile | `floor_tile_sqft` (sq ft) | exposed.floor.exposed | room: 11,820; partition niche: 10,944 |
| wall-tile | `wall_tile_sqft` (sq ft) | exposed.walls[] + partitions[].faces / ends / top | room: 43,392; partition niche: 40,320 |
| drywall | `drywall_install_sqft` (sq ft) | totals.wallsGross + partitions[].faces | room: 43,392; partition niche: 41,472 |
| baseboard | `baseboard_install` (lin ft) | — | **missing quantity**: a linear run along the walls less the door widths (and around partitions) — the engine measures no linear runs yet |
| door-casing | `(trim)` (lin ft) | — | **missing quantity**: the perimeter of each opening as a linear run — not measured |
| shower-zone | `br_wall_tile_sqft / br_pan_mosaic_sqft` (sq ft) | — | **missing quantity**: the shower / tub zone (pan, tiled shower walls): fixtures and zones are not in the model |

Missing parameters: niche depth inside a partition. Consequence for the estimate and purchasing: room niche agrees; a partition niche makes the partition's finish total unavailable until its depth is known.

### S10 — oblique angle: a 46.86" diagonal wall cutting a corner

|  | quantity | by hand | engine: direct canonical | engine: migrated | old (F1) |
|---|---|---|---|---|---|
| room | grossFloor | 10,980 — 11 520 − ½ × 30 × 36 = 11 520 − 540 = 10 980 | 10,980 | 10,980 | — |
| room | perimeter | 412.8615 — 120 + 60 + √(30² + 36²) + 90 + 96 = 366 + 46.8615… = 412.8615… | 412.8615 | 412.8615 | — |

|  | quantity | old | new | class | components |
|---|---|---|---|---|---|
| room | wall A net of openings | 11,520 | — (absent) | legacy-error | legacy-error: the old per-wall table assumes a length × width rectangle; for a drawn outline its walls A–D are not the room's walls (the model has no wall from this side) |
| room | wall B net of openings | 9,216 | — (absent) | legacy-error | legacy-error: the old per-wall table assumes a length × width rectangle; for a drawn outline its walls A–D are not the room's walls (the model has no wall from this side) |
| room | wall C net of openings | 11,520 | — (absent) | legacy-error | legacy-error: the old per-wall table assumes a length × width rectangle; for a drawn outline its walls A–D are not the room's walls (the model has no wall from this side) |
| room | wall D net of openings | 9,216 | — (absent) | legacy-error | legacy-error: the old per-wall table assumes a length × width rectangle; for a drawn outline its walls A–D are not the room's walls (the model has no wall from this side) |

| calculator | task | engine quantity | value and status |
|---|---|---|---|
| paint-walls | `paint_walls_sqft` (sq ft) | exposed.wallsTotal + partitionSurfaces.finish.total | room: 39,634.7038 + 0 |
| paint-ceiling | `paint_ceiling_sqft` (sq ft) | exposed.ceiling.exposed | room: 10,980 |
| flooring | `lvp_install_sqft` (sq ft) | exposed.floor.exposed | room: 10,980 |
| floor-tile | `floor_tile_sqft` (sq ft) | exposed.floor.exposed | room: 10,980 |
| wall-tile | `wall_tile_sqft` (sq ft) | exposed.walls[] + partitions[].faces / ends / top | room: 39,634.7038 |
| drywall | `drywall_install_sqft` (sq ft) | totals.wallsGross + partitions[].faces | room: 39,634.7038 |
| baseboard | `baseboard_install` (lin ft) | — | **missing quantity**: a linear run along the walls less the door widths (and around partitions) — the engine measures no linear runs yet |
| door-casing | `(trim)` (lin ft) | — | **missing quantity**: the perimeter of each opening as a linear run — not measured |
| shower-zone | `br_wall_tile_sqft / br_pan_mosaic_sqft` (sq ft) | — | **missing quantity**: the shower / tub zone (pan, tiled shower walls): fixtures and zones are not in the model |

Missing parameters: none. Consequence for the estimate and purchasing: agree (the old formula uses the outline's shoelace when the outline matches length × width).

### S11 — T, L and X junctions between partitions

|  | quantity | by hand | engine: direct canonical | engine: migrated | old (F1) |
|---|---|---|---|---|---|
| T | partitionFinish | 29,184 — P: 2 × 96 × 96 − strip 4 × 96 = 18 048; B: 2 × 58 × 96 = 11 136 (both ends hidden) → 29 184 | 29,184 | 29,184 | — |
| T | oldInner | 28,800 — F1: P 18 432 − 768 = 17 664; B 11 136 − 384 + 384 = 11 136 → 28 800 | — | — | 28,800 |
| L | partitionFinish | 21,120 — mitred corner: P faces 52 + 48, Q faces 62 + 58 (centre ± 2) → (100 + 120) × 96 = 21 120 | 21,120 | 21,120 | — |
| L | oldInner | 21,120 — F1: P 9 600 − 384 + 384; Q 11 520 + 384 − 384 → 21 120 (two errors that cancel) | — | — | 21,120 |
| X | partitionFinish | 29,648 — taller first: P 18 432 − 2 × 4 × 48 = 18 048; Q in two pieces: faces 2 × 2 × 58 × 48 = 11 136, tops 2 × 58 × 4 = 464 → 11 600; total 29 648 | 29,648 | 29,648 | — |
| X | oldInner | 29,280 — F1: P 17 664; Q 11 520 + 480 − 384 = 11 616 → 29 280 | — | — | 29,280 |

|  | quantity | old | new | class | components |
|---|---|---|---|---|---|
| T | walls gross (old field) | 70,272 | 41,472 (exact) | semantics | semantics: the old field adds the partitions' surfaces (inner walls) to the room walls (28,800) |
| T | inner walls (partitions) | 28,800 | 29,184 (exact) | mixed | legacy-error: partition P: face strips hidden by another partition counted by the old formula (384); semantics: partition P end a: the wall area behind an end on a wall — old: taken off the partition; new: taken off the room wall (exposed walls) (-384); semantics: partition P end b: the wall area behind an end on a wall — old: taken off the partition; new: taken off the room wall (exposed walls) (-384); semantics: partition Br end a: the wall area behind an end on a wall — old: taken off the partition; new: taken off the room wall (exposed walls) (-384); legacy-error: partition Br end b: an end against another partition (butt) — old counts it as a free end (384) |
| T | walls net (old field) vs exposed walls + partition finish | 70,272 | 69,504 (exact) | legacy-error | legacy-error: partition P: face strips hidden by another partition counted by the old formula (384); legacy-error: partition Br end b: an end against another partition (butt) — old counts it as a free end (384) |
| T | floor vs exposed floor | 11,520 | 10,904 (exact) | semantics | semantics: old floor = gross; the engine's exposed floor leaves out the partitions' footprint (616) |
| T | ceiling vs exposed ceiling | 11,520 | 10,904 (exact) | semantics | semantics: old ceiling = gross; the engine's exposed ceiling leaves out the partitions' footprint (616) |
| T | volume vs net air | 1,105,920 | 1,046,784 (exact) | semantics | semantics: old volume = gross; net air leaves out the partitions' volume (59,136) |
| L | walls gross (old field) | 62,592 | 41,472 (exact) | semantics | semantics: the old field adds the partitions' surfaces (inner walls) to the room walls (21,120) |
| L | inner walls (partitions) | 21,120 | 21,120 (exact) | mixed | semantics: partition P end a: the wall area behind an end on a wall — old: taken off the partition; new: taken off the room wall (exposed walls) (-384); legacy-error: partition P end b: an end against another partition (mitre) — old counts it as a free end (384); legacy-error: partition Q end a: an end against another partition (mitre) — old counts it as a free end (384); semantics: partition Q end b: the wall area behind an end on a wall — old: taken off the partition; new: taken off the room wall (exposed walls) (-384) |
| L | walls net (old field) vs exposed walls + partition finish | 62,592 | 61,824 (exact) | legacy-error | legacy-error: partition P end b: an end against another partition (mitre) — old counts it as a free end (384); legacy-error: partition Q end a: an end against another partition (mitre) — old counts it as a free end (384) |
| L | floor vs exposed floor | 11,520 | 11,080 (exact) | semantics | semantics: old floor = gross; the engine's exposed floor leaves out the partitions' footprint (440) |
| L | ceiling vs exposed ceiling | 11,520 | 11,080 (exact) | semantics | semantics: old ceiling = gross; the engine's exposed ceiling leaves out the partitions' footprint (440) |
| L | volume vs net air | 1,105,920 | 1,063,680 (exact) | semantics | semantics: old volume = gross; net air leaves out the partitions' volume (42,240) |
| X | walls gross (old field) | 70,752 | 41,472 (exact) | semantics | semantics: the old field adds the partitions' surfaces (inner walls) to the room walls (29,280) |
| X | inner walls (partitions) | 29,280 | 29,648 (exact) | mixed | legacy-error: partition P: face strips hidden by another partition counted by the old formula (384); semantics: partition P end a: the wall area behind an end on a wall — old: taken off the partition; new: taken off the room wall (exposed walls) (-384); semantics: partition P end b: the wall area behind an end on a wall — old: taken off the partition; new: taken off the room wall (exposed walls) (-384); legacy-error: partition Q: face length (old: centre-line length; new: the trimmed / mitred piece) (384); semantics: partition Q end a: the wall area behind an end on a wall — old: taken off the partition; new: taken off the room wall (exposed walls) (-192); semantics: partition Q end b: the wall area behind an end on a wall — old: taken off the partition; new: taken off the room wall (exposed walls) (-192); legacy-error: partition Q: top of a low partition (old: length × thickness; new: the exposed top, less what another partition covers or a doorway cuts) (16) |
| X | walls net (old field) vs exposed walls + partition finish | 70,752 | 69,968 (exact) | legacy-error | legacy-error: partition P: face strips hidden by another partition counted by the old formula (384); legacy-error: partition Q: face length (old: centre-line length; new: the trimmed / mitred piece) (384); legacy-error: partition Q: top of a low partition (old: length × thickness; new: the exposed top, less what another partition covers or a doorway cuts) (16) |
| X | floor vs exposed floor | 11,520 | 10,672 (exact) | semantics | semantics: old floor = gross; the engine's exposed floor leaves out the partitions' footprint (848) |
| X | ceiling vs exposed ceiling | 11,520 | 11,136 (exact) | semantics | semantics: old ceiling = gross; the engine's exposed ceiling leaves out the partitions' footprint (384) |
| X | volume vs net air | 1,105,920 | 1,046,784 (exact) | semantics | semantics: old volume = gross; net air leaves out the partitions' volume (59,136) |

| calculator | task | engine quantity | value and status |
|---|---|---|---|
| paint-walls | `paint_walls_sqft` (sq ft) | exposed.wallsTotal + partitionSurfaces.finish.total | T: 40,320 + 29,184; L: 40,704 + 21,120; X: 40,320 + 29,648 |
| paint-ceiling | `paint_ceiling_sqft` (sq ft) | exposed.ceiling.exposed | T: 10,904; L: 11,080; X: 11,136 |
| flooring | `lvp_install_sqft` (sq ft) | exposed.floor.exposed | T: 10,904; L: 11,080; X: 10,672 |
| floor-tile | `floor_tile_sqft` (sq ft) | exposed.floor.exposed | T: 10,904; L: 11,080; X: 10,672 |
| wall-tile | `wall_tile_sqft` (sq ft) | exposed.walls[] + partitions[].faces / ends / top | T: 40,320; L: 40,704; X: 40,320 |
| drywall | `drywall_install_sqft` (sq ft) | totals.wallsGross + partitions[].faces | T: 41,472; L: 41,472; X: 41,472 |
| baseboard | `baseboard_install` (lin ft) | — | **missing quantity**: a linear run along the walls less the door widths (and around partitions) — the engine measures no linear runs yet |
| door-casing | `(trim)` (lin ft) | — | **missing quantity**: the perimeter of each opening as a linear run — not measured |
| shower-zone | `br_wall_tile_sqft / br_pan_mosaic_sqft` (sq ft) | — | **missing quantity**: the shower / tub zone (pan, tiled shower walls): fixtures and zones are not in the model |

Missing parameters: equal-height X (tie) and uncertain T / L: unavailable by the approved rules. Consequence for the estimate and purchasing: the old formula counts the hidden strips and the ends at a junction; the engine trims them.

## 9. Material formulas (requirements 8, 9)

| check | task | result | detail |
|---|---|---|---|
| fractional and linear in the quantity (no rounding inside recipePacks) | paint_walls_sqft | ok | recipePacks(q) × 3.3325 = recipePacks(3.3325 q) |
| waste and coverage per task unit | paint_walls_sqft | ok | paintEgg: 0.006286 per unit = 2 coats / 350 sq ft per gal × 1.1 |
| fractional and linear in the quantity (no rounding inside recipePacks) | paint_ceiling_sqft | ok | recipePacks(q) × 3.3325 = recipePacks(3.3325 q) |
| waste and coverage per task unit | paint_ceiling_sqft | ok | paintCeil: 0.005500 per unit = 2 coats / 400 sq ft per gal × 1.1 |
| fractional and linear in the quantity (no rounding inside recipePacks) | floor_tile_sqft | ok | recipePacks(q) × 3.3325 = recipePacks(3.3325 q) |
| waste and coverage per task unit | floor_tile_sqft | ok | tileFloor: 1.100000 per unit = 1.1 sq ft of tile per sq ft (10 % waste) |
| fractional and linear in the quantity (no rounding inside recipePacks) | wall_tile_sqft | ok | recipePacks(q) × 3.3325 = recipePacks(3.3325 q) |
| waste and coverage per task unit | wall_tile_sqft | ok | tileSubway: 1.120000 per unit = 1.12 sq ft per sq ft (12 % waste) |
| fractional and linear in the quantity (no rounding inside recipePacks) | drywall_install_sqft | ok | recipePacks(q) × 3.3325 = recipePacks(3.3325 q) |
| waste and coverage per task unit | drywall_install_sqft | ok | drywall: 0.034375 per unit = 1.1 / 32 sheets per sq ft (4 × 8 sheet, 10 % waste) |
| fractional and linear in the quantity (no rounding inside recipePacks) | lvp_install_sqft | ok | recipePacks(q) × 3.3325 = recipePacks(3.3325 q) |
| waste and coverage per task unit | lvp_install_sqft | ok | lvp: 1.100000 per unit = 1.1 sq ft per sq ft (10 % waste) |
| fractional and linear in the quantity (no rounding inside recipePacks) | baseboard_install | ok | recipePacks(q) × 3.3325 = recipePacks(3.3325 q) |
| waste and coverage per task unit | baseboard_install | ok | baseboard: 0.137500 per unit = 1.1 / 8 pieces per lin ft (8 ft pieces, 10 % waste) |
| shopping list rounds up to whole packs (max(1, ceil(need − 1e-6))) | paint_walls_sqft × 1 | ok | need 0.0063 gal → 1 gal |
| shopping list rounds up to whole packs (max(1, ceil(need − 1e-6))) | paint_walls_sqft × 99.99 | ok | need 0.6285 gal → 1 gal |
| shopping list rounds up to whole packs (max(1, ceil(need − 1e-6))) | paint_walls_sqft × 100 | ok | need 0.6286 gal → 1 gal |
| shopping list rounds up to whole packs (max(1, ceil(need − 1e-6))) | paint_walls_sqft × 322.2222 | ok | need 2.0254 gal → 3 gal |
| shopping list rounds up to whole packs (max(1, ceil(need − 1e-6))) | paint_walls_sqft × 0.5 | ok | need 0.0031 gal → 1 gal |
| engine sq in ÷ 144 gives the old sq ft packs | paint_walls_sqft (S1) | ok | 322.2222 sq ft → 2.0254 1 gal; sq in passed as sq ft would be ×144 |
| engine sq in ÷ 144 gives the old sq ft packs | floor_tile_sqft (S1) | ok | 120.0000 sq ft → 132.0000 1 sq ft; sq in passed as sq ft would be ×144 |

An exact area is not an exact material quantity. S1's exposed walls are exact (46 400 sq in = 322.22 sq ft); the paint for them is
2.0254 gal (2 coats / 350 sq ft per gal × 1.1) and the shopping list buys 3 × 1 gal. Waste, coverage and whole packs are decisions of the
recipes, not of the geometry: a calculator must keep the area's status and say that the pack count is rounded.
`paint_room_floor_sqft` paints walls from the floor area with a fixed ratio walls = floor × 384 / 144 = 2.6667 (a 12' × 12' × 8' room);
for S1 the engine gives exposed walls / floor = 2.6852, for S7 (L-shape) 2.8421 gross. A drawn room makes the ratio unnecessary (recommendation only).

## 10. Integration readiness (requirement 13)

| integration | what the engine already gives | what is missing | blocking before integration | ready? |
|---|---|---|---|---|
| C05 Survey | every room quantity with status; the migration keeps the old room unchanged beside `geo` | the screens still read F2 (roomAreas); survey totals (the engine measures one room at a time) | the three production gates; real-data validation with the owner's permission | no — integration not started (not in C4) |
| C06 Floor Plan | walls[], openings, partitions with pieces, exposed walls / floor | rooms placed on one floor (floorPos) are not measured together; linear runs | as C05 | partly — geometry yes, plan-level quantities no |
| C07 3D | partition pieces (T / L / X trimmed), jambs and head, volumes | fixtures, ceiling shapes (tray: unavailable), wall thickness of room openings | as C05 | partly |
| C08 LiDAR / RoomPlan | a canonical room is the target format; statuses say what is unconfirmed | an importer (RoomPlan → RoomGeo) with its own confidence → status; non-rectangular heights, sloped ceilings | the importer and its validation do not exist yet | no |
| Material calculators | exact / provisional / unavailable areas (sq in; ÷ 144 for the recipes) | linear runs (baseboard, casing, trim), shower zone, tile edges, glass edges as length | the status rules of §12 in each calculator; unit conversion at the boundary | no — contract only |
| AI Estimate | quantities with status and reasons | a prompt contract that carries the status (never `unavailable` as 0, never known / atMost as quantities) | AI prompts are not changed in C4; a separate, approved stage | no |

C08 is LiDAR / RoomPlan import. Estimate / AI Estimate is a separate direction, not C08.

## 11. What the engine cannot compute yet (requirement 14 — nothing new implemented)

| case | engine today | who needs it |
|---|---|---|
| baseboard / shoe moulding: perimeter less door widths, around partitions | not measured (no linear runs) | baseboard_install (lin ft) |
| door / window casing, tile edge trim, glass edges as a length | not measured | trim calculators |
| shower / tub zone: pan, tiled shower walls, floor outside the pan | no fixtures or zones in the model | F5 bathroom package (br_*) |
| a partition niche's inner surfaces | unavailable: niche depth not in the model | tile / paint of niches |
| tray or other non-flat ceilings | ceiling, room volume and net air unavailable | ceiling paint, heating |
| equal-height X junctions; uncertain T / L | unavailable by the approved rules | every partition quantity there |
| a partition face lying on a room wall; a bench against a wall | the partition's finish total unavailable (partition-wall-face) | tile of benches, ledges |
| a partition end at a room corner; a partition outside the room | unavailable / the room invalid | — |
| reveals of room doors and windows (no wall thickness) | not measured | drywall returns, paint of reveals |
| several rooms of a survey together (shared walls, floor plan totals) | each room measured alone | survey totals, C06 |

## 12. Rules for calculators and AI Estimate (requirements 10, 11 — a contract, no calculator changed)

| status / value | rule |
|---|---|
| `exact` | may be used as is (it says the model is measured correctly, not that the room was measured correctly on site) |
| `provisional` | shown and used only with its reasons visible and after the owner's explicit confirmation; never silently in a final estimate or a purchase |
| `unavailable` | never 0; the calculator asks for the missing value or leaves the line out with the reason — the estimate stays marked incomplete rather than silently omitting a cost |
| `known` subtotal, `atMost` | information only: never a quantity for purchasing or a final estimate; labelled incomplete / upper bound |
| units | the engine is in inches, sq in, cu in: ÷ 144 (sq ft) or ÷ 1728 (cu ft) at the calculator boundary; display rounding only for showing |
| materials | waste, coverage and whole packs come from the recipe; an exact area gives a rounded material quantity |
| AI Estimate | receives quantities with status and reasons; is told that unavailable, known and atMost are not quantities; its output keeps the status of the quantities it used |

## 13. Blockers and risks

| blocker | closing condition |
|---|---|
| production gate 1: T ownership (which partition owns a T when heights are unconfirmed) | owner decision and implementation (open) |
| production gate 2: runtime spatial / double-count checks | implemented and verified (open) |
| production gate 3: independent audit of the Geometry Core, the Migration Engine, every oracle (C1–C3c, the C4 classification) and the C3b.2 `Math.max(0, …)` | audit done and findings closed (open) |
| branch protection ruleset (`.github/rulesets/v2-geometry-engine.json`) | activated by the owner and verified (not active) |
| new-suspect differences: 0 | 0 (C4 blocks otherwise) |
| missing quantities (§11) | each implemented or accepted as out of scope by the owner |
| validation on real projects | only with the owner's separate permission |
| CI unit job time: 23 m 36 s of 30 on the C3c merge commit, 17 m 58 s on the PR #55 merge commit, 15 m 17 s on PR #56 (`7518dfb`, C4 included); runner speed varies | no test reduced and no CI change without the owner's approval; watch the margin |

<!-- c4-data
{"clean":{"rooms":5000,"compared":5000,"migration":{"first":{"ready":4004,"needs-decision":996},"last":{"ready":5000}},"records":{"ceiling (gross)":{"agree":4794,"missing-parameter":206},"ceiling vs exposed ceiling":{"agree":3528,"missing-parameter":148,"semantics":1219,"unsupported-geometry":105},"floor (gross)":{"agree":5000},"floor vs exposed floor":{"agree":3451,"semantics":1500,"unsupported-geometry":49},"inner walls (partitions)":{"agree":3309,"legacy-error":114,"missing-parameter":475,"mixed":265,"semantics":788,"unsupported-geometry":49},"openings":{"agree":4045,"missing-parameter":955},"perimeter":{"agree":5000},"room walls gross":{"agree":4612,"missing-parameter":388},"roomAreas floor":{"agree":3,"numeric":4997},"roomAreas inner walls":{"agree":3657,"numeric":1343},"roomAreas openings":{"agree":1037,"numeric":3963},"roomAreas perimeter (ft)":{"agree":111,"numeric":4889},"roomAreas walls":{"agree":1,"numeric":4611},"roomAreas walls gross":{"agree":5,"numeric":4607},"volume (gross)":{"agree":4427,"missing-parameter":573},"volume vs net air":{"agree":2979,"missing-parameter":550,"semantics":1355,"unsupported-geometry":116},"walls A–D net of openings (each)":{"agree":13642,"legacy-error":4278,"missing-parameter":378,"mixed":150},"walls gross (old field)":{"agree":3267,"missing-parameter":388,"semantics":1345},"walls net (old field) vs exposed walls + partition finish":{"agree":2858,"legacy-error":394,"missing-parameter":1240,"mixed":262,"semantics":197,"unsupported-geometry":49}},"components":{"ceiling (gross)":{"missing-parameter":206},"ceiling vs exposed ceiling":{"missing-parameter":148,"semantics":1219,"unsupported-geometry":105},"floor vs exposed floor":{"semantics":1500,"unsupported-geometry":49},"inner walls (partitions)":{"legacy-error":478,"missing-parameter":475,"semantics":1681,"unsupported-geometry":49},"openings":{"missing-parameter":955},"room walls gross":{"missing-parameter":388},"roomAreas floor":{"numeric":4997},"roomAreas inner walls":{"numeric":1343},"roomAreas openings":{"numeric":3963},"roomAreas perimeter (ft)":{"numeric":4889},"roomAreas walls":{"numeric":4611},"roomAreas walls gross":{"numeric":4607},"volume (gross)":{"missing-parameter":573},"volume vs net air":{"missing-parameter":550,"semantics":1355,"unsupported-geometry":116},"walls A–D net of openings (each)":{"legacy-error":4428,"missing-parameter":528},"walls gross (old field)":{"missing-parameter":388,"semantics":1345},"walls net (old field) vs exposed walls + partition finish":{"legacy-error":832,"missing-parameter":1340,"semantics":430,"unsupported-geometry":49}},"causes":{"bench|semantics":248,"contact-opening|legacy-error":247,"display|numeric":24410,"end-contact-semantics|semantics":1251,"end-junction|legacy-error":10,"end-near|legacy-error":746,"exposed-floor|semantics":2719,"face-length|legacy-error":68,"glass-contact|legacy-error":107,"inner-in-gross|semantics":1345,"low-top|legacy-error":44,"net-air|semantics":1355,"no-height|missing-parameter":2254,"opening-carried|missing-parameter":2348,"reveals|semantics":612,"side-full|legacy-error":1432,"side-outline|legacy-error":2996,"strips|legacy-error":88,"unavailable|missing-parameter":949,"unavailable|unsupported-geometry":368},"residualAssumed":0},"stageB":{"rooms":5000,"compared":4451,"migration":{"first":{"needs-decision":3998,"ready":559,"not migratable (no / repeated id)":160,"incomplete":283},"last":{"ready":4451,"incomplete":389}},"records":{"ceiling (gross)":{"agree":3396,"missing-parameter":1055},"ceiling vs exposed ceiling":{"agree":2660,"missing-parameter":875,"mixed":126,"semantics":710,"unsupported-geometry":80},"floor (gross)":{"agree":3561,"missing-parameter":890},"floor vs exposed floor":{"agree":2783,"missing-parameter":737,"mixed":145,"semantics":753,"unsupported-geometry":33},"inner walls (partitions)":{"agree":3297,"legacy-error":227,"missing-parameter":734,"mixed":115,"semantics":41,"unsupported-geometry":37},"openings":{"agree":1287,"legacy-error":356,"missing-parameter":2189,"mixed":619},"perimeter":{"agree":4077,"missing-parameter":374},"room walls gross":{"agree":3551,"legacy-error":149,"missing-parameter":739,"mixed":12},"roomAreas floor":{"agree":181,"numeric":4270},"roomAreas inner walls":{"agree":3472,"numeric":830},"roomAreas openings":{"agree":1098,"numeric":3348},"roomAreas perimeter (ft)":{"agree":93,"numeric":4358},"roomAreas walls":{"agree":534,"numeric":3338},"roomAreas walls gross":{"agree":7,"numeric":3869},"volume (gross)":{"agree":3062,"missing-parameter":1389},"volume vs net air":{"agree":2352,"missing-parameter":1326,"mixed":112,"semantics":583,"unsupported-geometry":78},"walls A–D net of openings (each)":{"agree":7810,"legacy-error":6553,"missing-parameter":714,"mixed":1023},"walls gross (old field)":{"agree":2781,"legacy-error":149,"missing-parameter":677,"mixed":74,"semantics":770},"walls net (old field) vs exposed walls + partition finish":{"agree":878,"legacy-error":383,"missing-parameter":2302,"mixed":838,"semantics":12,"unsupported-geometry":38}},"components":{"ceiling (gross)":{"missing-parameter":1055},"ceiling vs exposed ceiling":{"missing-parameter":1001,"semantics":836,"unsupported-geometry":80},"floor (gross)":{"missing-parameter":890},"floor vs exposed floor":{"missing-parameter":882,"semantics":898,"unsupported-geometry":33},"inner walls (partitions)":{"legacy-error":574,"missing-parameter":782,"semantics":147,"unsupported-geometry":37},"openings":{"legacy-error":1053,"missing-parameter":2808},"perimeter":{"missing-parameter":374},"room walls gross":{"legacy-error":161,"missing-parameter":751},"roomAreas floor":{"numeric":4270},"roomAreas inner walls":{"numeric":830},"roomAreas openings":{"numeric":3348},"roomAreas perimeter (ft)":{"numeric":4358},"roomAreas walls":{"numeric":3338},"roomAreas walls gross":{"numeric":3869},"volume (gross)":{"missing-parameter":1389},"volume vs net air":{"missing-parameter":1438,"semantics":695,"unsupported-geometry":78},"walls A–D net of openings (each)":{"legacy-error":8633,"missing-parameter":1778},"walls gross (old field)":{"legacy-error":161,"missing-parameter":751,"semantics":832},"walls net (old field) vs exposed walls + partition finish":{"legacy-error":1818,"missing-parameter":3473,"semantics":116,"unsupported-geometry":38}},"causes":{"assumed|missing-parameter":6407,"bench|semantics":48,"contact-opening|legacy-error":4,"display|numeric":20013,"door-clipped|legacy-error":142,"end-contact-semantics|semantics":27,"end-contact-size|legacy-error":1,"end-door|legacy-error":226,"end-junction|legacy-error":2,"end-near|legacy-error":190,"end-unseen|legacy-error":51,"exposed-floor|semantics":1734,"face-length|legacy-error":103,"glass-contact|legacy-error":15,"inner-in-gross|semantics":832,"low-top|legacy-error":28,"net-air|semantics":695,"net-clamp|legacy-error":908,"no-height|missing-parameter":2464,"old-nan|legacy-error":606,"opening-carried|missing-parameter":6843,"opening-count|legacy-error":2096,"opening-no-wall|legacy-error":2734,"partition-clamp|legacy-error":112,"partition-missing|missing-parameter":425,"reveals|semantics":188,"side-full|legacy-error":3033,"side-outline|legacy-error":2143,"strips|legacy-error":6,"unavailable|missing-parameter":1233,"unavailable|unsupported-geometry":266},"residualAssumed":6407},"scenarios":{"rooms":11,"compared":11,"migration":{"first":{},"last":{}},"records":{"ceiling (gross)":{"agree":14},"ceiling vs exposed ceiling":{"agree":7,"semantics":7},"floor (gross)":{"agree":14},"floor vs exposed floor":{"agree":7,"semantics":7},"inner walls (partitions)":{"agree":7,"mixed":3,"semantics":4},"openings":{"agree":14},"perimeter":{"agree":14},"room walls gross":{"agree":14},"roomAreas floor":{"agree":12,"numeric":2},"roomAreas inner walls":{"agree":10,"numeric":4},"roomAreas openings":{"agree":11,"numeric":3},"roomAreas perimeter (ft)":{"agree":12,"numeric":2},"roomAreas walls":{"agree":5,"numeric":9},"roomAreas walls gross":{"agree":8,"numeric":6},"volume (gross)":{"agree":14},"volume vs net air":{"agree":6,"semantics":8},"walls A–D net of openings (each)":{"agree":47,"legacy-error":9},"walls gross (old field)":{"agree":8,"semantics":6},"walls net (old field) vs exposed walls + partition finish":{"agree":9,"legacy-error":4,"semantics":1}},"components":{"ceiling vs exposed ceiling":{"semantics":7},"floor vs exposed floor":{"semantics":7},"inner walls (partitions)":{"legacy-error":7,"semantics":13},"roomAreas floor":{"numeric":2},"roomAreas inner walls":{"numeric":4},"roomAreas openings":{"numeric":3},"roomAreas perimeter (ft)":{"numeric":2},"roomAreas walls":{"numeric":9},"roomAreas walls gross":{"numeric":6},"volume vs net air":{"semantics":8},"walls A–D net of openings (each)":{"legacy-error":9},"walls gross (old field)":{"semantics":6},"walls net (old field) vs exposed walls + partition finish":{"legacy-error":8,"semantics":1}},"causes":{"bench|semantics":2,"display|numeric":26,"end-contact-semantics|semantics":12,"end-junction|legacy-error":6,"exposed-floor|semantics":14,"face-length|legacy-error":2,"glass-contact|legacy-error":1,"inner-in-gross|semantics":6,"low-top|legacy-error":2,"net-air|semantics":8,"side-full|legacy-error":1,"side-outline|legacy-error":8,"strips|legacy-error":4},"residualAssumed":0},"texts":{"F5 calculateBathroomAreas b1 ceiling (own formula, known numbers)":"agree","F5 calculateBathroomAreas b1 ceiling vs engine gross ceiling":"agree","F5 calculateBathroomAreas b1 floor total vs engine gross floor":"agree","F5 calculateBathroomAreas b1 floorOutside (own formula, known numbers)":"agree","F5 calculateBathroomAreas b1 floorTotal (own formula, known numbers)":"agree","F5 calculateBathroomAreas b1 paint area vs engine (exposed walls − F5 shower walls + ceiling)":"semantics","F5 calculateBathroomAreas b1 paintArea (own formula, known numbers)":"agree","F5 calculateBathroomAreas b1 pan (own formula, known numbers)":"agree","F5 calculateBathroomAreas b1 shower walls / pan / floor outside the pan":"no-counterpart","F5 calculateBathroomAreas b1 showerWalls (own formula, known numbers)":"agree","F5 calculateBathroomAreas b2 ceiling (own formula, known numbers)":"agree","F5 calculateBathroomAreas b2 ceiling vs engine gross ceiling":"agree","F5 calculateBathroomAreas b2 floor total vs engine gross floor":"agree","F5 calculateBathroomAreas b2 floorOutside (own formula, known numbers)":"agree","F5 calculateBathroomAreas b2 floorTotal (own formula, known numbers)":"agree","F5 calculateBathroomAreas b2 paint area vs engine (exposed walls − F5 shower walls + ceiling)":"semantics","F5 calculateBathroomAreas b2 paintArea (own formula, known numbers)":"agree","F5 calculateBathroomAreas b2 pan (own formula, known numbers)":"agree","F5 calculateBathroomAreas b2 shower walls / pan / floor outside the pan":"no-counterpart","F5 calculateBathroomAreas b2 showerWalls (own formula, known numbers)":"agree","F5 calculateBathroomAreas b3 ceiling (own formula, known numbers)":"agree","F5 calculateBathroomAreas b3 ceiling vs engine gross ceiling":"agree","F5 calculateBathroomAreas b3 floor total vs engine gross floor":"agree","F5 calculateBathroomAreas b3 floorOutside (own formula, known numbers)":"agree","F5 calculateBathroomAreas b3 floorTotal (own formula, known numbers)":"agree","F5 calculateBathroomAreas b3 paint area vs engine (exposed walls − F5 shower walls + ceiling)":"semantics","F5 calculateBathroomAreas b3 paintArea (own formula, known numbers)":"agree","F5 calculateBathroomAreas b3 pan (own formula, known numbers)":"agree","F5 calculateBathroomAreas b3 shower walls / pan / floor outside the pan":"no-counterpart","F5 calculateBathroomAreas b3 showerWalls (own formula, known numbers)":"agree","F5 calculateBathroomAreas b4 ceiling (own formula, known numbers)":"numeric","F5 calculateBathroomAreas b4 ceiling vs engine gross ceiling":"numeric","F5 calculateBathroomAreas b4 floor total vs engine gross floor":"numeric","F5 calculateBathroomAreas b4 floorOutside (own formula, known numbers)":"numeric","F5 calculateBathroomAreas b4 floorTotal (own formula, known numbers)":"numeric","F5 calculateBathroomAreas b4 paint area vs engine (exposed walls − F5 shower walls + ceiling)":"semantics+numeric","F5 calculateBathroomAreas b4 paintArea (own formula, known numbers)":"numeric","F5 calculateBathroomAreas b4 pan (own formula, known numbers)":"numeric","F5 calculateBathroomAreas b4 shower depth":"missing-parameter","F5 calculateBathroomAreas b4 shower walls / pan / floor outside the pan":"no-counterpart","F5 calculateBathroomAreas b4 showerWalls (own formula, known numbers)":"numeric","F5 calculateBathroomAreas b5 ceiling (own formula, known numbers)":"agree","F5 calculateBathroomAreas b5 ceiling vs engine gross ceiling":"agree","F5 calculateBathroomAreas b5 floor total vs engine gross floor":"agree","F5 calculateBathroomAreas b5 floorOutside (own formula, known numbers)":"agree","F5 calculateBathroomAreas b5 floorTotal (own formula, known numbers)":"agree","F5 calculateBathroomAreas b5 paint area vs engine (exposed walls − F5 shower walls + ceiling)":"semantics+legacy-error","F5 calculateBathroomAreas b5 paintArea (own formula, known numbers)":"legacy-error","F5 calculateBathroomAreas b5 pan (own formula, known numbers)":"agree","F5 calculateBathroomAreas b5 shower walls / pan / floor outside the pan":"no-counterpart","F5 calculateBathroomAreas b5 showerWalls (own formula, known numbers)":"legacy-error","F6 calculator t1 ceiling vs engine gross ceiling":"agree","F6 calculator t1 net walls (own formula, known numbers)":"agree","F6 calculator t1 net walls vs engine exposed walls":"agree","F6 calculator t2 ceiling vs engine gross ceiling":"agree","F6 calculator t2 net walls (own formula, known numbers)":"agree","F6 calculator t2 net walls vs engine exposed walls":"agree","F6 calculator t3 ceiling vs engine gross ceiling":"agree","F6 calculator t3 net walls (own formula, known numbers)":"agree","F6 calculator t3 net walls vs engine exposed walls":"agree","F6 calculator t4 ceiling vs engine gross ceiling":"agree","F6 calculator t4 net walls (own formula, known numbers)":"legacy-error","F6 calculator t4 net walls vs engine exposed walls":"legacy-error","F6 calculator t5 ceiling vs engine gross ceiling":"agree","F6 calculator t5 net walls (own formula, known numbers)":"legacy-error","F6 calculator t5 net walls vs engine exposed walls":"legacy-error","F6 calculator t6 ceiling vs engine gross ceiling":"agree","F6 calculator t6 net walls (own formula, known numbers)":"legacy-error","F6 calculator t6 net walls vs engine exposed walls":"legacy-error","F6 calculator t7 all":"missing-parameter","F6 calculator t8 ceiling vs engine gross ceiling":"agree","F6 calculator t8 net walls (own formula, known numbers)":"agree","F6 calculator t8 net walls vs engine exposed walls":"agree","F7 estimates t1 ceiling vs engine gross ceiling":"agree","F7 estimates t1 gross walls vs engine walls gross":"agree","F7 estimates t1 net walls (own formula, known numbers)":"agree","F7 estimates t1 net walls vs engine exposed walls":"agree","F7 estimates t2 ceiling vs engine gross ceiling":"agree","F7 estimates t2 gross walls vs engine walls gross":"agree","F7 estimates t2 net walls (own formula, known numbers)":"agree","F7 estimates t2 net walls vs engine exposed walls":"agree","F7 estimates t3 all":"legacy-error","F7 estimates t4 ceiling vs engine gross ceiling":"agree","F7 estimates t4 gross walls vs engine walls gross":"agree","F7 estimates t4 net walls (own formula, known numbers)":"legacy-error","F7 estimates t4 net walls vs engine exposed walls":"legacy-error","F7 estimates t5 ceiling vs engine gross ceiling":"agree","F7 estimates t5 gross walls vs engine walls gross":"agree","F7 estimates t5 net walls (own formula, known numbers)":"legacy-error","F7 estimates t5 net walls vs engine exposed walls":"legacy-error","F7 estimates t6 ceiling vs engine gross ceiling":"agree","F7 estimates t6 gross walls vs engine walls gross":"agree","F7 estimates t6 net walls (own formula, known numbers)":"legacy-error","F7 estimates t6 net walls vs engine exposed walls":"legacy-error","F7 estimates t7 all":"missing-parameter","F7 estimates t8 ceiling vs engine gross ceiling":"agree","F7 estimates t8 gross walls vs engine walls gross":"agree","F7 estimates t8 net walls (own formula, known numbers)":"agree","F7 estimates t8 net walls vs engine exposed walls":"agree"},"lang":{"EN bath F5":"read","EN bath-shower F5":"read","EN room-ft F6":"read","EN room-ft F7":"read","EN room-in F6":"read","EN room-in F7":"read","ES bath F5":"nothing","ES bath-shower F5":"nothing","ES room-ft F6":"nothing","ES room-ft F7":"nothing","ES room-in F6":"nothing","ES room-in F7":"nothing","PL bath F5":"nothing","PL bath-shower F5":"nothing","PL room-ft F6":"nothing","PL room-ft F7":"nothing","PL room-in F6":"nothing","PL room-in F7":"nothing","UK bath F5":"read","UK bath-shower F5":"wrong","UK room-ft F6":"read","UK room-ft F7":"nothing","UK room-ft-стеля F6":"read","UK room-ft-стеля F7":"nothing","UK room-in F6":"read","UK room-in F7":"nothing"},"suspects":0,"unexplained":0,"unregistered":0}
-->
