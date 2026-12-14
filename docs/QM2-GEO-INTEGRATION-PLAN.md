# QuoteMaister Geometry Engine — master integration plan (for approval)

Owner's request, 14 December 2026, after C4 was approved and merged (PR #56, approved `9153a24`, merge `6a18625`).
**A plan only.** Nothing here is implemented; every step starts only after its own approval. `main`, production, real
data, server APIs and the estimate formulas in use stay unchanged until a step that names them is approved. PR #28 and
PR #29 stay open and unmerged. The ruleset stays inactive until the owner activates it. No test is reduced and CI is
not changed without approval. The engine is not extended without a practical need.

## 0. Where we are

All **11 planned stages** of the Geometry Engine are done: A (canonical model), B (migration), C1, C2, C3a, C3a.1,
C3a.2, C3b.1, C3b.2, C3c, C4 — merged into `v2/geometry-engine`. **100 % of the planned stages is not production-ready**:

- the **three production gates are open**: (G1) unconfirmed height in T ownership; (G2) runtime spatial / double-count
  checks; (G3) the independent audit of the Geometry Core, the Migration Engine, every oracle and the C4 classification
  (including the C3b.2 `Math.max(0, …)`);
- the engine is used by **no screen, calculator or AI prompt** yet;
- it has been run on **synthetic data only**;
- the defects **D1–D18** of the formulas in use are documented (`docs/QM2-GEO-C4-REPORT.md` §1a) and not fixed;
- quantities contractors need daily are missing (§10).

**Mandatory before a commercial launch** (owner, 14 December 2026): one multilingual dimension reader for EN, UK, PL
and ES; one behaviour for F5 / F6 / F7; correct mixed ft-and-inch reading; regression tests of all 22 language checks
of `tests/unit/geo/c4Lang.mjs` plus boundary cases (§11, step D-T).

## Gates: what is needed before which use

| use | G1 T height | G2 runtime checks | G3 independent audit | other conditions |
|---|---|---|---|---|
| **isolated demo** (`/v2` preview, demo data, `demo-site`) | not required — an uncertain T is already `unavailable` and shown as such | **required**: screens create geometries the oracles never saw; a runtime check must refuse a double count or an overlap instead of showing a wrong number | not required (planned in parallel) | feature flag; old numbers stay the default |
| **real data, read only** (dry run of the migration on an isolated copy) | required | required | required | owner's separate permission; no writes; per-room report |
| **real data, written** (migration records saved, engine numbers used in estimates) | required | required | required | ruleset active; rollback tested; status rules (C4 §12) in every consumer; D-fixes that touch money approved |
| **production default** (old formulas retired for drawn rooms) | required | required | required | all of the above, plus a period of shadow mode with no unexplained differences on real rooms |

## Order of work (each line one or more small PRs, Codex at most three rounds each)

| # | step | depends on | size (estimate) |
|---|---|---|---|
| 0 | R — runtime checks (G2) in the engine; owner activates the ruleset | — | M: 1–2 PRs |
| 1 | I1 — C05 Survey: shadow mode in the demo (engine numbers beside the old ones, nothing replaced) | 0 | M: 2 PRs |
| 2 | I2 — C06 Floor Plan on `lib/geo` in the demo; PR #28 / #29 retired by the owner's decision | 1 | L: 3–4 PRs |
| 3 | Q1 — first missing quantities: linear runs (baseboard, casing) | 1 | M: 2 PRs |
| 4 | M1 — material calculators read engine quantities with status (demo) | 1, 3 | M: 2–3 PRs |
| 5 | D-T — one multilingual dimension reader (EN / UK / PL / ES), F5 / F6 / F7 on it (fixes D12–D17) | approval (money formulas) | L: 3 PRs |
| 6 | A1 — AI Estimate contract with statuses (demo) | 4, 5; approval (AI prompts) | M: 2 PRs |
| 7 | I3 — C07 3D reads the engine | 2 | M: 2 PRs |
| 8 | G1 + G3 — T height decision and implementation; independent audit, findings closed | 0 (audit can start now) | L: owner + external |
| 9 | MG — migration dry run on an isolated copy of real data | 8; owner's permission | M |
| 10 | I4 — C08 LiDAR / Apple RoomPlan importer → canonical room | 2, 8 | L: 3–4 PRs |
| 11 | Q2… — further missing quantities by need (§10) | 3 | per quantity |
| 12 | P — real data written, then production default, flag by flag, with rollback | 8, 9 and every step it switches | per surface |

## 1. C05 — Survey

