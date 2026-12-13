# Geometry Engine — compatibility audit with the current app (PR #29, 12 December 2026)

What the current app does with room geometry (`lib/survey.ts` `roomAreas`, `components/RoomSketch.tsx`,
`lib/roomGeom.ts` / `components/Room3D.tsx`, `components/SurveyEditor.tsx`, `components/FloorDraft.tsx` /
`lib/floorGeo.ts`, `components/RoomDraw.tsx`), and what the engine (`lib/geometry/`) does. Rule from the owner:
keep compatibility, but do not copy wrong behaviour just to stay compatible — record the contradictions.

## Read the same way (compatible)

| Topic | Current app | Engine |
|---|---|---|
| Length text | `parseInches`: fractions, ft / in, decimal comma; rounded to 1/10 000" | same grammar (`parseLength`), exact; `parseInches` = that value rounded as before |
| Area formulas | `roomAreas` | moved unchanged into `measureRoom`; `roomAreas` = it rounded as before (identical on 3 000 random rooms) |
| Drawn outline | counts only with 4+ corners and a box matching length × width within 0.2" | same (`outlineCounts`); new outlines need 4+ corners |
| Niches / cuts on a drawn room | ignored by the area once the outline counts | same; new ones are refused ("draw it in the outline") |
| Element without a saved wall | sketch and 3D: by place in the list — openings and niches A, B, C, D in turn, cuts AB, BC, CD, DA; niche position "end" | same (`openingWall`, `partWall`); removing an element pins the walls of the ones after it, so none moves |
| Cut corner size | sketch: at most the wall less 1" (first cut per corner) | same, and a too-large cut is shortened with confirmation |
| Niche length | sketch: at most the free part of its wall (between cut corners) | same, shortened with confirmation |
| Opening places | sketch: an opening with `t` starts at t × (wall − width); the rest spread with equal gaps; 3D: doors from the floor, windows at `sill` or 12" under the ceiling | old openings are read with exactly these rules (`readOpenings`). New and edited ones use the new model: `wallId` + `at` (inches from the wall's start) + `w`, `h`, `sill`; `wall` and `t` are kept in step so the current app draws them in the same place |
| Old openings that cannot be read without doubt | — | marked for the owner's check (no single wall on that side, off the real wall, overlapping, taller than the room); never moved, narrowed or removed for that; opening a project changes nothing. When an edit would shift old openings (a change of size or shape, or an edit on their wall) they are first written down at the place they are drawn; a counted one becomes one record per opening (confirmed) |
| Floor plan | rooms without a place in a row, 36" apart; missing length 120" | same (`floor.layout`), a known length is kept while the width is empty |
| Room height default | `newRoom`: 96" | unchanged (the engine does not create rooms) |
| Data | saved as is | unchanged until a real edit; then only the edited fields, plus IDs for old data |

## Contradictions inside the current app (recorded, not copied)

| # | Contradiction | Engine |
|---|---|---|
| 1 | Doors / windows without a wall: the sketch and 3D put them by list place (A, B, C, D), but the survey dropdown, the survey summary, `roomAreas.wallsByWall` and the scan view assume wall **A** | reads by the drawing (what the owner sees on the plan). `roomAreas.wallsByWall` is kept as it is (the per-wall numbers go to the AI estimate; changing them needs the owner's approval) — to unify in PR B |
| 2 | Niches / cuts without a wall: same split (sketch by list place, survey dropdown A / AB) | reads by the drawing; same note |
| 3 | The sketch places doors along the full wall, into a cut corner | doors and windows use only the wall left between cut corners |
| 4 | Doors / windows may overlap or exceed their wall; `roomAreas` then subtracts every one in full (double subtraction) | refused on adding / editing (overlap checked along the wall and in height); old ones are marked for the owner's check, not changed |
| 12 | An opening's place is a share of the wall (`t`), so a longer or shorter wall moves every door; a window's height follows the ceiling | the new model keeps a place in inches from the wall's start; a wall too short for an opening slides or narrows it only with confirmation |
| 5 | A second cut on the same corner: drawn once, subtracted twice | a new second cut is refused; old ones are measured as before until edited |
| 6 | Niche longer than its free wall / cut larger than its walls: drawn clamped, measured in full | fitted (shortened, confirmed) so the drawing and the area agree |
| 7 | Partitions in a cut corner, outside a drawn outline, doors longer than their partition | checked against the real floor and fitted (confirmed) |
| 8 | Opening count 0, negative or fractional: `Number(count) || 1` keeps a negative count, which adds wall area | new openings are one record each; old odd counts are marked for the owner's check (`roomAreas` keeps counting them as before until fixed) |
| 9 | Door taller than the room: subtracted in full | refused; lowering the ceiling lowers a window or shortens an opening that was fine — confirmed; an old one already too tall is marked for checking |
| 10 | Floor plan locks: FloorDraft treats walls within 0.5" of the axis as locked | only truly horizontal / vertical walls are locked; a stored lock the outline does not keep is not a constraint |
| 11 | `wallsByWall` on a drawn room uses length / width, not the outline's walls | kept in `roomAreas` (legacy); the engine's walls have their real lengths |

## Not covered by the engine yet (backlog, no data is lost)

- Fixtures (`room.fixtures`: wall + place + size) are kept and keep their IDs, but are not fitted to a resized wall.
- Tray ceilings (`room.ceiling`) move with the outline but are not part of the ceiling area (as today: ceiling = floor).
- Wall elevations, tile layout, 45° walls in the area per wall — the data the engine keeps (wall IDs, sides, lengths,
  openings) is what they will read.

## Undo / Redo and saving

The current tools each keep their own undo. The engine keeps one history of whole survey snapshots: an edit that
changes nothing adds no step, and undo / redo restore every room, element, ID and floor place exactly (tested on
random surveys). Nothing is written to storage by the engine; the screens save as they do today.
