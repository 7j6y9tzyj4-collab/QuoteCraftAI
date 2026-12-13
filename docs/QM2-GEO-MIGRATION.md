# Geometry Engine v2 — Stage B: migration of old rooms

Owner approval: issue #32 and the four decisions, 12 December 2026. Code: `lib/geo/migrate/`. Tests:
`tests/unit/geo_stage_b.test.mjs` with the independent oracle `tests/unit/geo/sketchOracle.mjs` and the generator
`tests/unit/geo/legacyGen.mjs`. No screen calls this yet (UI integration needs a separate approval).

## 1. What it guarantees

- **The original is never changed.** The old fields stay as they are; the result is stored beside them in `room.geo`.
  Removing `geo` gives back exactly the original room (`rollbackRoom`).
- **The current app keeps reading the old fields.** `room.geo` is an optional type field in `lib/survey.ts`; nothing
  in the current app reads or writes it.
- **No hidden change.** Every element is placed exactly where the current app draws it today, or the difference is a
  question with explicit options, or the room is not migrated. The migration never picks an option.
- **Pure and deterministic.** Same room, same floor place, same answers → the same record, byte for byte. The caller
  passes the time.

## 2. API

| Call | Result |
|---|---|
| `migrateRoom(survey, roomId, { decisions?, confirm?, now? })` | `incomplete` (reasons), `needs-decision` (questions), `ready` (preview, record, token), `ok` (survey with `geo`; only with the token of exactly that preview and a time), `unchanged` (record current: the same survey object), `invalid` (refused: `stale-confirmation`, `edited-after-migration`, `damaged-record`, `ambiguous-room`, `no-such-room`, `no-time`) |
| `rollbackRoom(survey, roomId)` | `ok` (the original room), `unchanged` (no record), `invalid` (`edited-after-migration`, `damaged-record`) |
| `surveyStatus(survey)` | per room: `none`, `current`, `stale`, `outdated`, `edited`, `damaged` |
| `readRoom(room, decisions)` | the reading itself (used by `migrateRoom`) |

Questions come in stages: the shape and the niches / cut corners first (they decide the walls), then doors, windows
and partitions on those walls. An answer is used only for a question that is asked, with an option that is offered;
only used answers are stored.

## 3. The record (`room.geo`)

| Field | |
|---|---|
| `geoVersion` | Stage A model version (2) |
| `migrator` | migration rules version (1). A different version → `outdated`: a new preview, never rewritten silently |
| `source` | fingerprint of the old geometry fields (`length, width, height, outline, locks, openings, walls, parts, floorPos`), the items not in the model yet that decide `coverage` (`fixtures, ceiling`) **and the room's place on the floor plan**. Any change → `stale` |
| `produced` | fingerprint of `geo` as produced. If `geo` is edited later, the record is `edited`: it is never re-migrated or rolled back (that work would be lost) |
| `shape` | `rectangle` or `outline` |
| `geo` | the canonical room (room frame, as drawn) |
| `floor` | the room's place on the floor plan: the saved `floorPos`, or the floor plan's row place |
| `decisions` | the owner's answers that were used |
| `idMap` | old element key → canonical IDs (an opening with count 2 → `o`, `o#1`) |
| `coverage` | `complete`, `notMigrated` (everything left out, every unsupported item, with the reason), `inferred` (every value read by a rule rather than stored) |
| `migratedAt` | given by the caller |

**`complete`** is true only when nothing was left out, nothing unsupported is present (fixtures, tray ceiling,
partition attributes not in the model), and the height was stored. A room that is not complete must not be treated
as ready for calculations (Stage C).

**Token**: fingerprint of the record (without the time) and of the record it replaces. Other answers, other old data
or another floor place give another token; a token from another preview is refused.

## 4. Reading rules

Reference: the current drawing code — `components/RoomSketch.tsx` and `lib/roomGeom.ts` (rectangle, niches / cut
corners, doors and windows), `components/FloorDraft.tsx` (floor plan) — and `docs/QM2-GEOMETRY-COMPAT.md`.

