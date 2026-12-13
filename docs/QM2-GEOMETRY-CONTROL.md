# Geometry audit — control table (21 findings)

Source: the audit of `712a870` (PR #29 comment 7663154890); plans: issue #30 (Stage A), issue #32 (Stage B). Updated at the end of every stage PR.

Status:
- **fixed** — implemented and covered by the tests named;
- **fixed (model)** — the new model removes the cause; what is left belongs to a later stage;
- **planned** — assigned to a stage;
- **accepted** — kept by the owner's decision;
- **open** — not yet assigned.

| ID | Severity | Finding | Stage | Tests | Status (after Stage B) |
|---|---|---|---|---|---|
| C-1 | critical | re-entered outline re-assigns openings to other walls | A | `geo_oracle.test.mjs` (detected in the old engine); `geo_stage_a.test.mjs` §1 "C-1: re-entry (start k, …)", §6 re-entries (random), §2 identity | fixed |
| C-2 | critical | height change moves old doors (partial pinning) | A (model) + B (migration) | `geo_oracle.test.mjs`; Stage A §1 "C-2"; `geo_stage_b.test.mjs` §1 "12 / C-2" (a share becomes inches once; height and wall changes do not move it), §5 (every migrated opening where the sketch draws it) | fixed |
| C-3 | critical | openings anchored to the wall start move when that corner moves | A | `geo_oracle.test.mjs`; §1 "C-3: …", §3 positions, §6 harness (independent oracle after every operation) | fixed |
| H-1 | high | opening type from translated name | A (explicit `kind`) + B (inference with review list) | Stage A §4; Stage B §2 "H-1" (default names in uk / en / pl / es inferred; unknown, mixed, "Arch" drawn as a window → question), §5 kind check against the drawing | fixed |
| H-2 | high | legacy quantity rules are the only formulas | C | — | planned |
| H-3 | high | per-wall areas from length / width | C | — | planned (the model has real walls) |
| H-4 | high | outline dropped silently on a 0.2" mismatch | B (reported) + C | Stage B §2 "H-4" (shape question, rectangle or outline), §5 random mismatched / 3-corner / damaged outlines | fixed for migration (question); measurement in C |
| H-5 | high | `consistent()` ignores openings | A | §4 validity (openings off the wall, overlaps, kinds); harness `ownValidity` | fixed |
| H-6 | high | tests cannot see silent movement | A | independent oracle; harness after every random operation; §7 ten mutants caught; §8 metamorphic | fixed |
| M-1 | medium | partition end rule by bounding box | C | — | planned |
| M-2 | medium | openings before sizes unchecked, later doubtful silently | A + B | Stage A §4; Stage B §2 "M-2", §5 (every old opening is migrated where drawn or listed as left out — never dropped) | fixed |
| M-3 | medium | "converted" rewrites data without confirmation | B | Stage B §3 (ready changes nothing; ok only with the token of that preview; other answers / changed data → token refused) | fixed |
| M-4 | medium | lazy migration inside operations | A + B | `lib/geo` imports no legacy module; Stage B is the explicit path (`migrateRoom`) | fixed (model) — the PR #29 lazy path is retired when the screens move to `lib/geo` (UI integration, separate approval) |
| M-5 | medium | wall edit changes other walls silently | A | §1 "C-3 / M-5: the wall that follows is listed for confirmation" | fixed |
| M-6 | medium | no-op detection by `JSON.stringify` | A | §5 "no change → the same object", token from a key-order-independent text | fixed |
| L-1 | low | float noise in stored strings | A | numbers stored; display via `lib/geometry/units.ts` | fixed (model) |
| L-2 | low | tray ceilings not in ceiling area / volume | C | spec §5 (ceiling layers) | planned |
| L-3 | low | fixtures not fitted | later | spec §5 | open |
| L-4 | low | door swings / corner conflicts not checked | later | — | open |
| L-5 | low | history limit 100 silent | — | — | accepted: the owner asked to reuse `history.ts` unchanged; the caller can see `past.length === limit` |
| L-6 | low | floor layout uses max x for unnormalized outlines | B | Stage B §2 "L-6", §4 (order of migration, rooms after a changed room become stale), §5 floor check on every room | fixed for migration (record holds the floor plan's own place) |

## Codex review of PR #31 (Stage A), round 1 — commit 437cd38

| # | Finding | Class | Verdict | Fix | Test (fails on 437cd38) |
|---|---|---|---|---|---|
| R1-1 | Partition leaving a concave room through corners accepted | critical (wrong geometry) | confirmed | `segmentInside` checks every stretch between boundary cuts (`boundaryCuts`, shared with `clip`) | §9a |
| R1-2 | Lock change on an unmoved wall refused as `unexpected-change` | functional | confirmed | `replaceOutline` lists `lock` changes | §9b |
| R1-3 | Wall ID `"room"` hides the room's height change | critical (silent no-op) | confirmed | `validate` rejects the reserved ID | §9c |
| R1-4 | Niche sill not validated (negative / NaN) | functional (invalid data accepted) | confirmed | `niche-not-a-sill` | §9d |
| R1-5 | Full-height partition shortened silently with the ceiling | critical (silent change) | confirmed | footprint uses effective height; change listed and confirmed (`lowered` / `raised`); oracle fixed the same way | §9e |
| R1-6 | `applyAll` with cancelling steps returns a new object | functional (spurious Undo step) | confirmed | net diff checked; original room returned | §9f |

## Stage B (PR for issue #32) — migration findings recorded during the work

| # | Finding | Handling |
|---|---|---|
| B-1 | The room sketch and 3D view (`RoomSketch.tsx`, `lib/roomGeom.ts`) draw the length × width rectangle even when a drawn outline exists; the floor plan and the areas use the outline (contradiction 13) | outline + niches → shape question; openings mapped physically: the segment the sketch draws must lie on one wall of the chosen shape, else a question |
| B-2 | A part / opening without a wall: putting it on A (survey list) would re-spread the others | it is placed where the sketch would draw it on A, the others keep their drawn places (spec + oracle) |
| B-3 | `count` above 50: the app loops over it (hang risk) and later openings' spread depends on it | never expanded; "one" or "skip"; later openings on that wall without `t` are not guessed (question) |
| B-4 | Niches / cuts that make the rectangle cross itself | room not migrated (`rectangle-self-intersection`), nothing produced; the owner fixes the parts in the current app first |

### Codex review of PR #33, round 1 — commit e55d014

| # | Finding | Class | Verdict | Fix | Test (fails on e55d014) |
|---|---|---|---|---|---|
| B1-1 | Fixtures / tray ceiling added after migration leave the record "current" with old coverage | functional (wrong completeness) | confirmed | `source` also covers `fixtures`, `ceiling` | §7a |
| B1-2 | Outline chosen: parts the sketch does not draw vanish from coverage → "complete" | critical (silent omission) | confirmed | every old part listed when the outline is chosen | §7b |
| B1-3 | A 200 000-corner outline in any room throws in the floor layout (argument spread) | critical (crash) | confirmed | floor layout uses loops; `migrateRoom` / `rollbackRoom` never throw (`damaged-data`) | §7c |
| B1-4 | Generated opening key can equal a saved ID → overlap answers loop forever | critical (hang) | confirmed | keys generated until unused (openings, partitions; oracle the same); overlap loop always progresses | §7d |

### Codex review of PR #33, round 2 — commit 954428f

| # | Finding | Class | Verdict | Fix | Test (fails on 954428f) |
|---|---|---|---|---|---|
| B2-1 | Partition migrated "without-door" / "without-niche" counted as complete | functional (wrong completeness) | confirmed | the omitted feature is listed (`attribute`), room not complete | §8a |
| B2-2 | 200 entries × count 50 = 10 000 openings: repeated all-pairs overlap scans (~45 s) | functional (blocking) | confirmed | limit on expanded openings (300) → `too-many-openings` | §8b |
| B2-3 | An open part question hidden behind `rectangle-self-intersection` | functional (unreachable valid migration) | confirmed | open shape questions are returned before the loop is judged | §8c |

### Codex review of PR #33, round 3 — commit e5bbd1e (last round allowed)

| # | Finding | Class | Verdict | Fix | Test (fails on e5bbd1e) |
|---|---|---|---|---|---|
| B3-1 | An opening and a partition with the same saved ID share one key: idMap overwritten, notes mixed | critical (wrong element identity) | confirmed | one key space for openings and partitions (oracle the same) | §9a |
| B3-2 | A left-out opening loses its old place in the preview | functional (preview incomplete) | confirmed | the preview shows the drawn place of every opening, migrated or not | §9b |
| B3-3 | PR #29-format openings re-read on the chosen shape instead of that engine's own walls | critical (silent move) | confirmed | resolved on the PR #29 walls (its outline when it counted, else the full rectangle), then checked on the chosen walls | §9c |

### Codex review of PR #33 after round 3 — commit fa71d6e; round 4 by the owner's exception

| # | Finding | Class | Verdict | Fix | Test (fails on fa71d6e) |
|---|---|---|---|---|---|
| B4-1 | Unknown part kind read as a niche (the app draws nothing); the oracle had the same mistake | critical (invented geometry) | confirmed | only `add` / `cut` are parts; anything else → `part-undrawn` question, kept, not complete; oracle fixed (rule 5 of `docs/QM2-GEO-ORACLE-AUDIT.md`) | §10a |
| B4-2 | Saved ID `__proto__` lost from `idMap` | critical (mapping lost) | confirmed | own-property writes / reads for every ID-keyed dictionary (`setOwn` / `getOwn`); `constructor`, `prototype`, `toString`, `valueOf`, `hasOwnProperty` tested; JSON round trip | §10b |
| B4-3 | Left-out partition loses its old place in the preview | functional | confirmed | old place of every drawable partition, opening (all drawn copies, the drawn wall even when moved to A) and drawn part kept; every reason shown; checked on all random rooms (`previewCheck`) | §10c |

Independent audit package for the oracle: `docs/QM2-GEO-ORACLE-AUDIT.md` (rule-by-rule mapping to the original code, 13 contradictions + 4 new observations A-1..A-4, assumptions, unsupported formats, unchecked scenarios).

### Codex review of PR #33 after round 4 — commit f7c8501; round 5 by the owner's exception

| # | Finding | Class | Verdict | Fix | Test (fails on f7c8501) |
|---|---|---|---|---|---|
| B5-1 | Count answered `one`: the other drawn copies not listed, room could be `complete` | functional (wrong completeness) | confirmed | every dropped copy listed (`<key>#<n>`; one entry `<key>#<a>-<b>` above the limit); preview shows each copy's old place with its reason | §11 (partial, full, none, above the limit) |

Invariants now checked on every random room (`verify`): every drawn copy of every old opening is migrated or listed; fixtures and tray ceilings are always listed; `complete` is true **exactly** when nothing is listed and the height was stored.

### Round 6 (issue #34 plan v3, D1–D5) — systemic: preview integrity, inventory oracle, confirmation

False passes reproduced first on `d7eedda` with its own checks (`verify`, `previewCheck`): FP-1 (partitions a / b
swapped in `idMap` and preview) → `[]`, `[]`; FP-2 (run x = 0…40 substituted for 70…120) → `[]`. The new three-step
check rejects both and accepts the correct results.

| Item | Finding | Fix | Test (`geo_stage_b.test.mjs`) | Status |
|---|---|---|---|---|
| C1 / FP-1 | coupled swap of identical partitions passes | typed sources with targets; check compares physical attributes per source (label, glass, door, niche…); identical entities allocated by source order (D4) | §2 "FP-1", "C1 identical"; mutants "two sources swapped", "copies swapped" | fixed |
| C2 / P-2 | part `x` shows door `x` | typed refs (`kind/occurrence/copy/sub`), no cross-kind lookup | §2 "C2" | fixed |
| H1 / P-1 / P-3 / P-4 | shared-wall provenance lost; niche shown removed; `n` takes `n:x` walls | directed spans per wall (D1); preview of a part = its spans | §2 "H1" (flush cut / niche at every corner, 3 edges, wraparound, zero-length), §3; mutants "span given to the wrong source", "span dropped" | fixed |
| H2 / FP-2 | wrong clipping run passes | midpoint run, else longest; tie asked; features trimmed / omitted (D2) | §2 "FP-2", "H2 tie", "H2 midpoint / features"; mutant "another clipping run" | fixed |
| H3 / P-9 | per-view partition contract | 2D / 3D rules; float + door, glass + door / niche → questions; old view with thickness, 3D height, drawn-in-3D | §2 "H3" (10 combinations × 3 answer strategies), §3 "P-9" | fixed |
| H4 / P-11 | malformed collections, triangle → rectangle reported complete; fixtures / tiers field-level | `collection` entries `damaged`; shape `partial` when the floor plan's outline is dropped; one entry per fixture / ceiling / tier | §2 "H4" | fixed |
| H5 / P-10 | edited preview accepted with the old token | confirm needs `{token, payload}`: token = recomputed, token = fingerprint(payload), payload = recomputed; `ok` returns the payload | §2 "H5" (preview, record, no payload, moved room); every ready random room confirmed | fixed |
| M1 | oracle domain, rounding | exact values; boundary golden; domain documented (`QM2-GEO-ORACLE-AUDIT.md` §8) | §2 "M1" | fixed |
| M2 | floor layout | `floorStatus` saved / row / damaged; damaged breaks later row places (D3); part of `source`; `floorOk` | §2 "M2" (statuses, insertion before, row after a saved place, stale token, null room, repeated IDs) | fixed |
| M3 / P-5 | key collisions, overlapping summaries, cursor reset | typed copies; `idMap` key `<kind>:<occurrence>`; copies 0…49 + one disjoint summary; spread reset after `t` | §2 "M3" (`d#1`, `x,x,x@1`, 1000 → one, reset, fractional) | fixed |
| L1 | reporting, winding, weak partition checks, uncoupled mutants | coverage report per invariant / disposition / kind; directed comparison; 12 coupled mutants | §2 "L1", §7, §8 | fixed |
| P-6 / P-7 | reasons attached to the wrong subject | typed reasons per source; mutant "reason attached to another subject" | §3 | fixed |
| P-8 | old shape absent | old sketch view and floor-plan view per shape | §3 | fixed |
| I1–I8 | acceptance invariants | checked on every room through the full check (4 585 = 4 477 random ready rooms + 108 golden rooms): walls, provenance (both ways), sources (key, disposition, codes, saved ID, range), relation (one source per canonical object, `idMap`), preview (items, targets, footprints, old geometry), `complete`, floor | §6, §8 | fixed |

Found during round 6 and fixed in the engine and the oracle: a `skip` that removed an overlapping opening or a clamped
part was dropped from the used answers (re-running the stored answers would ask again); partition attribute entries
lacked the saved ID; a non-numeric thickness / unreadable height band showed as text / NaN in the old view (now
`null`: the old view cannot draw it). Owner point 3: the round-5 record format was never stored outside tests, so
`migrator` stays 1.

### Round 7 (owner approval 13 December 2026: B6-2, B6-3 and the testing gaps only)

| Item | Finding | Fix | Test (`geo_stage_b.test.mjs`) | Status |
|---|---|---|---|---|
| B6-2 | PR #29 opening (`wallId` + `at`): old view `place-unreadable` although the saved place is readable | the saved place on that engine's walls (stored outline with its IDs when it counted, else the rectangle) is the old view whether or not the opening survives; an unknown wall shows `no-such-wall` | §2b: door, window (with / without sill), opening, passage-by-name; outline wall with the outline or the rectangle chosen; unknown `wallId`; outline ID on a rectangle room. Random: PR #29 openings in the generator and in the oracle (no longer "golden only") | fixed |
| B6-3 | count `"1e309"` → `range [50, Infinity]`, `null` after JSON, serialized payload refused | a count that is not a finite, safe, plainly written number is `damaged` (`count-damaged`): no copies, no range, no question, never replaced by 0 / null | §2b: `Infinity`, `-Infinity`, `NaN`, `"1e309"`, `"-1e309"`, ±2⁶⁰, `"12345678901234567890"`, `"abc"`, `" 2"`, `"2x"`, `"1e3"`, `true`, `[2]`, `{n:2}`; readable odd counts still asked | fixed |
| gap | no JSON round trip in the tests | every ready random room: payload JSON-safe, equal after a round trip, confirmed with the deserialized payload, `ok` = the reviewed payload; the stored survey read back: `current`, `unchanged`, rollback to the stored original (inputs that are not JSON themselves: their stored JSON form migrated end to end); `incomplete`, `needs-decision`, `invalid` results JSON-safe | §6 | fixed |
| new (found while testing) | a PR #29 opening taller than the room was asked as an overlap by the engine but not expected by the oracle | the oracle now applies the same rule (an opening that does not fit its wall's height) | §6 | fixed |

**Counts (round 6 report vs table).** The table's 4 585 was every room through the full check: 4 477 random ready rooms + 108 golden rooms. Round 7: 5 000 random rooms → 4 460 ready (all confirmed after JSON), 373 incomplete (159 no length, 115 no width, 4 neither, 95 the rectangle crosses itself), 167 refused (99 no room ID, 68 repeated room ID). Of the ready rooms: 463 complete, 2 042 not complete, 1 955 not complete with damaged data; 769 with a damaged count, 150 with a damaged floor place, 1 349 with a PR #29 opening (these overlap). Full check: 4 460 random + 139 golden = 4 599 rooms.

### Round 8 (owner approval 13 December 2026: B7-1…B7-4 and their common causes)

| Item | Finding | Common cause → fix | Test (`geo_stage_b.test.mjs`) | Status |
|---|---|---|---|---|
| B7-1 | outline wall saved as `room`: a PR #29 door on it could only be skipped | canonical IDs were used to find openings saved with **that engine's** IDs → an explicit mapping: per edge the PR #29 ID (`lib/geometry/model.ts` rule) and the raw saved ID; several edges with the saved ID → `opening/<i>/place` (`edge-k`…, skip), never guessed | §2c: `room`, `__proto__`, `constructor`, `toString`, `a b/c#1`, `ключ`, an opening's ID, a partition's ID, `w3`; repeated IDs (edge-0 / edge-1 / skip); fallback `w<k>` collisions | fixed |
| B7-2 | count asked after `wall = skip` | the first stage went on after a skip → nothing more is asked about a skipped element; copies and reason stay listed | §2c: counts "2", 1000, 2.5 with damaged sizes, "1e3" | fixed |
| B7-3 | ±1e308 outline: Infinity / NaN in the payload | only the input was checked for finiteness → coordinates / stored distances within ±12 000" (outline, partition coordinates, doorway / niche numbers, PR #29 `at` / sill, every spread place); out-of-range outline reported (`outline-out-of-range`), never clipped; last guard `numeric-overflow` (must never fire) | §2c matrix (12 000, 12 000.5, −12 000, ±1e308, 2⁶⁰, ±Infinity, NaN per field); the Codex example | fixed |
| B7-4 | partition `h: "40"` + as-drawn → full height | numeric fields read with a stricter rule than the old views → every numeric field audited against RoomSketch / Room3D / roomGeom (table below); ToNumber where the views use arithmetic / comparisons, numbers only where they add (strings concatenate) | §2c matrix (24 fields × 24 values × 2 answer strategies) and direct regressions (h "40", h "1e3", th "6", float "6", count " 2") | fixed |
| found | a clipped partition exactly 6" long passed the run filter (1e-9 tolerance) and was refused by the model's check | the run filter measures the clipped segment exactly as the model does | §6 (stored forms) | fixed |

**Numeric fields (old views → migration).** All values in the matrix: `40, "40", " 2", "1e3", "1e309", "-1e309", "", null, true, false, NaN, ±Infinity, −5, 2.5, 0, 12000, 12000.5, −12000, ±1e308, 2⁶⁰, "abc", [2]`.

| Field | Old views read it as | Migration |
|---|---|---|
| room length / width / height | `parseInches` (text grammar) | `length()`: same grammar, 0 < v ≤ 12 000; else not migrated (length / width) or 96" `damaged` (height) |
| opening w / h | `parseInches(o.w) ‖ 0` | same; no width → asked (skip); no height → height question |
| opening sill | used only when `typeof === "number"`, clamped to the wall | same; a string sill is ignored as by the views (`sill-default`) |
| opening t | used only when `typeof === "number"`, clamped | same; a place beyond ±12 000" is not readable |
| opening count | `count ‖ 1` under ToNumber (`*`, `<`) | same; boolean / list / object / NaN / ±Infinity / NaN-string / beyond 2⁵³ → `count-damaged`; others asked when not a whole 1…50 |
| PR #29 at / sill | numbers (PR #29 engine) | numbers within ±12 000", else not readable |
| part length / depth | `parseInches` | `length()` |
| outline points | numbers | numbers within ±12 000", else `outline-out-of-range` |
| partition x1…y2 | numbers added / averaged (`w.x1 + sx`: strings concatenate) | numbers within ±12 000", else `damaged` |
| partition th | `(th ‖ 4.5) · k` (ToNumber) | ToNumber; 0 < th < 48, else `damaged`; other types `damaged` |
| partition h | `min(H, h > 0 ? h : H)` (ToNumber) | ToNumber; ≤ H kept, else asked (as-drawn = H), other types `damaged` |
| partition float | `float && float > 0`, `wh − float` (ToNumber) | ToNumber; other types `damaged` |
| doorway at / w / h, niche at / w / h / y | added (`at + w`: strings concatenate) | numbers within ±12 000", else the doorway / niche question |
| niche side | `side ‖ 1` | −1 / 1 / missing; other values → niche question |

Outcome per field (both answer strategies) is printed by the test (`numeric fields — …`).

**Counts (round 8 run).** 5 003 random rooms (the last survey completes the 5 000): 4 426 ready (all confirmed after JSON), 399 incomplete (160 no length, 147 no width, 6 both, 86 self-intersection), 178 refused (116 no room ID, 62 repeated). Ready: 418 complete, 2 065 not complete, 1 943 not complete with damaged data; 794 with a damaged count, 174 with a damaged floor place, 1 327 with a PR #29 opening (overlapping groups). Full check: 4 426 random + 159 golden + numeric-matrix rooms.
