# Production gate G2 — runtime validation of the Geometry Engine (plan for approval)

Owner, 14 December 2026: G2 is closed **before any integration into the isolated demo**. **A plan only** — nothing is
implemented until the owner approves it. Each pull request below gets CI 5 / 5 and an independent Codex review (at
most three rounds) and is merged only on the owner's command. Estimates are **preliminary**.

## Why G2

The oracles (C1–C3c) prove the engine on generated rooms. Screens will produce rooms nobody generated: half-finished
drawings, a wall dragged through a partition, a scan with noise. G2 is the engine checking **its own result at run
time, on every measurement**, so that a wrong number is never shown: when a check fails, the affected quantity becomes
`unavailable` with the reason. **A runtime failure never breaks the screen and never shows a wrong quantity.**

## What G2 checks (owner's list)

| # | invariant | how it is checked at run time | tolerance (docs §4) |
|---|---|---|---|
| V1 | **finite numbers** | every quantity's value is a finite number or `null`; no `NaN`, `Infinity` | — |
| V2 | **status contract** | `unavailable` ⇔ value `null` (never 0); `exact` has no reasons; `provisional` / `unavailable` always have a reason; a `known` subtotal or `atMost` is never placed in a total | — |
| V3 | **no invalid negatives** | lengths, areas, volumes ≥ 0; a value in (−tol, 0) is rounding and shown as 0 with the rounding recorded; below −tol → `unavailable` (`runtime-negative`); never `Math.max(0, …)` hiding it | 1e-9 in, 1e-6 sq in, 1e-3 cu in |
| V4 | **no double count** | covered ≤ gross per surface; union ≤ nominal; exposed = gross − covered; each partition's faces: net = gross − ∪(doorway, niche, hidden strips); finish total = Σ partition finish totals; exposed walls total = Σ walls | as V3 |
| V5 | **sums equal the union of the regions** | openings on a wall and contacts on a wall: the union is recomputed by an independent exact sweep over the rectangles (a second code path, not the engine's) and must equal the engine's union; floor / ceiling covered = area of the union of the footprints (exact for axis-aligned footprints; for oblique ones the bounds max(footprint) ≤ covered ≤ Σ footprints and covered ≤ room area) | as V3 |
| V6 | **spatial correctness** | every opening inside its wall (offset ≥ 0, offset + width ≤ wall length, sill + height ≤ wall height); every partition piece inside the room outline; partitions meet only where a resolved junction says so; contacts lie within the wall they touch | as V3 |
| V7 | **no overlapping volumes** | pairwise, the solids of the resolved partition pieces (glass included) intersect only on shared boundaries: the intersection volume of two pieces ≤ tol; occupied volume ≤ gross volume; a partition's volume ≤ footprint × its height | 1e-3 cu in |
| V8 | **`unavailable` propagates** | a declared dependency table (e.g. wall exposed ← wall gross, openings union, contacts; finish total ← every partition finish; net air ← gross volume, occupied): if any input is `unavailable`, every dependent must be `unavailable` too — never a number built on a missing part | — |

## What happens when a check fails

1. The failing quantity, and every quantity that depends on it (V8 table), becomes `unavailable` with the code
   `runtime-check` and a text naming the invariant (for example "V4: covered 1 250 sq in > gross 1 200 sq in on wall B").
2. The rest of the room's quantities are kept if they do not depend on it.
3. An exception inside the measurement is caught at the room boundary: every quantity of that room becomes
   `unavailable` (`runtime-error`), the screen shows "not measured — please report", and other rooms are unaffected.
   `measureRoom` never throws to a screen.
4. The result carries a `checks` summary (`passed`, `failed: [{ invariant, quantity, detail }]`) for tests and for a
   later diagnostic view; nothing is sent over the network (no telemetry in the demo).

## Changes (all in `lib/geo/measure`, the engine)

- `runtime.ts` (new): the checks V1–V8, the independent rectangle-union sweep, the dependency table, the failure rules.
- `quantity.ts`: two codes, `runtime-check` and `runtime-error` — in C4 a failure (a possible engine defect), never `unsupported-geometry` (owner, G2 req. 6).
- `index.ts`: `measureRoom` runs the checks last and wraps the measurement in the room-boundary guard.
- No change to the formulas already proven by C1–C3c; G2 adds checks only.

## Tests

- **No false alarms:** every random room of the C1–C3c suites and all 9 451 C4 rooms pass every check (0 failures).
- **Fault injection per invariant:** a test hook corrupts one internal result (a `NaN`, a negative, a doubled opening,
  an overlapping piece, a missing dependency) — each must be caught and turned into `unavailable` with the right code;
  the untouched quantities stay as they were.
- **Mutants:** removing any one check must fail at least one test.
- **Crash safety:** a thrown error inside the measurement → the room unavailable, no exception escapes.
- **Performance budget:** a typical room adds < 5 ms, the worst generated room < 50 ms (measured in the test; the CI
  unit job time is reported, not changed).
- All existing suites unchanged and passing.

## Pull requests (preliminary)

| PR | content | size |
|---|---|---|
| G2-1 | framework, V1 finite, V2 status contract, V3 negatives, V8 propagation, crash guard, codes | ~3 days |
| G2-2 | V4 double count, V5 union by an independent sweep | ~3 days |
| G2-3 | V6 spatial, V7 volumes, performance budget, docs (`QM2-GEO-MEASURE.md`, ROADMAP), C4 re-run | ~3 days |

Total about 1–1.5 weeks with reviews (preliminary). G3 (the independent audit) runs in parallel; its package includes
G2 once merged.

## Acceptance (G2 closed)

- V1–V8 implemented; each has fault-injection tests and a mutant that is caught;
- 0 false alarms on every generated and scenario room;
- no `measureRoom` call can throw; a failure is always a reasoned `unavailable`, never a wrong number;
- performance within budget; CI 5 / 5; Codex clean; the owner approves.

## Questions for the owner

1. **Rounding below zero:** treat a value in (−tol, 0) as 0 and record it (proposed), or make it `unavailable` too?
2. **Scope of a failure:** only the failing quantity and its dependents (proposed), or the whole room?
3. **Oblique footprints (V5):** accept bounds for oblique partitions now (proposed) and the exact union later if a
   screen needs it?

Nothing of this is implemented. `main`, production, real data, server APIs, AI prompts, estimate formulas and CI
stay unchanged.
