# QuoteMaister Geometry Engine — package for an independent architectural and mathematical audit

**Code under audit:** commit [`712a870`](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/commit/712a870d5dbcbddb6a2787575251d3e8bc02a20f)
(branch `v2/geometry-engine`, PR #29, base = PR #28 branch `v2/room-plan`). Prepared 12 December 2026 on the owner's
instruction. State: **not merged**; two critical Codex findings open (section 4.3); no code was changed for this
document. All line references below are to `712a870`. `[file:N]` links open that line on GitHub.

Short links used below: `G/` = `https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/`.

| File | Lines | Link |
|---|---:|---|
| `lib/geometry/units.ts` | 60 | [units.ts](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/lib/geometry/units.ts) |
| `lib/geometry/shape.ts` | 253 | [shape.ts](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/lib/geometry/shape.ts) |
| `lib/geometry/measure.ts` | 95 | [measure.ts](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/lib/geometry/measure.ts) |
| `lib/geometry/openings.ts` | 115 | [openings.ts](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/lib/geometry/openings.ts) |
| `lib/geometry/fit.ts` | 149 | [fit.ts](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/lib/geometry/fit.ts) |
| `lib/geometry/ops.ts` | 439 | [ops.ts](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/lib/geometry/ops.ts) |
| `lib/geometry/model.ts` | 110 | [model.ts](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/lib/geometry/model.ts) |
| `lib/geometry/history.ts` | 27 | [history.ts](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/lib/geometry/history.ts) |
| `lib/geometry/draft.ts` | 30 | [draft.ts](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/lib/geometry/draft.ts) |
| `lib/geometry/floor.ts` | 37 | [floor.ts](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/lib/geometry/floor.ts) |
| `lib/survey.ts` (types, `parseInches`, `roomAreas`) | 96 | [survey.ts](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/lib/survey.ts) |
| `lib/floorGeo.ts` (`setEdgeLen`, `moveVertex`, reused) | 44 | [floorGeo.ts](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/lib/floorGeo.ts) |
| `tests/unit/geometry_engine.test.mjs` | 833 | [test](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/tests/unit/geometry_engine.test.mjs) |
| `tests/unit/geometry/legacySurvey.ts` (frozen pre-engine code) | 91 | [legacy](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/tests/unit/geometry/legacySurvey.ts) |
| `docs/QM2-GEOMETRY-COMPAT.md` (compatibility audit) | — | [compat](https://github.com/7j6y9tzyj4-collab/QuoteCraftAI/blob/712a870d5dbcbddb6a2787575251d3e8bc02a20f/docs/QM2-GEOMETRY-COMPAT.md) |

What the auditor is asked to judge: (a) is the architecture sound as the single source of geometry for survey, plan,
3D, LiDAR, materials and estimates; (b) are the formulas and algorithms correct; (c) can the engine move, resize,
remove or re-assign anything the owner placed without listing it for confirmation; (d) is old data read faithfully and
never changed on opening; (e) are the tests capable of catching the classes of error found so far.

---

## 1. Architecture

### 1.1 Structure and purpose of each module

| Module | Purpose | Key functions (line) |
|---|---|---|
| `units.ts` | One internal unit: inches as unrounded JS numbers. Length grammar of the app (fractions, ft / in, decimal comma). Display rounding only. Tolerances. | `parseLength` [14], `storeLength` [35], `fmtLength` [38], `MAX_LENGTH` = 12 000" [55], `EPS` = 0.001" [57], `same` [58], `validLength` [60] |
| `shape.ts` | A room's shape: rectangle (length × width) or drawn outline; walls with stable IDs and sides; the real floor polygon (`boundary`) with cut corners and niche bays; polygon maths; outline validation; old-data wall defaults. | `outlineCounts` [34], `sideOf` [42], `shapeOf` [49], `openingWall` / `partWall` [74–75], `rectParts` [79], `rectBoundary` [99], `simplify` [117], `isRect` [132], `signedArea` / `polyArea` / `polyPerimeter` [135–141], `touches` [155], `validOutline` [164], `inside` [184], `clipSegment` [196], `insideAt` [218], `sideSpan` [232], `removeKeepingWalls` [243], `normalize` [249] |
| `measure.ts` | The one set of area formulas (moved unchanged from `roomAreas`, without rounding) + volume. | `measureRoom` [27], `measureRooms` [86] |
| `openings.ts` | One model for doors and windows (wall by ID, exact place, size, sill), reading of old openings, overlap rules, review marking. | `isDoor` [28], `isPlaced` [30], `usable` [33], `readOpenings` [48], `openingsToReview` [103], `placeAt` [109] |
| `fit.ts` | After a committed change: fits cut corners, niches, partitions (and their doors / niches) and openings to the new shape; lists every adjustment. | `isDestructive` [22], `fitAlong` [28], `fitRoom` [37] (parts [41], partitions [77], openings [98]), `fits` [147] |
| `ops.ts` | The one way to change a room: operation types, validation, pinning of old openings, atomic apply with confirmation, survey-level apply with floor places. | `Op` [19], `withOutline` [53], `step` [71] (cases [73–190]), `checkOpening` [199], `placeNew` [217], `pinLegacy` [253], `wallsToPin` [279], `checkPartition` [293], `checkPart` [311], `apply` [345], `applyAll` [393], `applyToSurvey` [406], `consistent` [433] |
| `model.ts` | Stable unique IDs: reserve-first normalization, ambiguity detection, outline wall IDs. | `wallIds` [44], `repeatedIds` [56], `ensureIds` [62], `repeatedRoomIds` [86], `ensureSurveyIds` [92], `nextId` [107] |
| `history.ts` | One Undo / Redo: full snapshots, limit 100. | `start` [11], `commit` [13], `undo` [18], `redo` [22] |
| `draft.ts` | Typing a size is a draft; only a commit changes geometry. | `begin` [14], `edit` [16], `toOp` [19], `commitDraft` [26] |
| `floor.ts` | Rooms on the shared floor canvas: row layout for unplaced rooms, moving one room. | `layout` [12], `moveRoom` [25] |

### 1.2 Dependencies

```
units  ←  shape  ←  measure
  ↑        ↑  ↖
  |      model   openings  ←  fit  ←  ops  →  floor
  |        ↑                    ↑      ↑
  └────────┴────────────────────┴──────┘      draft → ops      history (no imports)
lib/survey.ts  → units, measure   (parseInches, roomAreas are wrappers)
ops.ts         → lib/floorGeo.ts  (setEdgeLen, moveVertex — unchanged FloorDraft code)
measure, shape, model, ops, fit, openings, floor, draft → lib/survey.ts (types only)
```

Every module is pure (no storage, network, environment, DOM, randomness); enforced by the isolation test
`tests/unit/v2_i18n.test.mjs` (list `REUSED`, line 66 of that file at 712a870). The engine is **not yet used by any
screen** — the 2.0 survey / plan screens still use `lib/v2/roomPlan.ts` / `lib/v2/roomFit.ts`; moving them onto the
engine is PR B. The current application uses the engine indirectly only through `parseInches` / `roomAreas`.

### 1.3 Data model (all in `lib/survey.ts`, unchanged types plus optional fields)

| Entity | Fields the engine reads / writes | Notes |
|---|---|---|
| `Room` | `id`, `length`, `width`, `height` (strings, inches grammar), `outline?: {pts: [x,y][], ids?: string[]}`, `locks?: (""|"H"|"V")[]`, `floorPos?: {x,y}`, `openings`, `walls?`, `parts?`, `fixtures?`, `ceiling?`, `plan?` | `outline.ids` is new (optional). Text fields `name`, `notes` are never touched. |
| Wall (derived, not stored) | `Wall = {id, index, a, b, side, length}` [shape.ts:14] | Rectangle: IDs `A` top (0,0)→(L,0), `B` right (L,0)→(L,W), `C` bottom (L,W)→(0,W), `D` left (0,W)→(0,0). Drawn: edge *i* from `pts[i]` to `pts[i+1]`, ID from `outline.ids` (normalized by `wallIds`) |
| `Opening` (door / window) | old: `id, name, w, h, count, wall?, t?, sill?, swing?, hinge?`; new (optional): `wallId?, at?, review?` | New model = `wallId` + `at`; `wall` / `t` kept in step for the current app (`placeAt`). `review` = mark for the owner on an old doubtful opening that was rewritten |
| `InnerWall` (partition) | `id, x1, y1, x2, y2, th?, h?, door?: {at,w,h}, niche?: {at,w,h,y,side}, glass?, float?` | Coordinates in the room's own frame |
| `Part` (niche / cut corner) | `id, name, kind: "add"|"cut", length, depth, wall?, pos?` | Niche on side A–D at `start`/`middle`/`end`; cut on corner AB/BC/CD/DA (`length` along the first wall, `depth` along the second) |
| `Fixture` | `id`, kept and given IDs; **not fitted** (backlog) | |
| `ceiling` (tray) | moved with the outline normalization; not in areas | |

### 1.4 Identification, validation, Undo / Redo

- **IDs** — `ensureIds` [model.ts:62]: (1) every ID in use is reserved; an ID used exactly once stays with its element
  whatever the order; (2) elements without an ID, or with a repeated one, get `prefix-roomId-k` never equal to a
  reserved one; (3) normalized data is returned as the same object (idempotent). Outline wall IDs by the same rule
  (`wallIds` [44], names `w0, w1 …`). A repeated ID is ambiguous: an edit by it is refused (`apply` [349]),
  rooms: `applyToSurvey` / `moveRoom`.
- **Validation** — per element: `checkOpening` [199], `checkPartition` [293], `checkPart` [311] return *lists* of
  problems; an update is refused only for a problem it adds (`added` [338], `first` [336]); shape: `validOutline`
  [shape.ts:164] (≥ 4 corners, finite, no zero wall, no wall doubling back, no contact between non-neighbouring walls,
  area ≥ 1 in²) on both the walls and the real floor (`apply` [370], [375–376]).
- **Atomicity** — `apply` [345] never mutates its input; any refusal returns the input state; a result with any
  destructive change is a *preview* until `confirm: true`; `applyAll` [393] = all or nothing. Nothing changed →
  the very same room object is returned [388] (no Undo step, plan kept).
- **Undo / Redo** — `history.ts`: full survey snapshots (unchanged rooms shared by reference), limit 100, a commit of
  the same object is ignored.

---

## 2. Mathematics

### 2.1 Coordinates and units

- Inches, unrounded doubles. Halves … 1/64 are binary fractions → exact; thirds etc. are held to double precision.
  Stored as `String(n)` (round-trips exactly). Display: nearest 1/16" (`fmtLength`), areas to 0.1 sq ft (`round1`).
- Origin (0,0) at the top-left of the room, x to the right, y down (screen coordinates). Rectangle walls run
  clockwise on screen (A, B, C, D as in 1.3). An opening's `at` is measured **from its wall's start** `a` towards `b`.
- Tolerances: `EPS` 0.001" for "same point" comparisons; 1e-6 / 1e-9 / 1e-12 inside geometric predicates; an outline
  "counts" only if its box equals length × width within 0.2" (legacy rule, `OUTLINE_MATCH` [shape.ts:21],
  measure.ts:40).
- `parseInches` (legacy) = `round(parseLength · 10⁴) / 10⁴` [survey.ts:28] — identical results to before by
  construction; the engine itself uses `parseLength` (exact).

### 2.2 Area formulas (`measureRoom` [measure.ts:27–84]; `roomAreas` [survey.ts:44] = these rounded)

With L, W, H = length, width, height (in), parts p (niche a × d added, cut a × d subtracted):

| Quantity | Formula |
|---|---|
| floor = ceiling (sq ft) | `L·W/144 + Σ_niche a·d/144 − Σ_cut a·d/144` (floor ≥ 0); if the outline counts: `|shoelace(outline)|/2/144` |
| perimeter (in) | `2(L+W) + Σ_niche 2d`; if the outline counts: Σ edge lengths |
| openings (sq ft) | `Σ w·h·count/144` (count = `Number(count) || 1`, legacy) |
| partitions (sq ft) | per partition (not glass, not floating), len = |p1−p2|, hh = min(H, h or H): `2·len·hh` (+ `len·th` if low) ± `th·hh` per end (− if within `th` of the box, + if free) − `2·door.w·min(door.h,hh)`; ≥ 0 each |
| walls gross (sq ft) | `perimeter·H/144 + partitions` |
| walls net (sq ft) | `max(0, gross − openings)` |
| volume (cu ft) | `floor·H/12` (new) |
| per wall A–D (legacy) | length L (A, C) or W (B, D); `gross = len·H/144`, openings with `wall || "A"`; **drawn rooms still use L / W here** (contradiction 11) |

### 2.3 Shape construction and changes

- `shapeOf` [49]: rectangle or the outline (if it counts); locks: stored ones kept only if the outline really keeps them
  (H: same y, V: same x within EPS), otherwise derived (`autoLock` [25]); side of each wall from the box (`sideOf` [42]).
- Real floor of a rectangle — `rectBoundary` [99] replicates `RoomSketch` (components/RoomSketch.tsx:112–121): first
  cut per corner, clamped to `wall − 1"`; niches at start / middle / end of the free part of the wall
  (`rectParts` [79]), bays outward along the wall normal; then `simplify` [117] drops repeated and collinear corners.
- Wall length change, drawn room: `setEdgeLen` [floorGeo.ts:27] moves corner *i+1* along wall *i*'s direction and
  propagates H / V locks forward (`fwd` [floorGeo.ts:23]) until a free wall; `locksOk` [ops.ts:66] then requires every
  lock to hold, else "shape-cannot-close". Corner move: `moveVertex` [floorGeo.ts:34] propagates both ways.
- Normalization after a drawn change — `withOutline` [ops.ts:53]: shift so min x, y = 0; partitions and tray ceiling
  move by −shift (stay in place in the room); `floorPos` by +shift (room stays in place on the floor). `applyToSurvey`
  [406–431] first gives an unplaced room its shown place, and afterwards fixes the shown place of every other
  unplaced room whose layout position would change.
- New drawing — `setOutline` [108–119]: normalized; locks given or derived; **wall IDs assigned by array position
  `w0…` [119]** (open finding 4.3-1). Length / width change on a drawn non-rectangle → it becomes a rectangle, listed as
  "outline removed" [73–85].
- Validation — `validOutline` [164–182]; containment `inside` [184] (even-odd, edge counts as inside); clipping
  `clipSegment` [196] (parametric intersections with every edge, keeps the inside run containing the midpoint, else the
  longest).

### 2.4 Fitting after a change (`fitRoom` [fit.ts:37])

1. Cut corners clamped to `wall − 1"`; niches to the free part of their wall (removed if < 1") [41–75].
2. Partitions clipped to the real floor; removed if < 6" (`MIN_PARTITION` [24]); a partition's door / niche follows a
   clipped start and is slid or narrowed to what is left (`fitAlong` [28]) [77–97].
3. Openings [98–145] — only those that were fine before the operation and are not after: same wall ID, else the only
   wall on the same side; slid into the nearest existing stretch, narrowed if wider, a window lowered / an opening
   shortened under the ceiling; refused (marked "needs-review") if impossible or overlapping. A doubtful one keeps its
   mark (`review`) [102–104]. Same place in the room → "converted" (not a move) [130–134].
4. Every change except "converted" needs confirmation (`isDestructive` [22]).

### 2.5 Binding openings to physical walls (`openings.ts`)

- New model: `wallId` must exist; `at ≥` start of an existing stretch, `at + w ≤` its end (`usable` [33]: drawn wall =
  [0, len]; rectangle wall = between cut corners minus niche mouths); `0 ≤ sill`, `sill + h ≤ H`; doors (name matches
  `двер|door|проріз|opening|арк`, the 3D rule) stand on the floor.
- Old model (`readOpenings` [48]): wall = `wall` letter, else by list place (A, B, C, D, `openingWall` [shape.ts:74]);
  on a drawn room the side must have exactly one wall, else "ambiguous-wall" / "no-such-wall"; place = the sketch's
  layout [70–87] (`t·(len−w)` for an opening with `t`, the rest spread with equal gaps, copies of a counted one
  included); window height = `sill` or 12" under the ceiling (the 3D rule, `lib/roomGeom.ts:35`).
- Overlap [89–100]: any two non-doubtful spots on one wall that overlap along the wall **and** in height make both
  doubtful ("review").
- New openings — `placeNew` [ops.ts:217]: wall by ID, or the only wall on the side by letter; place `at`, or `t·(len−w)`,
  or the start of the first free stretch wide enough; one record per opening.
- Pinning — `pinLegacy` [ops.ts:253] / `wallsToPin` [279]: before an operation that would shift old openings
  (size / shape change: all; height change: **windows only** [282] — open finding 4.3-2; opening edits: their wall),
  old openings are rewritten in the new model at the place they are drawn; counted ones split (confirmed); doubtful
  ones keep a `review` mark; later wall-less openings keep their wall when a split shifts list positions.
- Guard — `apply` [378–383]: no opening that was fine may end doubtful unless listed as "needs-review".

### 2.6 Non-standard rooms

Drawn outlines with any number of corners and slanted walls (polygon maths throughout; slanted walls have side "";
openings bind to them by ID); L / T / U / plus shapes; rectangles with up to four cut corners and niches on any side;
partitions anywhere inside the real floor, including into niche bays. Not supported: curved walls, multiple floors /
levels, holes (columns), wall thickness of the outer walls.

---

## 3. Compatibility

### 3.1 Formats

| Item | Old format (current app) | New format (engine) |
|---|---|---|
| Sizes | strings, rounded to 1/10 000" when parsed | same strings; written in full precision |
| Outline | `{pts}` | `{pts, ids?}` |
| Opening | `wall?`, `t?`, `count`, `sill?` | + `wallId`, `at`, `review?`; `count` = 1; `wall`, `t` kept in step |
| Element IDs | random or missing | unique per room (normalized on the first real edit) |
| Floor place | optional | written for the edited room, and for other unplaced rooms only if they would otherwise move |

### 3.2 The 12 recorded contradictions of the current app

See `docs/QM2-GEOMETRY-COMPAT.md` (table "Contradictions inside the current app"): 1 wall-less openings drawn by list
place vs counted on wall A; 2 the same for niches / cuts; 3 sketch places doors into cut corners; 4 overlapping or
oversized openings subtracted in full; 5 second cut on one corner drawn once, subtracted twice; 6 niche / cut drawn
clamped, measured in full; 7 partitions in cut corners / outside outlines / doors longer than partitions; 8 odd opening
counts (negative adds area); 9 door taller than the room; 10 FloorDraft locks within 0.5"; 11 `wallsByWall` uses L / W
on drawn rooms; 12 an opening's place is a share of the wall, so it moves with wall length and ceiling height.

### 3.3 Migration and normalization rules

- Opening a project: **nothing is written**. Old openings are read; doubtful ones are reported (`openingsToReview`).
- On the first real edit of a room: IDs normalized; the edited fields written; old openings that the edit would shift
  are rewritten at their drawn place; floor places fixed as in 2.3.
- `roomAreas` output is unchanged for all saved data (golden comparison).

### 3.4 Risks of data loss or change

| Risk | State at 712a870 |
|---|---|
| Opening silently moves to another wall when an outline is re-entered with another start / direction | **open, critical** (4.3-1) |
| Old door silently moves along its wall when the height changes and an old window on that wall is pinned | **open, critical** (4.3-2) |
| `roomAreas` keeps counting doubtful old openings (overlaps, odd counts) as before | by design (compat), documented |
| A counted old opening is split into records on a shape change | confirmed by the owner each time |
| Fixtures are not fitted to a shrunk wall | backlog, documented |
| Wall IDs of a drawn room are positional when first created (`w0…`) | stable afterwards for edits that keep the corner count; see 4.3-1 |
| Splitting / pinning writes `wall` letters for later wall-less openings | meaning preserved; listed changes only for the pinned ones |

---

## 4. Audit history (Codex)

PR #27 / #28 (before the engine; regressions re-implemented on the engine in test section 5, lines 344–417) and PR #29
(the engine). "Fix" = the commit that fixed it; tests = `describe` text in `tests/unit/geometry_engine.test.mjs`.

### 4.1 PR #27 / #28 (14)

| # | Commit reviewed | Finding | Cause | Test (line) |
|---|---|---|---|---|
| 1 | 5fe3bf1 | Invalidate pending plans when measurements change | plan computed for old sizes kept | #27-1 [349] |
| 2 | 5fe3bf1 | Keep user-entered room text out of UI translation | typed text passed through `t()` | #27-2 [352] |
| 3 | 9ac348e | Preserve niche areas when editing wall lengths | a matching outline overrode `parts` | #28-1 [355] |
| 4 | 9ac348e | Render openings on non-rectangular rooms | openings only on rectangles | #28-2 [358] |
| 5 | 9ac348e | Pass the selected room to the plan editor | UI state | #28-3 [364] |
| 6 | 9ac348e | Explicit inch units on a single number | parser | #28-4 [368] |
| 7 | 6428c96 | Keep added partitions inside the drawn room | partition from the box, not the outline | #28-5 [370] |
| 8 | 2248342 | Handle both edits in the words editor's example | demo parser | #28-6 [376] |
| 9 | 2248342 | Preserve typed names across tools | UI | #27-2 [352] |
| 10 | e26957c | Resized dimension from the drawn edge's axis | index instead of direction | #28-10 [384], section [314–343] |
| 11 | e26957c | Decimal commas when splitting instructions | demo parser | #28-7 [382] |
| 12 | af98d48 | Keep other rooms stationary when moving a room | unplaced rooms re-laid out | #28-11 [388] |
| 13 | af98d48 | Revalidate partitions when resizing | no fitting | #28-12 [393] |
| 14 | c792f59 | Defer destructive fitting until the measurement is committed | fitting on each keystroke | #28-13 [399] (`draft.ts`) |

### 4.2 PR #29 — the engine (20 findings, 18 fixed)

| Round | Reviewed | Finding (Codex title) | Cause | Fix | Regression test (line) |
|---|---|---|---|---|---|
| 1 | c781fbe | Handle accepted triangular outlines consistently | validator allowed 3 corners, readers need 4 | 82ff90a | "#29: a triangle outline is refused" [419] |
| 1 | c781fbe | Translate partitions when normalizing an edited outline | shift applied to `floorPos` only | 82ff90a | [423] |
| 1 | c781fbe | Check new element IDs against every element collection | per-collection check | 82ff90a | [431] |
| 1 | c781fbe | Reconcile inferred locks before checking closure | 0.5" lock inference vs 0.001" check | 82ff90a | [439] |
| 1 | c781fbe | Fit embedded openings when clipping a partition | partition door / niche ignored | 82ff90a | [447] |
| 2 | 82ff90a | Account for cut corners when fitting partitions | containment on the rectangle, not the real floor | 6202e65 | [467] |
| 2 | 82ff90a | Preserve drawn outlines when the size is unchanged | no no-op detection | 6202e65 | [477] |
| 2 | 82ff90a | Validate opening counts | count unchecked | 6202e65 | [483] |
| 2 | 82ff90a | Reject intersections at non-adjacent endpoints | strict crossing test missed touching | 6202e65 | [493] |
| 3 | 6202e65 | Fit openings against the wall remaining after cuts | span = full side | 85fc40b | [529] |
| 3 | 6202e65 | Preserve plans when only legacy IDs are initialized | ID normalization counted as a change | 85fc40b | [545] |
| 3 | 6202e65 | Retain known lengths for partially measured rooms | layout fallback 120" | 85fc40b | [562] |
| 4 | 85fc40b | Reserve existing IDs before generating missing IDs | single pass allocation | 70cd55e | [589–667] |
| 5 | 70cd55e | Preserve legacy wall defaults for part boundaries | wall-less parts ignored | a1b75ad | [670] |
| 5 | 70cd55e | Check other openings before accepting an opening | per-opening check | a1b75ad | (rewritten in r7) [692] |
| 6 | a1b75ad | Every opening ends within its wall span | sketch layout can overflow | 712a870 (new model) | [692], [713] |
| 6 | a1b75ad | Floor offset for rooms without a saved position | no effective place before normalization | 712a870 | [778] |
| 6 | a1b75ad | Reject placement on a nonexistent outline side | box side invented as a wall | 712a870 | [719] |
| 7 | 712a870 | **Preserve physical wall IDs when replacing an outline** | IDs by array position in `setOutline` [ops.ts:119] | **open** | — |
| 7 | 712a870 | **Pin doors sharing a legacy layout with converted windows** | height change pins windows only [ops.ts:282] | **open** | — |

Owner-approved extra rounds: 4 (exception), 5, 6, 7 (new opening architecture). Each round's report is a comment on
PR #29 (`ai-round: N`).

### 4.3 The two open critical findings

1. **Wall IDs on a re-entered outline.** `setOutline` [ops.ts:108–119] assigns `w0…wn-1` by array position. Re-entering
   the same rectangle from another corner or direction keeps the old IDs on *different* physical walls; openings bound
   by `wallId` move to another wall with no change listed, and their kept `wall` letter disagrees.
   *Proposed fix:* match new walls to existing walls physically (same two corners in either direction; reverse `at`
   when the direction flips); unmatched walls get fresh IDs; openings on vanished walls are listed for confirmation.
2. **Height change pins only windows.** `wallsToPin` [ops.ts:282] returns `"windows"`, so `pinLegacy` [263] converts old
   windows but leaves old doors of the same spread; `readOpenings` then re-spreads the remaining doors and they move
   along the wall (reviewer's case: 18.67" → 44"), unlisted. *Proposed fix:* on a height change pin the whole spread of
   every wall that has an old window (doors included).

Both are **silent movements of openings** — the class the owner made blocking.

---

## 5. Test analysis

### 5.1 What the 250 525 checks verify (counts measured at 712a870)

| Section (lines) | Checks | What |
|---|---:|---|
| 1 Units [41–58] | 9 018 | grammar; exact 1/16 steps; `storeLength` round-trip (2 000); `parseInches` = legacy on 3 000 strings; `fmtInches` / `fmtLength` = legacy on 2 000 values |
| 2–3 Compatibility and reference [59–203] | 24 024 | 3 000 random rooms: `roomAreas` = frozen legacy; floor = scan-line area; perimeter = reference; volume, ceiling, gross / net walls relations; hand-checked rooms; old data without / with repeated IDs |
| 4 Random scenarios [204–313] | 168 962 | 2 500 sequences × 5 operations = 12 500 scenarios (+ 300 × 20 confirmed chains): no mutation, refusal keeps state, confirmed = preview, consistency, boundary valid, partitions inside, area = reference, opening rules (`checkOpeningsAfter` [210]), unique / stable IDs, every removal listed, names / notes untouched, exact undo / redo |
| Walls from any start [314–343] | 384 | rectangles and L-shapes, every wall, every start corner, both directions |
| 5 PR #27 / #28 regressions [344–417] | 22 | one per finding (4.1) |
| PR #29 r1–r4 [418–587] | 295 | findings of rounds 1–3 + self-checks |
| IDs (r4/r5) [588–668] | 38 306 | 1 500 random rooms with mixed / missing / repeated / engine-format IDs; edits by ID; undo / redo identity; 300 surveys |
| r5/r6 [669–689] | 9 | old wall defaults |
| r7 openings [690–777] | 9 473 | new model, heights, corners / niches / cuts, slanted walls, wall changes, old data, 400 rooms plan = 3D = areas |
| r7 floor [778–816] | 28 | floor place fixing, other rooms, undo / redo |
| 6 Performance [817–833] | 4 | 2 000 ops on 200 rooms ≈ 0.5–1.5 s; measure ≈ 5 ms; 200 moves ≈ 80 ms; history limit |

Most checks are repetitions of a few invariants over random data; the number of *distinct* properties is about 60.

### 5.2 Random generation

- Rooms (`randomRoom` [85]): 50 % rectangles on the 1/16" grid (48–360 × 48–300", height 84–144") with up to one
  niche and one cut; 50 % drawn rectilinear outlines (`randomOutline` [65]): rectangle with 0–4 corner notches and an
  optional U-notch, random start corner and direction.
- Contents (`furnish` [99]): 0–4 openings and 0–3 partitions added **through the engine** (so they start valid);
  since round 7, 40 % of rooms also get 1–3 raw old-format openings.
- Operations (`randomOp` [229]): 14 types with random parameters; about 15 % deliberately invalid values; IDs of
  existing or missing elements; new outlines are *new random shapes*.

### 5.3 Not covered (or covered weakly)

- **Re-entering the same outline** with another start / direction (finding 4.3-1) — the generator never does it.
- **Movement of openings that are not mentioned in the change list** — no invariant compares an opening's physical
  position (wall + interval + height) before and after when it is not listed; this is exactly what 4.3-1 and 4.3-2
  violate.
- Old mixed door + window spreads under height changes (4.3-2).
- Slanted walls in random scenarios (only hand cases); non-rectilinear random outlines.
- Fixtures, tray ceilings, partition niches' heights, glass / floating partitions in fitting.
- `wallsByWall` per-wall numbers vs the engine's walls.
- Interaction with screens, storage and concurrent edits (no screen uses the engine yet).
- Floor-plan positions with many partially measured rooms in random surveys.

### 5.4 Independence of the reference calculations

| Reference | Independent of the engine? |
|---|---|
| Floor area of drawn rooms by horizontal strips (`scanArea` [122]) | **yes** for the algorithm (no shoelace), but it reads the engine's own polygon |
| Floor of rectangles + niches − cuts (`refFloorIn2` [135]) | **no** — the same arithmetic as `measureRoom` |
| Perimeter (`manhattan` [133], `refPerimeterIn` [143]) | partly — Manhattan sum, valid for rectilinear outlines only |
| Walls, volume relations | **no** — restate the formulas |
| `roomAreas` vs frozen legacy code | compatibility, not correctness |
| Openings "plan = 3D = areas" [764] | **no** — both sides come from the engine |
| Hand-checked rooms [168–181] | yes, but only four rooms |

### 5.5 Why the tests did not find the errors before Codex

1. **Same author, same assumptions.** The generators, invariants and code were written together; a case the code's
   author did not think of (a re-entered outline, a mixed old spread) is also absent from the generator.
2. **Invariants check consistency, not stability.** After each operation the tests check that the *result* is valid
   (inside walls, no overlap, IDs unique, removals listed). They do not check that everything *not listed* is exactly
   where it was. A silent move to another valid place passes every check.
3. **Random data starts valid.** Openings and partitions are added through the engine, so they are well-formed; old
   and damaged data was added to the generator late (round 5–7) and in a narrow form.
4. **References are not independent** for most quantities (5.4).
5. **Exhaustive review finds the next layer.** Each fix added rules (pinning, review marks, splits) whose interactions
   were themselves new code without an independent model.

Suggested for the auditor's consideration: a "nothing unlisted moves" invariant (physical position of every element
before / after, keyed by ID, compared against the change list); generators for re-entered outlines, mixed old spreads,
slanted and non-rectilinear walls; and an independent second implementation (or property oracle) for opening placement
and outline editing.