- **State:** the survey (`components/SurveyEditor.tsx`, v2 `app/v2/(owner)/tools/survey`, `lib/v2/survey.ts`) shows F2
  (`roomAreas`); the engine reads a migrated room; no screen calls it.
- **Dependencies:** step 0 (G2); Stage B migration in the demo; the status rules of C4 §12.
- **Changes:** an adapter `lib/v2/geoAreas.ts` (demo only) that migrates a demo room on the fly (never saved) and
  returns engine quantities with status; the survey shows them beside the old numbers in shadow mode, with reasons
  for anything not exact; behind a feature flag, off by default.
- **Acceptance:** with the flag off the screens are byte-identical to today; with it on, every number shows its status;
  `unavailable` never shows 0; four languages and three themes; the C4 comparison run on the demo rooms shows no
  unexplained difference.
- **Blockers:** G2; nothing written to a saved survey.
- **Order / size:** first integration; M.

## 2. C06 — Floor Plan

- **State:** PR #28 (demo room plan) and PR #29 (the first geometry core, `lib/geometry/`) are open; the canonical
  model `lib/geo` superseded PR #29's lazy migration.
- **Dependencies:** I1; the owner's decision to close or rebase PR #28 / #29 (this plan does not merge them).
- **Changes:** the plan editor writes the canonical room through Stage A operations (diff guard, confirmation bound to
  the preview) and reads the engine's measurements; rooms placed on one floor stay separate rooms (survey totals are a
  missing quantity, §10).
- **Acceptance:** every edit is a Stage A operation with undo; no hidden size change (C4 / Stage A guards); the plan
  and the survey show the same numbers; browser checks at phone and desktop width.
- **Blockers:** G2; PR #28 / #29 decision.
- **Order / size:** after I1; L.

## 3. C07 — 3D

- **State:** the 3D view reads the old fields.
- **Dependencies:** I2.
- **Changes:** draw partitions from the engine's resolved pieces (T / L / X trimmed), doorway jambs and head, glass
  apart; unavailable parts drawn as "not measured", never invented.
- **Acceptance:** what is drawn equals the measured pieces; a tray ceiling is shown as not measured.
- **Blockers:** fixtures and tray ceilings are not in the model (§10).
- **Order / size:** after I2; M.

## 4. C08 — LiDAR / Apple RoomPlan

- **State:** scans are uploaded and shown (`api/scan-*`, `TexturedScan`); nothing turns a scan into a canonical room.
- **Dependencies:** I2; G1 and G3 before any real scan is used for money.
- **Changes:** an importer RoomPlan → canonical room (walls with stable IDs, openings, heights); the scan's own
  confidence becomes `provisional` until the owner confirms; re-scan matching uses the documented tolerance and never
  resolves an ambiguous match on its own.
- **Acceptance:** synthetic RoomPlan exports round-trip; a noisy re-scan never moves a confirmed wall silently.
- **Blockers:** real-scan validation needs the owner's permission; non-rectangular heights / sloped ceilings missing.
- **Order / size:** late; L.

## 5. Material calculators

- **State:** recipes take quantities per sq ft / lin ft / each (F8); `paint_room_floor_sqft` uses a fixed 384 / 144
  ratio; nothing reads the engine.
- **Dependencies:** I1; Q1 for linear runs.
- **Changes:** a boundary adapter: sq in ÷ 144 (cu in ÷ 1728); status carried to the line; `provisional` needs the
  owner's confirmation; `unavailable` leaves the line out with its reason and marks the estimate incomplete; `known` /
  `atMost` never a purchase quantity. Recipes, waste and pack rounding stay as they are.
- **Acceptance:** C4's material checks still pass; a purchase never rests on an unconfirmed or incomplete quantity.
- **Blockers:** recipes are owner-reviewed money logic: any change to them needs approval.
- **Order / size:** after Q1; M.

## 6. AI Estimate

- **State:** the AI room plan receives F2's areas as exact (F4); text formulas F5–F7 set quantities from free text.
- **Dependencies:** M1; D-T; approval (AI prompts are not changed without it).
- **Changes:** the prompt receives quantities with status and reasons and is told that unavailable, known and atMost
  are not quantities; its output keeps the status of what it used.
- **Acceptance:** a regression set of rooms (synthetic) with known answers; no quantity invented where the engine said
  unavailable.
- **Blockers:** paid AI calls in tests are not allowed — recorded fixtures only.
- **Order / size:** after M1 and D-T; M.

## 7. Migration and compatibility with existing projects

