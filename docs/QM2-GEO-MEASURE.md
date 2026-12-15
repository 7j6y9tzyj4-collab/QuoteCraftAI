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

## 2b. C3a — partition geometry (approved 13 December 2026, decisions Q1–Q8 in issue #36)

C3a measures where each partition is, not its surfaces (C3b) or room totals (C3c). Code:
`lib/geo/measure/partitions.ts`; gate: `partitionCoverage` in `gate.ts`; output: `RoomMeasurement.partitions`,
`walls[i].contacts`, `partitionsMissing`.

- **Vertical extent.** `top = min(height ?? H, H)`; `bottom = top − float` for a bench slab (`0 < float ≤ top`, finite),
  else 0. Any other float, or a height outside (0, H], makes the partition unmeasurable.
- **Ends.** An end within 1e-6" of a room wall is *on* it; within 1e-6" of a room corner it is *at a corner*
  (unmeasurable: the model does not say which wall it meets); otherwise *free* (square end). The distance to the
  nearest wall is reported for every end.
- **Mitred joint (Q1).** At an end on a wall, each face line `F_σ = E + σ(t/2)·n` (n = left normal of a→b) is
  intersected with the wall line: `s_σ = ((W₀ − F_σ) × d) / (u × d)`. The joint is the chord between the two points,
  of length `t / |sin θ|`, along the wall line itself (an end 1e-6" off the wall still joins the line: no sliver).
  The footprint is `[X(a,+), X(b,+), X(b,−), X(a,−)]`; its area is `t × ℓ` (the mitres cancel). Unmeasurable when
  `θ < 1°` (Q5), when the chord runs past the end of its wall, or when a face is left without length.
- **Containment.** The actual polygon, not the axis, must be inside the room (concave rooms, niches and cuts
  included). Judged by distance: the deepest footprint corner outside the room, or room corner inside the footprint,
  must not exceed 1e-6" (`depth`). The area outside is reported as `penetration` (diagnostic only — an area tolerance
  would let a corner poke through by √tol). Not judged when the joint is unmeasurable.
