# Geometry migration — package for an independent audit of the test oracle

Requested by the owner, 12 December 2026 (PR #33, round 4). Purpose: check that the independent oracle
(`tests/unit/geo/sketchOracle.mjs`) reproduces what the **current app really draws**, rule by rule — not how many
tests pass. Round 4 showed why: the oracle had copied the migration's own mistake about unknown part kinds.

The current app's drawing code is unchanged on this branch; links below are permanent links at `d91fc8d`
(identical to the PR head for these files). Oracle and test line numbers refer to the PR head.

## 1. Files

| Role | File |
|---|---|
| Room sketch (2D plan + small isometric view) | [components/RoomSketch.tsx](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/d91fc8d0dbcb6bdb0e3456385fbbc4fc3177b8b2/components/RoomSketch.tsx) |
| Room geometry for the 3D view | [lib/roomGeom.ts](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/d91fc8d0dbcb6bdb0e3456385fbbc4fc3177b8b2/lib/roomGeom.ts) |
| 3D view | [components/Room3D.tsx](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/d91fc8d0dbcb6bdb0e3456385fbbc4fc3177b8b2/components/Room3D.tsx) |
| Floor plan | [components/FloorDraft.tsx](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/d91fc8d0dbcb6bdb0e3456385fbbc4fc3177b8b2/components/FloorDraft.tsx), [lib/floorGeo.ts](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/d91fc8d0dbcb6bdb0e3456385fbbc4fc3177b8b2/lib/floorGeo.ts) |
| Oracle (imports nothing from `lib/`) | `tests/unit/geo/sketchOracle.mjs` |
| Random old rooms (sizes from known numbers) | `tests/unit/geo/legacyGen.mjs` |
| Tests | `tests/unit/geo_stage_b.test.mjs` |
| Migration under test | `lib/geo/migrate/*.ts`; rules in `docs/QM2-GEO-MIGRATION.md` |

## 2. Rule by rule: oracle ↔ original code

`RS` = RoomSketch.tsx, `RG` = roomGeom.ts, `R3` = Room3D.tsx, `FD` = FloorDraft.tsx, `FG` = floorGeo.ts, `O` = sketchOracle.mjs.

| # | Rule the app follows | Original | Oracle | Notes |
|---|---|---|---|---|
| 1 | Length, width from `parseInches`, height `|| 96` | RS 106; RG 11 | O 25 | the oracle uses the generator's own numbers (`val`) instead of a parser |
| 2 | Rectangle corners, directions, normals, side lengths A–D | RS 108–111; RG 12–16 | O 26 | |
| 3 | Part wall: saved wall, else list place (cuts AB, BC, CD, DA; niches A, B, C, D); position `|| "end"` | RS 112; RG 17 | O 28–37 | |
| 4 | Parts drawn only with length > 0 and depth > 0 | RS 112 (`filter`); RG 17 | O 38 | |
| 5 | Only kind `"cut"` makes a cut, only kind `"add"` a niche; any other kind draws nothing | RS 114, 119; RG 19, 24 | O 34, 40, 45 | fixed in round 4 (B4-1): the oracle used to read every non-cut as a niche |
| 6 | First cut per corner only; cut sizes clamped to the wall − 1" | RS 114; RG 19 | O 40 | |
| 7 | Niche length clamped to the free part of its wall; start / middle / end | RS 119; RG 24 | O 45 | |
| 8 | Loop: start of side, niche bays (sorted), end of side, cut corner | RS 115–122; RG 20–28 | O 41–49 | |
| 9 | Opening wall: saved wall, else list place A, B, C, D | RS 191; RG 30 | O 51–57 | |
| 10 | Spread per side: `total = Σ w × (count || 1)`, `gap = max(0, (side − total) / (n + 1))`, copies `c < (count || 1)`, `t` for the first copy only | RS 194–195; RG 32–34 | O 59–73 | `count || 1` kept as written (string "2" → 2, 2.5 → 3 copies, negative → none); the oracle stops at 51 copies, so after a count above 50 its later places on that wall are **not** the app's — the migration never uses those places (it asks), and `previewCheck` exempts exactly them |
| 11 | 3D height band: doors (`/двер\|door\|проріз\|opening\|арк/i`) from 0 to `min(h || 80, H)`; windows at `sill` clamped to `[0, H − h]`, else `H − h − 12` clamped; top `min(H, z0 + h)` | RG 34–35; drawn by R3 27–31, 47–48 | O 66–68 | |
| 12 | Floor place: saved `floorPos`, else a row; next x = previous + widest x of the room (outline when its box matches within 0.2", 3+ corners) + 36" | FD 16; FG 14–20 | O 80–94 | |
| 13 | Outline used by the floor plan when 3+ corners and box = L × W within 0.2" | FG 18 | O 86–88 | the migration's own outline rule (4+ corners, valid loop) is stricter and asks otherwise |
| 14 | Answers (migration spec, not the app): left-out items move nothing; `survey` / `wall-A` put the item on A / AB at the place the sketch would draw it there, others keep their places; `one` keeps the first copy | — | O 33, 37, 55, 74–75 | defined in `docs/QM2-GEO-MIGRATION.md` |

## 3. The contradictions of the current app

| # | Contradiction | How the migration handles it | Test |
|---|---|---|---|
| 1 | Opening without a wall: sketch / 3D by list place, survey list and areas on A | question `opening:<key>:wall` | §1 "1" |
| 2 | Part without a wall: same split | question `part:<id>:wall` | §1 "2" |
| 3 | Sketch places a door into a cut corner | question `opening:<key>:place` | §1 "3" |
| 4 | Overlapping / oversized openings subtracted in full | question `opening:<key>:overlap` | §1 "4" |
| 5 | Second cut on a corner: not drawn, subtracted | question `part:<id>:undrawn` | §1 "5" |
| 6 | Niche / cut drawn clamped, measured in full | question `part:<id>:size` | §1 "6" |
| 7 | Partitions outside the floor / door longer than the partition | question `partition:<key>:fit` | §1 "7" |
| 8 | Odd counts (0, negative, fractional) | question `opening:<key>:count` | §1 "8" |
| 9 | Door taller than the room | question `opening:<key>:height` | §1 "9" |
| 10 | Floor plan locks walls within 0.5" | only exact locks kept, listed | §1 "10" |
| 11 | Per-wall areas use length / width on drawn rooms | walls have their real lengths (measurement is Stage C) | §1 "11" |
| 12 | Opening place is a share of the wall | read once into inches | §1 "12 / C-2" |
| 13 | Sketch and 3D draw the rectangle for a drawn outline; floor plan and areas use the outline | question `room:shape`; openings mapped physically | §1 "13" |

### Found while preparing this package (recorded, not yet in the migration rules)

| # | Observation | Original | Effect on the migration |
|---|---|---|---|
| A-1 | The sketch's small isometric view draws every door 0–80" and every window 36–84", whatever the stored height and sill | RS 262 | the migration follows the 3D view (RG 34), which uses the stored sizes; the isometric preview is an illustration |
| A-2 | The sketch marks a door with `/двер\|door/i`; the 3D view with the wider `/двер\|door\|проріз\|opening\|арк/i` | RS 195 vs RG 34 | only the swing symbol differs; places are identical; the migration uses the 3D rule for the height band |
| A-3 | An opening saved on a wall other than A–D makes the sketch and the 3D view throw (`byWall[o.wall].push` on undefined) | RS 192; RG 31 | such a room cannot be shown today; the migration asks (`opening:<key>:place`, skip) |
| A-4 | `count || 1` loops over any count (1 000 000 freezes the view) | RS 195; RG 34 | the migration never expands above 50; later places on that wall are not guessed |

## 4. Assumptions

- Sizes are parsed by the migration with the exact grammar (`lib/geometry/units.ts`); the app rounds to 1/10 000".
  Positions can differ by less than 0.0001" — the generator uses sixteenths, so the tests see none.
- The oracle reproduces the drawing of **old** rooms; since round 7 it also reads PR #29-format openings (`wallId` /
  `at`), which are in the random generator.
- The oracle and the migration share the spec for the owner's answers (row 14). That part is not independent by design.
- The oracle was written by the same author as the migration: a shared misreading of the drawing code is possible
  (B4-1 was one). This package exists so that a second reader checks rows 1–13 against the original lines.

## 5. Not supported (kept in the old fields, listed, room never "complete")

Fixtures, tray ceilings, partition glass above / access hatch / niche shelves, unknown part kinds, parts the app does
not draw, rooms whose niches / cuts make the rectangle cross itself (not migrated).

## 6. Not checked by the oracle

- The isometric preview (A-1) and swing symbols (A-2).
- Fixtures and tray ceilings (not migrated).
- Outline rooms' openings beyond "lies on one outline wall" (the app's sketch never draws them on the outline).
- Real saved projects: only generated and demo rooms were used (owner's rule). A dry run on a copy of real data needs
  separate permission.

## 7. Tests for unknown kinds, damaged data and identifiers

| Test | What |
|---|---|
| §10a | unknown part kinds (`"unexpected"`, missing, `"Cut"`, `""`, a number): asked, never a niche / cut, original kept, not complete |
| §10b | IDs `__proto__`, `constructor`, `prototype`, `toString`, `valueOf`, `hasOwnProperty` on openings, partitions and parts: every element mapped, `Object.prototype` unchanged, JSON round trip, status, repeat and rollback after it |
| §10c, `previewCheck` | the preview shows the old place of every left-out opening, partition and drawn part, with the reason (also on all random rooms) |
| §2 | damaged sizes (NaN, Infinity, text, negative, huge), non-object elements, repeated element and room IDs, limits |
| §7c, §8b | huge outline in another room, counts × entries above the limit |
| §5 | 5 000 random rooms with damaged values, unknown kinds and prototype names mixed in (`legacyGen.mjs`) |
| §6 | 11 mutants of a correct result, all caught |

## 8. Round 6 (issue #34 v3): the inventory oracle

`tests/unit/geo/inventoryOracle.mjs` replaces `sketchOracle.sketch()` as the oracle of the migration tests (the sketch
port above stays as the audited reference; `floorPlan()` is still used). It ports the same drawing rules (rows 1–13)
and adds what the audit asked for:

| Area | Rule in the oracle | Original code |
|---|---|---|
| typed sources | every occurrence, copy (`0…49`, one summary `50…N−1`), subfeature (partition doorway / niche / glass above / hatch / shelves; ceiling tiers; fixtures; malformed collections) | `components/RoomSketch.tsx` lists, `components/Room3D.tsx`, `lib/survey.ts` types |
| provenance | directed pieces of the rectangle (side, niche `l b r`, cut `1 2`) or one piece per stored outline edge; compared after merging consecutive pieces of one source | `lib/roomGeom.ts` (outline order), `components/FloorDraft.tsx` (outline) |
| partitions per view | 2D: `th‖4.5` (a non-numeric string → not drawable, `null`), glass hides the doorway, niche `side‖1`; 3D: glass → slab only, float hides the doorway, height `min(H, h>0?h:H)`, under 1" not drawn | `components/RoomSketch.tsx` inner walls, `components/Room3D.tsx` |
| clipping (D2) | stretches inside the loop from the stored start; the run with the midpoint, else the longest usable run (≥ 6"); tie → `run-k`; features trimmed in place or omitted | spec (no current-app equivalent: the app draws the segment unclipped) |
| floor (D3) | saved / row / damaged; a damaged place breaks every later row place | `components/FloorDraft.tsx` |
| PR #29 openings (round 7) | saved place on that engine's walls: stored outline (IDs: saved when unique, non-empty, not `room`, else `w<k>`) when it had 4+ corners matching the size, else the rectangle; band `z0 = 0` (door by name) / sill / `H − h − 12`, not clamped; taller than the room → asked | `lib/geo/migrate/read.ts` PR #29 reading of round 5 (spec) |
| counts (round 7) | not a finite, safe, plainly written number → `count-damaged` | spec |
| IDs (D4) | a saved ID used once among openings and partitions, not `room` and not a wall ID, is kept; else `id-renamed` | spec |
| codes | its own `CODES` → disposition table, the most severe wins | spec (`docs/QM2-GEO-MIGRATION.md` §3) |

Still not independent by design: the owner's answers (questions and options) and the code → disposition table follow
the spec in both the engine and the oracle; the wall IDs are read from the record only to know which saved IDs are
taken. Domain (M1): the oracle reproduces the stored values exactly; the app's own display rounding (1/10 000") is
below the 1e-6" tolerance only for values within it, and `"120.00004"` is a boundary golden.

Round 8 additions to the oracle: PR #29 wall IDs by that engine's rule (`room` kept) with the repeated-ID question;
a skipped opening asked nothing more; coordinates / distances within ±12 000"; partition thickness / height / float by
ToNumber as `RoomSketch.tsx` (`(w.th||4.5)*k`) and `Room3D.tsx` (`Math.min(H, w.h&&w.h>0?w.h:H)`, `wh-w.float`) compute
them; doorway / niche numbers only (the views add them); counts by `count||1` under ToNumber; clipping runs measured
as the model measures the clipped segment. Sizes in the numeric matrix use the old views' `parseInches` grammar
(shared units module, by design).
