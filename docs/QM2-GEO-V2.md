# QuoteMaister Geometry Engine v2 — canonical model (Stage A specification)

Approved by the owner on 12 December 2026 (issue #30, with additional requirements). Code: `lib/geo/`. Tests:
`tests/unit/geo_oracle.test.mjs`, `tests/unit/geo_stage_a.test.mjs`, independent oracle `tests/unit/geo/oracle.mjs`.
Stage A only: no migration of old data (Stage B), no quantities (Stage C), no screen uses it yet.

## 1. Frames and units

- **Room frame**: every corner, opening and partition of a room, in inches (unrounded numbers), y down. It is never
  shifted or renormalized by an operation.
- **Floor frame**: where the room sits on the floor plan (the survey's `room.floorPos`), outside the model. A room point
  on the floor is `toFloor(p, floorPos)` (`lib/geo/walls.ts`). Stage A operations never change `floorPos`.
- Tolerance for "same point": 1e-6". Rounding only for display (`lib/geometry/units.ts`, reused unchanged).

## 2. Model (`lib/geo/types.ts`)

| Element | Fields | Rules |
|---|---|---|
| `RoomGeo` | `version: 2`, `height`, `walls`, `openings`, `partitions` | stored under a new field (`room.geo`, Stage B); old fields never written by Stage A |
| `Wall` | `id`, `a`, `b`, `lock?: "H" \| "V"` | closed loop `walls[i].b = walls[i+1].a`; ID stable, never positional; niche bays and cut corners that change the floor are walls of the loop |
| `Opening` | `id`, `kind: door \| window \| passage`, `wallId`, `offset`, `width`, `height`, `sill`, `swing?`, `hinge?`, `label?` | `kind` explicit, never read from `label` or any translated name; on its wall between 0 and the wall's length; doors / passages have `sill = 0`; `sill + height ≤ room height`; no overlap with another opening of the same wall along it **and** in height |
| `Partition` | `id`, `a`, `b`, `thickness`, `height?`, `door?`, `niche?`, `glass?`, `float?`, `label?` | inside the loop (may run along a wall); doorway / recess within its length and height; not taller than the room |

IDs are unique across walls, openings and partitions (and "room" is reserved for the room itself).

## 3. Operations (`lib/geo/ops.ts`)

| Operation | Asked (no confirmation) | Proposals (confirmation) |
|---|---|---|
| `setWallLength(wallId, length, anchor)` | that wall | walls that follow through H / V locks; openings / partitions that must move |
| `moveCorner(wallId, to)` | the two walls at that corner | as above |
| `setBox(length?, width?)` — rectangles; the left and top walls stay | the four walls | openings carried by a moved wall, or left past a shortened wall |
| `replaceOutline(points, locks?)` | walls kept, reversed or resized; new walls | split, merged, ambiguous or removed walls; openings re-bound or removed with their wall; partitions clipped / removed |
| `setHeight(h)` | the room height | windows lowered; openings / partitions shortened |
| `add / updateOpening`, `add / updatePartition` | the element | — |
| `removeOpening`, `removePartition` | — | the removal |

**Wall identity** (`lib/geo/match.ts`), deterministic, independent of the start corner and direction:
- **same** — the same two corners in either direction (**reversed**); the ID is kept.
- **resized** — one old and one new wall on the same line overlapping, nothing else involved; the ID is kept.
- **split** — one old wall, several new walls. No piece inherits the ID: which piece "is" the old wall is ambiguous and
  is not decided automatically.
- **merged** — several old walls, one new wall: a new ID.
- **ambiguous** — several old and several new walls: new IDs.
- **removed** — no new wall on its line.

One old ID is never given to two new walls. Split, merged, ambiguous and removed are shown for confirmation.

**Physical positions.** After the walls change, an opening keeps its place only if its exact world segment still lies
on its wall (same ID). Then only its offset number changes. A projection onto a moved wall is a **move**: listed and
confirmed. An opening on a vanished wall is re-bound only to a new wall that holds its exact segment; otherwise its
removal is proposed. Partitions keep their coordinates; a partition that leaves the room is clipped (≥ 6" left) or its
removal is proposed.

## 4. The one change detector and confirmation (`lib/geo/check.ts`, `apply`)

`diff(before, after)` compares footprints of every element, in the room frame:
- walls: corners, lock;
- openings: unordered world segment, sill, top, kind, swing, hinge, label, wall ID;
- partitions: segment, thickness, height, doorway / recess world positions and sizes, glass, float, label;
- the room: height.

`apply` refuses any result that contains a difference it did not list (`unexpected-change`). Results that need
confirmation are previews with a **token** bound to the room as it was and to the operation. Confirming applies
exactly the preview. A token for an older state or another operation is refused (`stale-confirmation`). A refusal
changes neither the room nor the history. Nothing changed → the very same object (no Undo step). Undo / Redo:
`lib/geometry/history.ts`, reused unchanged.

## 5. Future features the model leaves room for (not built in Stage A)

- **Height niches (wall recesses).** Not every niche changes the floor: a shower niche or a recessed shelf is a recess in
  a wall at a height. The model will add a wall feature like an opening — `{id, kind: "recess", wallId, offset, width,
  height, sill, depth}` — on outer walls, as partitions already have `niche`. Floor-changing bays stay outline geometry.
  Overlap with openings is checked the same way (along the wall and in height).
- **Multi-level and tray ceilings.** A ceiling list: `{id, outline (room-frame polygon), height}` layers above the main
  height (tray / coffered / dropped soffits), and a sloped ceiling as a plane `{a, b, heightA, heightB}` per region.
  Wall heights, opening limits and volumes will read the ceiling at the point instead of one `height`.
- **Wall thickness and outer walls**, **fixtures and furniture** (a footprint on the floor and an optional wall
  binding), **multiple levels** (a level ID per room) — all addable without changing the identity, frames or diff
  rules above.

## 6. Out of scope for Stage A

Old-data migration (Stage B), quantities and estimates (Stage C), screens, server APIs, real data.