- **Doorways and niches (Q2, Q7).** A doorway or niche reaching into an oblique joint zone is unmeasurable; a doorway
  in a raised slab (it starts from the floor) is unmeasurable; a doorway starting exactly at an end that meets a wall
  removes its height from that contact (the contact runs from the doorway's head to the top). The niche opening is
  measured in C3b; no depth is ever invented.
- **Contacts.** Per end on a wall: `along` = the chord on that wall (from the wall's start, like opening offsets),
  `up` = the vertical extent; area = chord × height.
- **Wall contacts (Q4).** Per room wall: `nominal` (sum), `union` (never counted twice) and `overlap` of its partition
  contacts, and whether a contact meets an opening. A wall that an unmeasurable partition reaches (an end on it, or its
  square-ended rectangle within 1e-6") has unavailable contacts.
- **Junctions (Q4).** Every pair of measurable partitions is classified in 3D: the footprints overlap (the shared
  region is thicker than 1e-6"), touch (gap ≤ 1e-6") or are apart; the vertical intervals overlap, touch or are apart.
  overlap × overlap = `volume-overlap` (unsupported: the partition becomes unavailable — the model has no joint for two
  solids sharing volume); overlap × touch = `horizontal-contact` (glass on a bench); touch × overlap =
  `vertical-contact` (a T butting against a face); touch × touch = `line-contact`; anything apart = `separated` with
  its gaps. Pairs within 1" are listed; farther ones are not.
- **Statuses.** Footprint area: base + the partition's own coverage. Top, bottom (with float) and contacts of a
  full-height partition also carry the room height and a tray ceiling; contacts carry the loop shape. Touching the
  ceiling under a tray ceiling is unavailable; with a default room height, provisional.
- **Coverage from the record.** Main entry partial, or a part (doorway, niche, glass top, access, shelves) not in the
  model → that partition provisional. Glass with the default thickness → provisional (Q6). Any old partition not in
  the model (skipped, damaged, invalid) or an unreadable list → `partitionsMissing` and every wall's contacts
  provisional. No `walls` field at all → no partitions, 0 exact (Q3: `newRoom` creates rooms without the field; every
  reader uses `walls || []`; `plan-edit` always returns a list; scan import writes no partitions). An empty list is a
  confirmed absence. A plain partition with the default thickness is exact (it is what the app draws).
- **Not in C3a.** Partition surfaces, glass area, reveals, niche surfaces (C3b); exposed wall / floor / ceiling,
  occupied and net air volume (C3c) — all `unavailable` with `planned-c3b` / `planned-c3c`.

## 2c. C3a.1 — junction resolution (approved 13 December 2026, issue #36)

Code: `lib/geo/measure/junctions.ts`; output: `partitions[i].junctions[k].resolution`, `effective`, `hidden`, `caps`.
The stored geometry is never changed; nothing is decided by element order or ID.

- **Classification** of a volume overlap: the axis ends of each partition inside the other's footprint (or within
  1e-6") — exactly one partition → **T** (it is the butting one, the other the main); both → **L**; neither → **X**; a
  third partition in the shared block (thicker than 1e-6") → **multiple**.
- **T (approved rule).** The butting partition is measured to the actual face of the main: each of its face lines is
  cut at the main's near face line (the face toward the butting partition's other end):
  `s_σ = ((Q − base_σ) × u_m) / (u_b × u_m)`. Its trimmed footprint is `effective`; the main keeps its whole footprint,
  so the shared block is counted once: `A_main + A_butting' = area(main ∪ butting)` and, the butting partition's
  height lying within the main's, `V_main + V_butting' = volume(main ∪ butting)`. The main's face loses a strip
  `t_b / |sin φ|` wide (φ between the axes) over the butting partition's height (`hidden.strips`); the butting end has
  no cap (`caps.*.kind = "trimmed"`).
- **T conditions** (otherwise unavailable, reason in brackets): the shared block on the main's straight part
  (`junction-t-main-end`); the butting end's corners inside the main (`junction-t-through`); one end only
  (`junction-t-contained`); φ ≥ 1° (`junction-t-angle`); the butting partition's height within the main's
  (`junction-t-height`); the main not glass (`junction-t-glass`); no doorway / niche of the main over the strip and
  none of the butting partition in its cut-off part or new joint zone (`junction-t-door`); faces with length after the
  cuts (`junction-t-length`).
- **Butting T drawn to the face** (vertical contact, both end corners on the main's face line): the same strip, nothing
  trimmed (`caps.*.kind = "butt"`). A contact along a vertical line hides nothing. Any other contact with length (faces
  side by side, an end against part of a face) is not modelled yet: `hidden.status` unavailable
  (`junction-contact-face`); C3a's numbers for those partitions are unchanged.
- **One end meeting two partitions** (cut at one and flush against another, or cut at two): never chosen — the end is
  unmeasurable (`junction-t-two-mains`), and neither main gets a strip from it (their `hidden` is unavailable).
- **Vertical contact, not the full height.** A snapped T's strip spans the butting partition's own interval (it lies
  within the main's); a flush butt's strip spans only the shared interval (a hanging slab or a low main hides only
  where they meet). Strips on one face that overlap would be subtracted twice: that face's `hidden` is unavailable
  (`junction-strip-overlap`).
- **Doorways at a flush butt** (Codex round 1): a doorway of the butting partition reaching its end leaves only the
  material above its head in contact (the strip starts at the head; a doorway as tall as the contact hides nothing);
  a doorway or niche of the main over the contact, or a niche reaching the butting end, makes that face's `hidden`
  unavailable (`junction-butt-door`).
- **A doorway ending exactly at a snapped-T cut** (Codex round 2): at a square cut only the material above its head
  meets the main (strip and cap from the head up; as tall as the branch → nothing hidden); at an oblique cut, or a
  niche ending there, unavailable (`junction-t-door`).
- **A strip's bounds carry their statuses:** the lower bound from a slab bottom measured down from a full-height top,
  or an upper bound at a full-height top, rests on the room height and tray ceiling, whichever partition sets it.
- **Cut-back hosts:** a partition cut at its own main keeps only the strips that still lie on its trimmed faces; a
  contact on the cut-off part makes both partitions' `hidden` unavailable (`junction-strip-outside`).
- **Doorways and niches never move:** offsets stay measured from the stored `a`; a cut only shortens the effective
  footprint at the joint, and a doorway or niche reaching the cut-off part makes the T unavailable.
- **L and X** (rules approved for Stage C3a.2): classified and unavailable (`junction-l-pending`,
  `junction-x-pending`; an X with equal heights and thicknesses `junction-x-tie`). `resolution.through` names the
  partition that would run through an X under the approved rule (taller, then thicker).
- **Statuses.** `effective.area`: the partition's own footprint statuses, plus its mains' own coverage when trimmed;
  `effective.volume` adds the top / bottom statuses; a strip: both partitions' coverage and, for a full-height butting
  partition, the room height and tray ceiling; `hidden.status`: the worst of its strips, or unavailable for an
  unmodelled contact or an unresolved junction.

## 2d. C3a.2 — L and X junctions (approved 13 December 2026, issue #36)

Code: `lib/geo/measure/junctions.ts` (`mitre`, `crossing`); output: `resolution.kind` `"l"` / `"x"` with `ok`,
`effective.pieces`, `cornerFills` (room level), `caps.kind = "mitre"`, strips. Stored geometry never changed; never by
order, creation time or ID.

- **Ownership of a shared block:** T — the main; L — split along the joint `O–I`; X — the partition running through.
- **L (mitre corner).** Both axis ends inside the other footprint, the axes meeting at a point inside both. The outer
  face of each is the one away from the partner's far end. `O` = outer face lines' crossing, `I` = inner face lines'
  crossing; each partition is cut along `O–I` (general angles and thicknesses — for unequal thicknesses the joint is
  not the bisector). With one end mitred, the cut area is `t · ℓ*` (ℓ* to the axes' crossing). The **corner fill** —
  the outer notch the drawn rectangles leave — lies inside the two cut footprints, is reported once per pair in
  `cornerFills` and never added again to an area, volume, material or floor quantity.
- **L conditions** (else unavailable): angle 1°…179° (`junction-l-angle`); axes meeting inside both
  (`junction-l-corner`); equal vertical intervals (`junction-l-height`), not equal only by an assumed room height
  (`junction-l-uncertain`); no glass (`junction-l-glass`); no doorway / niche reaching the joint (`junction-l-door`);
  the joint short of the far end (`junction-l-length`); judged on its own corner only: both cut footprints convex, the
  corner zone (hull of both drawn ends, `O`, `I`) inside the room — no zone corner outside and no room corner (a notch of a concave room) inside the zone (Codex round 1) — and clear of every third partition as measured, and
  no drawn area left with neither partition — a thin partition meeting a thick one at an angle can fail this
  (`junction-l-fill`). An L whose end also meets another partition is unavailable (`junction-t-two-mains`).
- **X (through).** Neither end inside the other. The partition whose vertical interval contains the other's and is
  larger runs through; equal intervals → the thicker; equal thickness → `junction-x-tie`; partial overlap without
  containment → `junction-x-height`; intervals apart → not an overlap at all (nothing cut). The choice never rests on
  an unconfirmed value: a full-height top from an assumed room height / tray ceiling against a stored height, a slab
  bottom measured from such a top, or a default thickness → `junction-x-uncertain`. Two full-height tops compare equal
  whatever the height. The other partition is cut at both faces of the through one (the C3a.1 cut, once per side) into
  pieces; a strip `t / |sin φ|` × its height is hidden on each face of the through partition.
- **X conditions:** the crossing on the straight parts of both (`junction-x-end`); φ ≥ 1° (`junction-x-angle`); no
  glass (`junction-x-glass`); no doorway / niche of the through partition over a strip, none of the split one at the
  crossing (`junction-x-door`). Several crossings on one partition: cut in axis order; zones overlapping each other or
  reaching an end → `junction-x-zones`; a piece without length → `junction-x-length`.
- **Doorways and niches** keep their stored offsets; each lies within one measured piece.
- **Checks (tests):** besides the sums, the measured polygons never overlap; in a fully resolved room every drawn
  footprint is covered exactly once; nothing lies outside the drawn footprints except the L fills; the measured volumes
  equal the true 3D union of the drawn prisms (each with its own interval) plus fill × height.

## 2e. C3b.1 — vertical faces of partitions (approved 13 December 2026, decisions Q1–Q4 in issue #36; merged PR #48)

Code: `lib/geo/measure/faces.ts` (`partitionFaces`); output: `partitions[].faces` (face `+1` = left of the stored axis
a → b, `−1` = right), `partitions[].niche`, room `partitionFaces` (`scope: "faces"`, `finish` and `glass` apart).
Caps, tops, bottoms, reveals, glass edges, horizontal contacts and the full partition total are C3b.2:
`later.partitionSurfaces` stays `planned-c3b2`, and `partitionFaces` is never the full surface total.

- **Face length from the measured pieces** (C3a.1 trimmed / C3a.2 mitred / split): each piece's face edge, so oblique
  angles, different thicknesses and several X cuts need no formula. `gross = Σ edge × (z1 − z0)`.
- **One union per face** in the face plane (s along the stored axis from `a`, z up): the doorway (both faces, up to
  `min(door height, top)`), the niche opening (its own side) and the hidden strips of that face (C3a.1 / C3a.2).
  `items[]` shows each one's nominal area and the part inside the face; `overlap = Σ in-face − union` is shown;
  `net = gross − union`. Nothing is subtracted twice.
- **Invalid openings:** a doorway / niche taller than the partition is refused by validation (never measured); one
  outside every measured stretch of the face by more than 1e-6" is reported (`face-opening-outside`, that face's
  union / overlap / net unavailable) and never clipped silently. Within 1e-6" is numeric tolerance.
- **Niches:** the opening `width × height` is a quantity; the inner surfaces (back, sides, sill, head) are
  unavailable (`niche-depth-unknown`): the model stores no depth, none is assumed.
- **Contacts the model does not resolve (Q2):** a face lying along a room wall (`partition-wall-face`) or touching
  another partition's measured outline along its length (`face-contact-unmodelled`; a partner whose junction was
  resolved — T, butt, L, X, or a doorway taking the whole contact — is not a contact; partitions apart in height do not
  touch; collinearity is tested over the overlapping stretch only, so nearly parallel faces of different lengths are
  found from both sides — Codex round 1) makes only that face's union / overlap / net unavailable —
  its gross and the other face stay as they are. A partition whose own geometry failed still stands there: its drawn
  rectangle (square ends, full room height) touching a face makes that face unavailable. Safety net: a side-by-side
  contact C3a found (`junction-contact-face`) that no face locates keeps both faces' subtraction unavailable.
- **Glass (Q3):** glass faces are flagged and summed apart (`partitionFaces.glass`), never in `finish`; a default glass
  thickness keeps them provisional; glass edges are C3b.2.
- **Statuses:** a face's gross rests on the effective footprint and, for a full-height or hanging partition, on the
  room height / tray; union / overlap / net add the strips' own statuses, unknown hidden contacts of the partition
  (both faces), the face's own contact and outside flag. Migration coverage (lost glass doors, parts not migrated) is
  never a confirmed absence: those partitions' faces and the room sums are provisional.
- **Checks (tests):** independent face oracle (Euclidean edge lengths of the oracle's pieces, inclusion–exclusion
  unions in exact rationals, its own contact test), hand goldens, boundaries, ≥ 5000 random rooms, migrated rooms,
  order / ID independence, JSON round trip, frozen input, mutants.

## 2f. C3b.2 — ends, tops, bottoms, reveals, glass edges, totals (approved 13 December 2026, Q1–Q4 in issue #36; merged PR #50)

Code: `lib/geo/measure/surfaces.ts` (`surfaceNumbers`); output: `partitions[].surfaces` (`ends.a / ends.b`, `top`,
`bottom`, `jambs`, `head`, `cuts`, `glassEdges`, `finish`, `glass`, `numbers`) and room `partitionSurfaces`
(`finish`, `glass`). `later.partitionSurfaces` is gone (measured). C3b.1 rules unchanged, except where Q1 and the
partner rule below make a face unavailable.

- **Ends:** the measured piece's actual end edge × interval (oblique ends: the edge length, never t). A room wall, a
  main's face (snapped T), a butt contact (its real interval — the part above / below the main stays exposed) and the
  doorway's actual cut through the edge are subtracted as one union in the end plane. An L joint is internal (no
  surface), an X cut end is hidden on the through partition (`cuts`, 0).
- **Top / bottom:** top only below the ceiling, bottom only above the floor. The doorway footprint comes off the bottom
  always and off the top only when the doorway reaches it (req. 2). Horizontal contacts: the material actually present
  on both sides after both doorway cuts, as one union (req. 1) — e.g. a bench with a doorway gap under a resting wall
  loses its gap and the contact once each, and the wall's bottom stays exposed over the gap. A doorway in a raised
  partition is refused by C3a; a failed partition resting on a surface makes it unavailable.
- **Reveals:** a jamb at a doorway side only where the piece extends beyond it by more than 1e-6" (a doorway within
  1e-6" of an end reaches it: no jamb, the end cut); the jamb is the piece's chord there. A head only when material is
  above the doorway (Q3: a full-height doorway at an end has the real jamb, no end, no head; never both jamb and end).
- **Glass:** ends, top and bottom of a glass partition are `glassEdges`; glass totals apart from finish.
- **Totals (Q4):** per partition `finish` (or `glass`) = faces net + ends + top + bottom + jambs + head (+ X cuts, 0).
  `total` is unavailable while any required part is unknown (niche insides, a tray top, an unresolved contact);
  `known` is the sum of the measurable parts, provisional with `known-incomplete` — never a total, never for purchasing
  or a final estimate (req. 7); `unknown` lists part and reasons. Room sums the same way.
- **Statuses:** Q1 — a T whose comparison rests on an assumed room height (one side's top / slab bottom assumed, the
  other's stored) → `junction-t-uncertain` on every dependent surface of both partitions (the snapped branch's faces,
  ends and top / bottom, the main's strip face, a butt branch's end, and every total built on them); pre-production
  check 1 stays open. Q2 — a top that exists only because a stored height is below an assumed room height:
  provisional. A full-height partition under a tray ceiling: top unavailable. A surface hidden by, or touched by, a
  partition with no measured outline (its other junctions failed): `junction-partner-unresolved`. An unresolved hidden
  contact not located on a face makes the ends unavailable too. A horizontal contact resting on a slab bottom measured
  down from an assumed room height (or such a slab over this footprint) is never exact (Codex round 1). A niche
  reaching an end, the top, the bottom, a jamb or the head opens into it by its unknown depth: that surface is
  unavailable (`niche-depth-unknown`, Codex round 1) — and so is the surface of a partition resting on (or carrying) a
  niche that reaches their contact where the niche's stretch meets this footprint (Codex rounds 2 and 3).
- **Boundary identity (req. 4, 5, 9):** per partition `B_solid − removed + added = after = exposed + hidden(floor,
  ceiling, wall, partition)`; internal L / T / X contacts are hidden by a partition, never exposed. Niche insides are
  outside `after` (unknown) — the full physical boundary is never claimed verified with a niche.
- **Checks (tests):** an independent 3D oracle (solids minus doorway boxes, every boundary face, coverage by floor,
  ceiling, walls, other solids' faces and interiors — including partitions without a measured outline — in exact
  rationals), hand goldens, boundaries, ≥ 5000 random rooms, migrated rooms, order / ID independence, JSON round trip,
  frozen input, mutants.

## 2g. C3c — exposed floor, ceiling and walls, occupied and net air volume (approved 14 December 2026, Q1–Q4 in issue #36; merged PR #54)

Code: `lib/geo/measure/room.ts`; output: room `exposed` (`floor`, `ceiling`, `walls[]`, `wallsTotal`), `volume`
(`gross`, `occupied.finish / glass`, `netAir.total / atMost`) and `partitions[].volume`. `later` is gone: every
quantity once planned is measured. Built only on C1–C3b.2 results; their formulas are unchanged.

- **Floor:** gross floor minus ONE union of the material standing on the floor — the measured pieces without the
  doorway slab (the floor shows through a doorway). Finish and glass covered areas are reported apart (Q2: glass covers
  like any partition).
- **Ceiling:** gross ceiling minus ONE union of the material reaching the ceiling (the doorway slab only for a doorway
  as tall as the partition). Tray ceiling: unavailable (C1), no known part.
- **Walls:** per wall, ONE union in its plane of the openings (C2), the partitions' end contacts (C3a, the doorway cut
  included) and the stretches where a partition face lies along the wall (Q3: geometry the model has — exact only when
  that face's own gross is, i.e. a reliable outline and height; the face itself stays unavailable per C3b.1). Reveals of
  doors and windows in the room walls are **not included** (Q4): the model stores no wall thickness.
- **Occupied volume:** per partition Σ piece area × interval − the doorway box; a niche (no depth) makes it unavailable.
  Totals `finish` / `glass`: `total` (unavailable while any is unknown), `known` (provisional, `known-incomplete`) and
  `unknown`.
- **Net air volume (Q1):** room volume − occupied. Unavailable while any occupied volume is unknown; beside it `atMost`
  = room volume − the known occupied volume, provisional with `upper-bound` — never the volume.
- **Statuses:** the gross quantities' own; missing partitions; each covering partition's footprint status; an uncertain
  T's trimmed branch (`junction-t-uncertain`); a stored height against an assumed room height (`touchesCeiling`); a
  slab whose bottom is measured from an assumed height (the floor provisional — it may or may not touch); a partition
  with no measured outline reaching the surface (`junction-partner-unresolved`); a niche reaching the floor, the ceiling
  or facing a wall (`niche-depth-unknown`). Unknown is never 0.
- **No clamping:** a result below 0 by more than 1e-6 is `out-of-range` (unavailable); within 1e-6 it is float rounding.
- **Checks (tests):** an independent room oracle (sums of touching material with the pairwise overlap volume of all
  solids asserted 0, walls covered by every solid face on their line, net air by horizontal slices — exact rationals),
  hand goldens, boundaries, ≥ 5000 seeded random rooms with wall openings, migrated rooms, order / ID independence,
  JSON round trip, frozen input, mutants.

## 2h. G2-1 — runtime validation: V1, V2, V3, V8 and the crash guard (owner, 14 December 2026; plan `docs/QM2-GEO-G2-PLAN.md`)

Every `measureRoom` result passes `lib/geo/measure/runtime.ts` before it is returned; the checks read the finished
measurement only and share no helper with the measuring code.

- **V1** every quantity is a finite number or `null`. **V2** `unavailable` ⇔ no value (never 0); `exact` has no reasons;
  `provisional` / `unavailable` always have one; a total never carries `known-incomplete` / `upper-bound`; a total with
  unknown parts is `unavailable`; a known subtotal with unknown parts is never `exact`; `atMost` says it is an upper bound
  and never stands beside an available net air.
- **V3** no length, area or volume below zero. Within the absolute tolerance of its unit (1e-9 in, 1e-6 sq in, 1e-3 cu in;
  never a relative tolerance near zero) a value is rounding: shown as 0, the raw value kept in `checks.rounded`, its
  status never raised. Beyond it: a failure. V3 also checks the intermediate numbers the C3b.2 `Math.max(0, …)` clamps
  would hide — a face's gross − union, an end's gross − (hidden + door cut), a top's or bottom's gross − removed. The
  formulas themselves are unchanged (owner: no change without approval; the clamps stay on the G3 audit list).
- **V8** a declared dependency table (`dependencies()`), covering every quantity with `LEAVES` (a test fails on any
  quantity that is neither): a dependent is never better than any input — not `exact` on a `provisional` input, never a
  number on an `unavailable` one.
- **Failure:** the failing quantity and every direct or transitive dependent become `unavailable` with `runtime-check`
  and the invariant named; independent quantities stay. A failure in the base geometry (height, perimeter, floor, a wall
  length) makes the whole room unavailable. An exception is caught at the room boundary: every quantity `unavailable`
  with `runtime-error`; `measureRoom` never throws; other rooms are unaffected. `checks` = { passed, failed, rounded,
  scope }.
- **C4:** `runtime-check` / `runtime-error` are failures (a possible engine defect), never `unsupported-geometry`; a
  quantity correctly `unavailable` by an approved rule is not a runtime failure.
- **Tests** (`tests/unit/geo_g2_runtime.test.mjs`): 0 false alarms on 7 663 generated and scenario rooms; fault injection
  for each invariant, single and combined; transitive propagation; scope; crash safety; JSON round trip; frozen inputs;
  15 validator mutants, each caught. Timing of the validation alone is reported (the budget is G2-3's acceptance).
  V4 / V5 (double count, unions) are G2-2; V6 / V7 (spatial, volumes) and the performance budget G2-3. **G2 is not
  closed** until all three and the owner's acceptance.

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
C3a (owner, 13 December 2026, approved and merged — PR #42; C1 and C2 risks stay): a T junction drawn to the other partition's axis is a volume
overlap and makes both partitions unavailable — a joint rule for C3b/C3c is the owner's decision; a contact meeting an
opening is flagged, not resolved (C3c); the oracle shares its author with the engine (independent audit before
production). Recorded in `ROADMAP.md`.

C3a.1 (owner, 13 December 2026, approved and merged — PR #44): L and X stay unavailable until Stage C3a.2; contacts
with length other than a flush butt (faces side by side) leave `hidden` unavailable; a butting partition taller than
a snapped main (stepped end) stays unavailable; doorways / niches at a joint as listed in §2c are unavailable, and a
doorway ending within 1e-6" of a cut counts as ending at it; the shared-block test uses the axis end points, so an end
within 1e-6" of a footprint counts as inside; oracle and engine share an author. Recorded in `ROADMAP.md`.

C3a.2 (owner, 13 December 2026, approved and merged — PR #46): stepped L (different heights) and side-by-side contacts stay
unavailable / hidden-unavailable (wanted before launch, no stage opened); X ties wait for an explicit owner choice (a
model change); C3a.1's T height condition still compares an assumed room height with a stored one (the strip is
provisional then, but the T is resolved) — consistent treatment with `junction-*-uncertain` is open; a thin
partition meeting a thick one at an angle is often `junction-l-fill`. Recorded in `ROADMAP.md`.

**Mandatory before production (owner, 13 December 2026):** (1) an assumed room height must not decide who owns a
shared block in a T (as it already cannot in L and X); (2) the spatial-coverage and 3D-union checks must run at
runtime, failing closed to `unavailable`; (3) an independent audit of the geometry core and the oracles (including the C3b.1 face oracle).

C3b.1 (owner, 13 December 2026, approved and merged — PR #48, approved `d77c9fa`, merge `a912fc6`; Codex clean in round 2): faces touching a room wall or another partition along their length stay
unavailable on that face (the contact rule is C3b.2 / C3c); niche insides need a depth field; an opening outside a
measured stretch is reported, not resolved; the face totals are faces only — never present them as the full partition
surface (C3b.2); the face oracle shares its author with the engine — **an independent audit of all oracles (C3a, C3a.1,
C3a.2, C3b.1) and the geometry core is mandatory before production**. Recorded in `ROADMAP.md`.

C3b.2 (owner, 14 December 2026, approved and merged — PR #50, approved `e186e4f`, merge `7cb0aa3`; Codex clean after round 3, 4 findings fixed): Q1 uses the conservative rule (pre-production check 1 open); niche insides
unknown (totals unavailable, `known` only); unresolved partners and contacts make surfaces unavailable rather than
guessed; the 3D surface oracle shares its author with the engine — part of the mandatory independent audit.

C3c (owner, 14 December 2026, approved and merged — PR #54, approved `2713b45`, merge `1bc9b2f`; Codex clean in round 1): wall opening reveals not measured (no wall thickness); niche volumes and insides
unknown (totals unavailable, `known` / `atMost` only); a partition with no measured outline makes the floor, ceiling
or wall it reaches unavailable; the room oracle shares its author with the engine — part of the mandatory independent
audit. The C3b.2 helpers keep their approved `Math.max(0, …)` on exposed surfaces (unchanged formulas); C3c itself never
clamps.

## 7. Not in Stage C

Reveals of exterior openings (no wall thickness, Q3); tray ceilings (Q9). The comparison with the formulas in use is Stage C4:
`docs/QM2-GEO-C4-REPORT.md` (tests and the report only; no measurement or formula changed).
