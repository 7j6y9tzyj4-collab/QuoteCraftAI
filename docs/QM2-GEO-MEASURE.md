# Geometry Engine v2 — Stage C: validated measurements

Owner approval: plan v2 and decisions Q1–Q11 in issue #36 (13 December 2026); C1 approved the same day. Code:
`lib/geo/measure/`. Tests: `tests/unit/geo_stage_c1.test.mjs` with the independent oracle
`tests/unit/geo/measureOracle.mjs`. No screen and no estimate reads it yet; `roomAreas`, `lib/geometry/measure.ts`,
`lib/bathroomGeometry.ts` and every estimate formula are unchanged (Q11).

## 1. What C1 measures

`measureRoom(input)` where `input` is `{ geo }` (a room in the canonical model) or `{ survey, roomId }` (a migrated
room: its Stage B record). Result:

| Field | Unit | Formula |
|---|---|---|
| `height` | in | the model's height |
| `perimeter` | in | `Σ |b_i − a_i|` over the loop |
| `walls[]` | in | each wall's length, in loop order, with the Stage B sources it came from |
| `grossFloor` | sq in | `½·|Σ (x_i·y_{i+1} − x_{i+1}·y_i)|` over the loop corners (relative to the first corner); niches, cut corners and outlines are loop walls |
| `grossCeiling` | sq in | flat ceiling: `= grossFloor`; a tray ceiling → `unavailable` (Q9) |
| `grossVolume` | cu in | `grossFloor · height` (depends on the ceiling's shape: a tray ceiling → `unavailable`) |
| `later.*` | — | walls gross / net, openings (C2); exposed floor / ceiling, occupied and net air volume, partition surfaces (C3): always `unavailable` with `planned-c2` / `planned-c3`, never 0 or `exact` |

`status` of the room is the worst status of its C1 quantities; `reasons` gathers theirs.

## 2. Statuses and the gate

| Status | Meaning |
|---|---|
| `exact` | correct for the given canonical model within the tolerances of §4 — not a promise that the room was measured correctly on site |
| `provisional` | computable but rests on something unconfirmed; never used automatically in a final estimate |
| `unavailable` | not measurable reliably from the model; `value` is `null` |

Gate, in this order:

1. **Room and record** (`{ survey, roomId }` only): no such room / a repeated room ID → `no-room`; no record →
   `no-record`; an unreadable record → `record-damaged` (all `unavailable`). The record's coverage must be readable
   and consistent, or missing coverage would pass for complete (Codex, C1 round 1): `sources`, `provenance` and
   `coverage` readable; the shape and height entries present; `coverage.complete` agreeing with the sources; a ceiling
   in the old fields listed by a current record. A ceiling in the old fields is never measured as flat, whatever the
   record says.
2. **Record state.** Each condition found is reported; any of them makes every quantity at least `provisional`:
   - `record-edited` — the canonical geometry differs from what the migration produced. The record has no mark of a
     confirmed edit, so an edit is never taken as confirmed (owner, C1);
   - `record-stale` — the old fields (or the floor place) changed after migration: re-migrate or confirm;
   - `record-conflict` — both of the above at once (never hidden);
   - `record-outdated` — migrated by an older migration version.
3. **Canonical validity.** Stage A `validate(geo)`; any error → every quantity `unavailable` (`invalid-geometry`, the
   errors listed). Before Stage A sees it, the geometry's structure is read (walls, openings, partitions as lists of
   readable entries, numbers where numbers belong; holes in lists count as damage): Stage A assumes typed input, and the
   entry points accept unknown data (Codex, C1 round 2). Unreadable → `record-damaged` (record) or `invalid-geometry`.
   Nothing is clipped or repaired (an opening outside its wall stays an error). Then the supported
   range: a height or corner beyond ±12 000" → every quantity `unavailable` (`out-of-range`; Stage A itself accepts any
   positive finite height). As a last guard a computed value that is not finite or beyond ±2⁵³−1 is never returned.
4. **Coverage** — only the dependent quantities:

