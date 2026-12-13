# Geometry Engine v2 — Stage B: migration of old rooms

Owner approval: issue #32 and its four decisions (12 December 2026); round 6 follows plan v3 in issue #34 and the
decisions D1–D5 (13 December 2026). Code: `lib/geo/migrate/`. Tests: `tests/unit/geo_stage_b.test.mjs` with the
independent inventory oracle `tests/unit/geo/inventoryOracle.mjs` and the generator `tests/unit/geo/legacyGen.mjs`.
No screen calls this yet (UI integration needs a separate approval).

## 1. What it guarantees

- **The original is never changed.** The old fields stay as they are; the result is stored beside them in `room.geo`.
  Removing `geo` gives back exactly the original room (`rollbackRoom`).
- **The current app keeps reading the old fields.** `room.geo` is an optional type field in `lib/survey.ts`; nothing
  in the current app reads or writes it.
- **No hidden change.** Every element is placed exactly where the current app draws it today, or the difference is a
  question with explicit options, or the room is not migrated. The migration never picks an option.
- **Every source is accounted for.** Every old occurrence, every copy of a counted opening and every subfeature
  (a partition's doorway / niche / attribute, a tray-ceiling tier, a fixture) has exactly one entry with a disposition
  and typed reasons; every canonical object belongs to exactly one source; every piece of every wall names the source
  it came from.
- **Pure and deterministic.** Same room, same floor place, same answers → the same record, byte for byte. The caller
  passes the time.

## 2. API

| Call | Result |
|---|---|
| `migrateRoom(survey, roomId, { decisions?, confirm?, now? })` | `incomplete` (reasons), `needs-decision` (questions), `ready` (`record`, `preview`, `token`), `ok` (survey with `geo`, the confirmed record and preview), `unchanged` (record current: the same survey object), `invalid` (`stale-confirmation`, `edited-after-migration`, `damaged-record`, `ambiguous-room`, `no-such-room`, `no-time`) |
| `rollbackRoom(survey, roomId)` | `ok` (the original room), `unchanged` (no record), `invalid` (`edited-after-migration`, `damaged-record`) |
| `surveyStatus(survey)` | `rooms`: per room `status` (`none`, `current`, `stale`, `outdated`, `edited`, `damaged`) and `floor` (`saved`, `row`, `damaged`); `floorOk` |
| `readRoom(room, decisions)` | the reading itself (used by `migrateRoom`) |

**Confirmation (H5).** `confirm` is `{ token, payload: { record, preview } }`: the token *and* the exact record and
preview the owner reviewed. It is accepted only when the token is the one of the recomputed result, the token is also
the fingerprint of the submitted payload, and the submitted payload equals the recomputed one. An edited preview or
record with the old token, a token without its payload, or a changed room / floor place is `stale-confirmation`.
`ok` returns exactly the confirmed payload (plus `migratedAt`).

After a `skip` nothing more is asked about that element (B7-2). Questions come in a fixed order — the shape first (with the outline the parts are not read), then the parts, then
openings, then partitions — and an element's `skip` ends the questions after it for that element. An answer is used
only for a question that is asked, with an option that is offered; only used answers are stored. A `skip` that
removed an overlapping opening or a clamped part stays among the used answers.

## 3. The record (`room.geo`)

| Field | |
|---|---|
| `geoVersion` | Stage A model version (2) |
| `migrator` | migration rules version (1). The round-5 format was never stored outside tests, so the version stays 1 (owner point 3). A different version → `outdated` |
| `keyFormat` | 1: `idMap` keys are `<kind>:<occurrence>` |
| `source` | fingerprint of the old geometry fields, the unsupported items, the floor place **and the floor status**. Any change → `stale` |
| `produced` | fingerprint of `geo` as produced; a later edit makes the record `edited` (never re-migrated or rolled back) |
| `shape` | `rectangle` or `outline` |
| `geo` | the canonical room (room frame, as drawn) |
| `floor`, `floorStatus` | the room's place on the floor plan and how it was found (§5) |
| `decisions` | the owner's answers that were used |
| `sources` | one entry per source: `ref` (`{kind, occurrence, copy?, sub?}`), `savedId`, `disposition`, `reasons` (`{code, text}`), `targets` (canonical walls / openings / partitions), `range` for a summary |
| `provenance` | per canonical wall, its directed spans `{ref, from, to}` covering it exactly once, in order |
| `idMap` | `opening:<i>` / `partition:<i>` / `part:<i>` → canonical IDs, in copy order |
| `coverage` | `complete` and counts per disposition |
| `migratedAt` | given by the caller |

**Dispositions** (most severe wins): `migrated` < `adjusted` (documented, lossless transformation: a default thickness,
a kind from the name, a default sill, glass type read as a panel; a new ID alone stays `migrated`) < `partial` (kept with a loss: clamped,
capped, clipped, trimmed, an outline dropped, a float dropped) < `summarized` (copies 50…N−1 in one disjoint range) <
`unsupported` (kept in the old fields, not in the model) < `skipped` (left out) < `damaged` (unreadable). The code →
disposition table is `CODES` in `lib/geo/migrate/sources.ts`; the oracle keeps its own copy.

**`complete`** is true only when every source is `migrated` or `adjusted`. A damaged floor place does not affect it
(owner point 1): the room's geometry can be complete while the plan is not (`floorOk` false).

**Numbers (B7-3).** Every coordinate and stored distance is read only within ±12 000" (`MAX_LENGTH`, the documented size limit), so nothing derived can overflow; a place beyond it is not readable (`place-unreadable`). As a last guard a payload holding a non-finite number, a number beyond ±2⁵³−1 or a hole is never offered (`incomplete: numeric-overflow`); the tests require that this guard never fires.

**JSON.** Every result (`ready`, `ok`, `incomplete`, `needs-decision`, `invalid`) holds only values JSON carries unchanged: no non-finite numbers, no holes. The preview and record survive `JSON.stringify` / `JSON.parse` and the deserialized payload confirms.

**Copies (M3, owner point 4).** A counted opening has copies `0…min(N,50)−1`; above 50, copy 50 is one summary with
`range [50, N−1]`. No gap, no overlap, no copy counted twice.

## 4. Reading rules

Reference: the current drawing code — `components/RoomSketch.tsx` / `lib/roomGeom.ts` (rectangle, parts, openings,
partitions in 2D), `components/Room3D.tsx` (heights, partitions in 3D), `components/FloorDraft.tsx` (floor plan) —
and `docs/QM2-GEOMETRY-COMPAT.md`. Question IDs: `room/shape`, `part/<i>/{wall,undrawn,size}`,
`opening/<i>/{wall,count,place,width,height,kind,overlap}`, `partition/<i>/{height,float,short,door,niche,fit,invalid}`.

| Old data | Migration | Question (options) |
|---|---|---|
| no / unusable length or width, too many elements | not migrated (`incomplete`) | — |
| a collection that is not a list | its contents are not read; `collection` entry `damaged` (H4) | — |
| height missing / unusable | 96" as the app shows it; `damaged` | — |
| outline corner beyond ±12 000" | not usable (`outline-out-of-range`, shape `damaged`); never clipped (B7-3) | `room/shape` (rectangle) |
| outline matching, ≥4 corners, valid, no parts | the outline as stored (`outline-used`) | — |
| outline with parts, not matching, 3 corners or invalid | outline → every part `skipped` (`part-outline-chosen`); rectangle → shape `partial` when the floor plan draws that outline (`outline-dropped`), else `outline-unused` | `room/shape` (rectangle, outline — only when valid) |
| part without a wall, list place ≠ A / AB | — | `part/<i>/wall` (sketch, survey, skip) |
| part: unknown kind / not an object | `unsupported` / `damaged`, no question | — |
| part: no size | `damaged` | — |
| part: no such wall / corner, second cut on a corner | — | `part/<i>/undrawn` (skip) |
| part drawn smaller than stored | — | `part/<i>/size` (as-drawn → `partial`, skip) |
| opening without a wall, list place ≠ A | — | `opening/<i>/wall` (sketch, wall-A, skip) |
| count the views cannot read one way: a boolean / list / object, `NaN`, `±Infinity`, or a string the views read as NaN / ±Infinity / beyond ±2⁵³−1 (`"abc"`, `"2x"`, `"1e309"`) | `damaged` (`count-damaged`): one entry, no copies, no range, no question; never replaced by 0 or null (B6-3, B7-4) | — |
| count readable but not a whole 1…50 (`0`, `""`, `-1`, `2.5`, `"2"`, `" 2"`, `"1e3"`, `1000`: read with ToNumber, as the sketch does) | — | `opening/<i>/count` (drawn, one, skip — as drawn allows); copies as in §3 |
| PR #29 format (`wallId` + `at`) | placed on that engine's walls — the stored outline (saved IDs, else `w<k>`) when it had 4+ corners matching the size, else the rectangle A–D — whatever shape is chosen now, found by **that engine's** wall IDs (a saved `room` included; B7-1); the old view is that saved place (B6-2); taller than the room → asked like an overlap; `at` / sill beyond ±12 000" → not readable | `opening/<i>/place` (skip) for an unknown wall; (`edge-k`…, skip) when several walls carry the saved ID |
| drawn segment not on exactly one wall | — | `opening/<i>/place` (skip) |
| no width / no height band | `damaged` | `opening/<i>/width` / `/height` (skip) |
| drawn height band ≠ stored height / sill | — | `opening/<i>/height` (as-drawn → `partial`, skip) |
| kind not clear from the name | — | `opening/<i>/kind` (door, window, passage) |
| overlapping openings, or one that does not fit its wall's height | — | `opening/<i>/overlap` (skip), repeated until none is left |
| partition (2D: `th‖4.5`, glass hides the doorway, niche inset with `side‖1`, float dashed; 3D: glass draws only the slab, float hides the doorway, height `min(H, h>0?h:H)`, nothing under 1") | per view as listed below | — |
| partition: coordinates not numbers within ±12 000" (the views add strings as text), thickness / height / float of a type other than number or string | `damaged` | — |
| partition thickness, height, float as numeric strings (`"6"`, `"40"`, `" 40"`, `"1e3"`) | read with ToNumber, exactly as both views compute them (`(th‖4.5)·k`, `min(H, h>0?h:H)`, `wh − float`) (B7-4) | — |
| partition doorway / niche numbers | numbers within ±12 000" (the views add them: strings would be concatenated) | as below |
| partition taller than the room / unusable height | — | `partition/<i>/height` (as-drawn → capped, skip) |
| float above the partition / unusable float | — | `partition/<i>/float` (as-drawn / without-float, skip) |
| shorter than 6" | — | `partition/<i>/short` (skip) |
| doorway damaged, under glass, clamped / capped, or with a float | — | `partition/<i>/door` (keep-door / as-drawn / without-door, skip) |
| niche damaged / outside, or under glass | — | `partition/<i>/niche` (keep-niche / without-niche, skip) |
| partition not wholly inside the room (H2, D2) | the run containing the midpoint, else the longest usable run; a tie is asked; a doorway / niche is trimmed in place or omitted, never moved | `partition/<i>/fit` (fit or run-k, skip) |
| glass above, access hatch, niche shelves; fixtures; ceiling and each tier | `unsupported` (kept in the old fields) | — |
| repeated / reserved saved IDs | the element gets a new ID (`id-renamed`) | — |
| repeated room IDs | refused (`ambiguous-room`) | — |

Canonical IDs: every valid saved ID used exactly once among openings and partitions (and not the room's or a wall's)
is reserved for its element; others get `op<i>`, `op<i>.<c>`, `pt<i>` (with `~k` until unused). Identical elements are
allocated in source order (D4). Wall IDs of the rectangle: `A`…`D` (further pieces `A~2`…), part walls `p<i>.<l|b|r|1|2>`.
Dictionaries keyed by saved IDs are own properties only (`__proto__`, `constructor` are just keys).

**Preview.** One item per source with its disposition, reasons, old geometry (shape: sketch and floor-plan views;
part: its own drawn points; opening: segment and height band, or why it is not drawn; partition: segment, 2D thickness,
3D height and whether 3D draws it) and its new view: for the shape and parts, the exact spans of walls they own; for
the others, the footprints of their targets. A left-out element stays visible in the old view with its reason.

## 5. Floor plan

A room's place is the floor plan's own: the saved `floorPos` (`saved`), or the next place in the row after the
rooms before it (`row`). A `floorPos` that is present but unreadable, or an unreadable room, places the room in the row
with status `damaged`, and every later row-placed room is `damaged` too (D3). The status is part of `source`; `floorOk`
is false while any room is `damaged`. Migrating rooms in any order gives the same records.

## 6. Limits

count 50 per opening, 200 openings (300 after counts), 500 outline corners, 50 niches / cuts, 200 partitions, 12 000" per size.

## 7. Residual risks (owner, 13 December 2026)

Before production: a dry run on an isolated copy of real data (separate permission); an independent test of the size
parser; a second independent reading of the oracle (written in the same rounds as the engine); a review list of
unusual numeric formats found in real data (`" 2"`, `"1e3"`, `"0x10"`). Recorded in `ROADMAP.md`.

## 8. Not in Stage B

Stage C (validated measurements), any screen, retiring the PR #29 lazy migration (M-4), fixtures in the model (L-3),
door swing / corner conflicts (L-4), tray ceilings in the model (L-2), LiDAR, plumbing elements and door swing
(ROADMAP).