- **State:** Stage B migrates a room on request, keeps the old fields untouched and the record beside them; only
  generated and demo rooms were migrated.
- **Dependencies:** G1, G3; owner's permission for real data.
- **Changes:** (1) dry run on an isolated copy — per-room outcome (ready / incomplete / questions / refused), no writes;
  (2) then lazy migration per room on the owner's confirmation; old projects without a record keep F1 unchanged.
- **Acceptance:** the dry-run report lists every unusual value (Stage B residual risks); no saved project changes
  until confirmed; rollback = ignore the `geo` field.
- **Blockers:** permission; G1, G3.
- **Order / size:** step 9; M.

## 8. Independent audit (G3)

- **Scope:** the Geometry Core (`lib/geo`), the Migration Engine, every oracle (C1–C3c), the C4 classification and its
  cause registry, the C3b.2 `Math.max(0, …)`; the shared-author risk is the reason it is required.
- **Form:** an auditor who did not write the code; findings tracked in `docs/QM2-GEOMETRY-CONTROL.md`; each confirmed
  finding fixed with a failing test first.
- **Acceptance:** no open finding of high severity; the owner signs off.
- **Order:** can start now, in parallel with step 0.

## 9. Closing the three production gates

| gate | what closes it | before |
|---|---|---|
| G1 — T ownership with an unconfirmed height | owner's rule for the T when a height is assumed; implemented; the dependent surfaces become exact only after confirmation | real data |
| G2 — runtime spatial / double-count checks | every measured room is checked at run time (no overlapping solids, covered ≤ gross, sums equal unions); a failing check makes the quantity unavailable with a reason, never a wrong number | the demo integration |
| G3 — independent audit | §8 | real data |

## 10. Missing quantities, by contractors' practical need

| priority | quantity | used for | note |
|---|---|---|---|
| 1 | linear runs: walls less door widths, around partitions (baseboard / shoe moulding) | almost every job | Q1 |
| 2 | opening perimeters as lengths (casing), tile edges (Schluter), glass edges as lengths | trim, tile, glass | Q1 |
| 3 | shower / tub zone (pan, tiled shower walls, floor outside the pan) — fixtures in the model | bathrooms (core business) | replaces F5's text geometry |
| 4 | niche depth (partition and wall niches) | shower niches | makes niche totals exact |
| 5 | survey totals (several rooms, shared walls) | estimates for a whole job | C06 |
| 6 | wall thickness → reveals of doors and windows | drywall returns, paint | |
| 7 | tray / non-flat ceilings | ceiling paint | |
| 8 | bench or ledge against a wall; equal-height X | tile of benches | approved rules today: unavailable |

Each one only when a screen or calculator needs it; no quantity is added "for completeness".

## 11. Fixing D1–D18 without breaking compatibility

- **D1–D11, D18 (F1 — areas of drawn rooms):** not patched in place. A migrated room uses the engine, where these
  errors do not exist (C4 proved the engine against oracles); a room without a migration record keeps F1 unchanged, so
  saved projects show what they always showed. When a room switches, the screen shows old → new with the reason.
- **D12–D17 (F5 / F6 / F7 — text):** step D-T: one dimension reader for EN / UK / PL / ES (room, height, door, window,
  shower, unit words; mixed ft and inches read per number; several door / window groups; a door without a count = 1);
  F5, F6 and F7 call it, so they cannot differ again. **D15** (F7 and «висота») is closed by the same reader.
  Acceptance: all 22 checks of `c4Lang.mjs` read correctly; new boundary cases (decimal comma, `5' 7 1/2"`, fractions,
  "x" / "×" / "на" / "by" / "por", units after each number); every C4 text case kept.
- **Approval:** these change formulas that set money quantities — each PR needs the owner's approval before merge.

## 12. Safe, stepwise switch with rollback

1. **Shadow:** compute the engine's numbers next to the old ones; show the old ones; log every difference with the C4
   classification (demo first, then a real-data copy).
2. **Opt-in:** the owner turns the engine on for one surface (survey, plan, calculator) — a flag per surface.
3. **Default:** only after a shadow period with no unexplained difference on real rooms and all gates closed.
4. **Rollback:** turning a flag off returns to the old formulas at once; the `geo` record is stored beside the old
   fields and never replaces them, so rollback loses nothing; a rollback drill is part of each switch's acceptance.

## Not in this plan

No new geometry sub-stage; no change of the engine without a practical need; no merge of PR #28 / #29; no change of
`main`, production, real data, server APIs, estimate formulas, AI prompts or CI without the owner's approval.
