# Geometry audit — control table (21 findings)

Source: the audit of `712a870` (PR #29 comment 7663154890); plan: issue #30. Updated at the end of every stage PR.

Status:
- **fixed** — implemented and covered by the tests named;
- **fixed (model)** — the new model removes the cause; what is left belongs to a later stage;
- **planned** — assigned to a stage;
- **accepted** — kept by the owner's decision;
- **open** — not yet assigned.

| ID | Severity | Finding | Stage | Tests | Status (after Stage A) |
|---|---|---|---|---|---|
| C-1 | critical | re-entered outline re-assigns openings to other walls | A | `geo_oracle.test.mjs` (detected in the old engine); `geo_stage_a.test.mjs` §1 "C-1: re-entry (start k, …)", §6 re-entries (random), §2 identity | fixed |
| C-2 | critical | height change moves old doors (partial pinning) | A (model) + B (migration) | `geo_oracle.test.mjs`; §1 "C-2: …" | fixed (model) — old spreads are read once by the Stage B migration |
| C-3 | critical | openings anchored to the wall start move when that corner moves | A | `geo_oracle.test.mjs`; §1 "C-3: …", §3 positions, §6 harness (independent oracle after every operation) | fixed |
| H-1 | high | opening type from translated name | A (explicit `kind`) + B (inference with review list) | §4 "the label … changes nothing about the kind", "the kind must be one of …" | fixed (model) — inference for old data in Stage B |
| H-2 | high | legacy quantity rules are the only formulas | C | — | planned |
| H-3 | high | per-wall areas from length / width | C | — | planned (the model has real walls) |
| H-4 | high | outline dropped silently on a 0.2" mismatch | B (reported) + C | — | planned (the model has no length / width to disagree with) |
| H-5 | high | `consistent()` ignores openings | A | §4 validity (openings off the wall, overlaps, kinds); harness `ownValidity` | fixed |
| H-6 | high | tests cannot see silent movement | A | independent oracle; harness after every random operation; §7 ten mutants caught; §8 metamorphic | fixed |
| M-1 | medium | partition end rule by bounding box | C | — | planned |
| M-2 | medium | openings before sizes unchecked, later doubtful silently | A + B | §4 "a wall that does not exist is refused" (an opening always belongs to an existing wall) | fixed (model) |
| M-3 | medium | "converted" rewrites data without confirmation | B | — | planned |
| M-4 | medium | lazy migration inside operations | A + B | `lib/geo` imports no legacy module (isolation test) | fixed (model) — the PR #29 operations are retired in Stage B |
| M-5 | medium | wall edit changes other walls silently | A | §1 "C-3 / M-5: the wall that follows is listed for confirmation" | fixed |
| M-6 | medium | no-op detection by `JSON.stringify` | A | §5 "no change → the same object", token from a key-order-independent text | fixed |
| L-1 | low | float noise in stored strings | A | numbers stored; display via `lib/geometry/units.ts` | fixed (model) |
| L-2 | low | tray ceilings not in ceiling area / volume | C | spec §5 (ceiling layers) | planned |
| L-3 | low | fixtures not fitted | later | spec §5 | open |
| L-4 | low | door swings / corner conflicts not checked | later | — | open |
| L-5 | low | history limit 100 silent | — | — | accepted: the owner asked to reuse `history.ts` unchanged; the caller can see `past.length === limit` |
| L-6 | low | floor layout uses max x for unnormalized outlines | B | — | planned (floor layout moves to the model in Stage B) |

## Codex review of PR #31 (Stage A), round 1 — commit 437cd38

| # | Finding | Class | Verdict | Fix | Test (fails on 437cd38) |
|---|---|---|---|---|---|
| R1-1 | Partition leaving a concave room through corners accepted | critical (wrong geometry) | confirmed | `segmentInside` checks every stretch between boundary cuts (`boundaryCuts`, shared with `clip`) | §9a |
| R1-2 | Lock change on an unmoved wall refused as `unexpected-change` | functional | confirmed | `replaceOutline` lists `lock` changes | §9b |
| R1-3 | Wall ID `"room"` hides the room's height change | critical (silent no-op) | confirmed | `validate` rejects the reserved ID | §9c |
| R1-4 | Niche sill not validated (negative / NaN) | functional (invalid data accepted) | confirmed | `niche-not-a-sill` | §9d |
| R1-5 | Full-height partition shortened silently with the ceiling | critical (silent change) | confirmed | footprint uses effective height; change listed and confirmed (`lowered` / `raised`); oracle fixed the same way | §9e |
| R1-6 | `applyAll` with cancelling steps returns a new object | functional (spurious Undo step) | confirmed | net diff checked; original room returned | §9f |