| What Stage B did not migrate | Affects |
|---|---|
| the shape, a part (niche / cut), the parts list (`shape-incomplete`) | perimeter, wall lengths, floor, ceiling, volume → `provisional` |
| the height (default 96", `height-default`) | height, volume → `provisional` |
| a tray ceiling or an unreadable ceiling (`tray-ceiling`) | ceiling, volume → `unavailable` |
| openings, partitions, fixtures | nothing in C1 |

A room created in the canonical model (`{ geo }`) has no record and is measured from its geometry.

## 2a. C2 — walls and openings (approved 13 December 2026, decisions Q1–Q6 in issue #36)

| Field | Definition |
|---|---|
| `walls[i].gross` | `ℓ_i · H` |
| `walls[i].openings` | `nominal = Σ width·height`; `inWall = Σ |R_o ∩ wall|`; `union = |∪ (R_o ∩ wall)|` — the area deducted; `protrusion = nominal − inWall`, `overlap = inWall − union` |
| `walls[i].byKind` | per kind `{ nominal, union }`; the kinds' unions may add up to more than the wall's union when openings of different kinds touch within Stage A's tolerance — shown as `crossKind`, never shared out between kinds |
| `walls[i].netOfOpenings` | `gross − union`; **not** the exposed wall area (partition contacts are subtracted in C3); never negative (a float result below 0 by ≤ 1e-6 sq in is 0, more is `unavailable`) |
| `walls[i].openingIds` | the openings on the wall, by offset |
| `openings[j]` | `{ id, kind, wallId, width, height, sill, area = width · height }` with its Stage B sources |
| `totals` | `wallsGross`, `openings` (same five fields), `byKind`, `crossKind`, `wallsNetOfOpenings` — sums of the exact per-wall values |

Opening rectangles live in the wall's own plane (along `[offset, offset + width]`, up `[sill, sill + height]`). Stage A
accepts openings touching, overlapping or protruding by up to 1e-6"; C2 deducts the union inside the wall, so nothing
is subtracted twice or outside the wall, and reports both corrections as computed — they grow with the sizes and the
number of openings, so no fixed bound is assumed (40 windows 200" tall overlapping by 0.5e-6" give 3.9e-3 sq in).
Invalid openings are not measured: the whole room is `unavailable` (C1 gate), nothing is clipped.

| Quantity | Status rests on |
|---|---|
| opening area | the C1 gate + its Stage B source (`partial` → provisional, Q3); `width · height` never depends on the room height |
| wall gross | the gate + loop + height (default → provisional, Q5) + a tray ceiling (wall height uncertain → provisional, `tray-wall-height`, Q4) |
| wall openings, byKind, corrections | the gate + its openings (partial) + any opening not placed or an openings list Stage B could not read (`opening-missing`, Q2) + a sill computed from a default height (`sill-from-default-height`) |
| wall net of openings | gross + openings |
| totals | their parts; missing openings never take `exact` from the gross (Q2) |

A wall without openings has openings `0 exact` only when no old opening is missing from the model; otherwise the
known value is `provisional` with the reason. A migrated room whose old record stores no openings list at all
(`undefined` / `null`), an unreadable list, or a list with damaged elements never gives `0 exact`; a canonical room's
own (empty) list is the model's statement and does.

## 3. Units and display

Inches inside, never rounded. Factors are exact definitions: 1 ft = 12 in, 1 sq ft = 144 sq in, 1 cu ft = 1 728 cu in,
1 in = 0.0254 m, 1 sq in = 0.00064516 m², 1 cu in = 0.000016387064 m³. Imperial and metric are both available,
independent of the language (Q7).

Display only (`display.ts`, Q6): lengths to 1/16" (metric 1 mm), areas to 0.1 sq ft (0.01 m²), volumes to 0.1 cu ft
(0.001 m³). Rule: **half away from zero**; a value within 1e-9 of a step from a tie counts as the tie, so a float64
artefact (0.15 stored as 0.1499…) rounds as the decimal it stands for. A total is rounded once from its exact value
(rounded parts may not add up). `unavailable` shows no value.

## 4. Numbers and tolerances

float64 is not exact arithmetic. Results are accepted against the oracle when `|result − exact| ≤ max(abs, 1e-12·|exact|)`
with abs = 1e-9 in (lengths), 1e-6 sq in (areas), 1e-3 cu in (volumes). The oracle computes areas **exactly**
(every float64 is a dyadic rational; BigInt shoelace, cross-checked by a trapezoid sum) and lengths with an independent
BigInt square root at 2⁻²⁰⁰. Inputs are within ±12 000" (Stage A / B limits), so nothing overflows; every result is
JSON-safe.

## 5. Size parser goldens (findings, not fixed)

48 hand-worked strings test `parseLength` (`lib/geometry/units.ts`). Findings reported to the owner (issue #38), parser unchanged:

| # | Input | Expected by hand | Parser |
|---|---|---|---|
| P-1 | `5 1/2'` | 66" | not read (a fraction of a foot) |
| P-2 | `12001`, `1001'` | refused (beyond 12 000") | 12001", 12012" — the limit is applied by the callers (Stage A, the migration), not by the parser |

## 6. Residual risks (owner, 13 December 2026)

Confirmed edits need a confirmation mark in the record (Migration Engine change, not now); a trusted record needs a
server-side check before production (the client fingerprint is not enough); the oracle needs an independent audit
before production; provisional per wall instead of per loop later; consumers must read each quantity's own status, not
the room's overall one; size parser findings in issue #38. Recorded in `ROADMAP.md`.


C2 (owner, 13 December 2026; C1 risks stay): a missing opening makes every wall's openings / net provisional (per wall
later); `netOfOpenings` is not the exposed area (contacts in C3); records without an openings list are provisional
(scale unknown until the dry run on a copy of real data); `crossKind` is shown, never shared out — a calculator must
handle it. Recorded in `ROADMAP.md`.
## 7. Not in C1 / C2

Partitions, exposed floor / ceiling, occupied and net air volume (C3); the comparison
with the legacy formulas (C4); reveals of exterior openings (no wall thickness, Q3); tray ceilings (Q9).