| Old data | Migration | Question (options) |
|---|---|---|
| no / unusable length or width, too many elements | not migrated (`incomplete`) | — |
| height missing / unusable | 96" as the app shows it; room not complete | — |
| no outline | the rectangle with its niches / cut corners, as the sketch draws it | — |
| outline matching length × width, no niches / cuts | the outline, as stored (no shifting) | — |
| outline matching, with niches / cuts (contradiction 13) | outline chosen → every old niche / cut (drawn or not) listed as left out | `room:shape` (rectangle, outline) |
| outline not matching (H-4), 3 corners, or not a valid loop | — | `room:shape` (rectangle, outline — only when valid) |
| outline wall IDs | saved IDs when valid and unique, else `w0…`; listed | — |
| saved locks the outline does not keep exactly (contradiction 10) | dropped, listed | — |
| part without a wall, list place ≠ A / AB (contradiction 2) | — | `part:<id>:wall` (sketch, survey, skip) |
| part not drawn: unknown kind (only `add` / `cut` are drawn), no size, no such wall / corner, second cut on a corner (contradiction 5) | kept in the old fields; room not complete | `part:<id>:undrawn` (skip) |
| part drawn smaller than stored (contradiction 6) | — | `part:<id>:size` (as-drawn, skip) |
| niches / cuts making the rectangle cross itself | not migrated (`rectangle-self-intersection`) — only after every open part question is answered | — |
| opening without a wall, list place ≠ A (contradiction 1) | — | `opening:<key>:wall` (sketch, wall-A, skip). wall-A: where the sketch would draw it on A; the others keep their places |
| count 2…50 (integer) | that many openings where the sketch draws them | — |
| count 0, negative, fractional, non-number, above 50 (contradiction 8) | never expanded above 50; with `one`, every other drawn copy is listed (`<key>#<n>`, one entry above 50), room not complete | `opening:<key>:count` (drawn, one, skip — as drawn allows) |
| place / spread | the sketch's rule (`t` × (wall − width), or equal gaps), once, in inches (C-2, contradiction 12) | — |
| the drawn segment not on exactly one wall of the shape (cut corner, niche mouth, off the outline — contradiction 3) | — | `opening:<key>:place` (skip) |
| no width | — | `opening:<key>:width` (skip) |
| drawn height band ≠ stored height / sill; door taller than the room (contradiction 9) | — | `opening:<key>:height` (as-drawn, skip) |
| window without a sill | 12" under the ceiling (the 3D rule), listed | — |
| kind (H-1): a default name in uk / en / pl / es that agrees with how the app draws it | inferred, listed | — |
| kind: unknown name, two kinds, a door with a sill, a word the app draws the other way ("Arch") | — | `opening:<key>:kind` (door, window, passage) |
| overlapping openings, or invalid on its wall (contradiction 4) | — | `opening:<key>:overlap` (skip) |
| partition invalid in Stage A: outside the floor, door longer than it, taller than the room (contradiction 7) | — | `partition:<key>:fit` (fit — when a fitted version exists, skip) |
| partition with damaged coordinates / thickness / height / doorway / niche / float | without-door / without-niche: the feature is listed, room not complete | `partition:<key>:<topic>` (skip; without-door / without-niche where possible) |
| partition without a thickness | 4.5" as the sketch draws it, listed | — |
| partition glass above, access hatch, niche shelves; fixtures; tray ceiling | kept in the old fields, listed in `notMigrated`; room not complete | — |
| repeated element IDs | each element kept, later ones get a new key / ID, listed | — |
| repeated room IDs | refused (`ambiguous-room`) | — |

Dictionaries keyed by saved IDs (`idMap`, answers) are written and read as own properties only: an ID such as
`__proto__` or `constructor` is just a key. The preview shows the old place (as drawn today) of every opening,
partition and drawn part — migrated or left out — with every reason.

Keys: an old element's key is its saved ID; a missing ID gives `opening-<i>` / `partition-<i>` / `part-<i>`, a
repeated one `<id>@<i>` (with `'` added until unused; parts: `part-<i>`). Generated keys never collide with saved IDs; openings and partitions share one key space. Canonical wall IDs of the rectangle: `A`, `B`, `C`, `D` (pieces `A~2` …),
niche walls `<part>:l`, `<part>:b`, `<part>:r`, cut walls `<part>:1`, `<part>:2`.

## 5. Floor plan

A room's floor place is the floor plan's own: the saved `floorPos`, or the next place in the row, 36" after the widest
point of the rooms before it. It is part of `source`, so a change to an earlier room makes later row-placed rooms
`stale`. Migrating rooms in any order gives the same records (the old fields are never changed).

## 6. Limits

count 50 per opening, 200 openings (300 after counts), 500 outline corners, 50 niches / cuts, 200 partitions, 12 000" per size. Above
them the room (or that count) is not expanded or migrated; a damaged record cannot hang the app.

## 7. Not in Stage B

Stage C (validated measurements), any screen, retiring the PR #29 lazy migration (M-4, at UI integration), fixtures
(L-3), door swing / corner conflicts (L-4), tray ceilings in the model (L-2). PR #29-format openings (`wallId` +
`at`) are resolved on that engine's own walls (its outline when it counted there, else the full rectangle) and then
checked against the chosen walls, though that format never reached production.
