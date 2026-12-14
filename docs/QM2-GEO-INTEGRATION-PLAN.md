# QuoteMaister Geometry Engine — master integration plan (for approval)

Owner's request, 14 December 2026, after C4 was approved and merged (PR #56, approved `9153a24`, merge `6a18625`);
revised with the owner's 15 points of the same day.

**This plan is not a permission to implement.** Approving the plan approves the direction and the order only; **every
step below starts only after its own separate approval**, is a small pull request (or a few), passes CI 5 / 5 and an
independent Codex review (at most three rounds), and is merged only on the owner's command naming the pull request
and the SHA. `main`, production, real data, server APIs, AI prompts, the estimate formulas in use and CI stay unchanged
until a step that names them is approved. PR #28 and PR #29 stay open: not merged, not closed. The ruleset stays
inactive until the owner activates it. No test is reduced. The engine is not extended without a practical need.
**All estimates (number of pull requests, time) are preliminary.**

## 0. Where we are

All **11 planned stages** of the Geometry Engine are done: A (canonical model), B (migration), C1, C2, C3a, C3a.1,
C3a.2, C3b.1, C3b.2, C3c, C4 — merged into `v2/geometry-engine`. **100 % of the planned stages is not production-ready**:

- the **three production gates are open**: (G1) unconfirmed height in T ownership; (G2) runtime spatial / double-count
  checks; (G3) the independent audit of the Geometry Core, the Migration Engine, every oracle and the C4 classification
  (including the C3b.2 `Math.max(0, …)`);
- no screen, calculator or AI prompt uses the engine yet; it has run on synthetic data only;
- the defects D1–D18 of the formulas in use are documented (`docs/QM2-GEO-C4-REPORT.md` §1a) and not fixed;
- quantities contractors need daily are missing (§10).

**Mandatory before a commercial launch** (owner, 14 December 2026): the Multilingual Dimension Reader (§11, step DR).

## Gates: what is needed before which use

| use | G1 T height | G2 runtime checks | G3 independent audit | other conditions |
|---|---|---|---|---|
| **synthetic demo scenarios** (`/v2` preview, demo data, `demo-site`) | not required (an uncertain T is already `unavailable`) | **required — closed before any demo integration** | **started in parallel with G2**, not required to finish | feature flag; old numbers stay the default |
| **any work with real data** — even read only (a migration dry run on an isolated copy) | **required** | required | **required** | owner's separate permission; no writes |
| **real data written** (records saved, engine numbers used in estimates) | required | required | required | ruleset active; the rollback contract (§12) implemented and tested; status rules in every consumer; D-fixes touching money approved |
| **production default** | required | required | required | all of the above, plus a shadow period with no unexplained difference on real rooms |

G2 in detail: `docs/QM2-GEO-G2-PLAN.md` (a plan; nothing implemented).

## Dependencies, order and preliminary estimates

| # | step | depends on | PRs (prelim.) | time (prelim.) |
|---|---|---|---|---|
| 1 | **G2** — runtime validation in the engine | — | 3 | 1–1.5 weeks |
| 1′ | **G3** — independent audit: audit package, then an independent Codex audit; findings fixed test-first | — (parallel with G2) | 1 package + 1–3 fix PRs | 1–2 weeks, partly external |
| 2 | **C05 Survey** — shadow mode in the demo | G2 | 2 | 1 week |
| 3 | **C06 Floor Plan** on the canonical engine only; PR #28's UI moved without its geometry (§2) | G2, C05 | 3–4 | 2 weeks |
| 4 | **C07 3D** — check the geometry visually, before the calculators | C06 | 2 | 1 week |
| 5 | **Q1** — linear runs (baseboard, casing, trim edges) | C05 | 2 | 1 week |
| 6 | **Q2** — shower / tub zones (fixtures in the model) | C06 | 2–3 | 1.5 weeks |
| 7 | **MC** — material calculators with status (demo) | Q1, C07 | 2–3 | 1–1.5 weeks |
| 8 | **DR** — Multilingual Dimension Reader for F5 / F6 / F7 | owner's approval (money formulas) | 3 | 1.5 weeks |
| 9 | **AI** — AI Estimate with programmatic validation (demo) | MC, DR; approval (AI prompts) | 2–3 | 1.5 weeks |
| 10 | **L1** — C08 importer on synthetic RoomPlan data | C06, G2 | 3 | 1.5–2 weeks |
| 11 | **G1** — owner's T-height rule, implemented | owner's decision | 1–2 | 3–5 days |
| 12 | **RB** — rollback contract implemented and drilled (§12) | C06 | 2 | 1 week |
| 13 | **MG** — migration dry run on an isolated copy of real data | G1, G2, G3, RB; permission | 1 (report) | 3–5 days |
| 14 | **L2** — real scans (native iOS, LiDAR check, manual edit, confirmation) | all gates, L1; permission | 3–4 | 2–3 weeks |
| 15 | **Q3…** — further quantities by need (§10) | Q1 | per quantity | per quantity |
| 16 | **P** — real data written, then production default, surface by surface | every gate, RB, MG | per surface | per surface |

Total for the demo path (1–10): about 25–30 pull requests, about 3–4 months of the current pace — preliminary.

## 1. C05 — Survey (shadow mode)

- **State:** the survey (`components/SurveyEditor.tsx`, v2 `app/v2/(owner)/tools/survey`, `lib/v2/survey.ts`) shows F2
  (`roomAreas`); no screen calls the engine.
- **Dependencies:** G2 closed; Stage B migration in the demo; the status rules (C4 report §12).
- **Changes:** a demo-only adapter that migrates a demo room on the fly (never saved) and returns engine quantities
  with status and reasons. **The old numbers stay the main ones**; the new ones are shown separately ("engine, check"),
  each with its status and reasons; `unavailable` shows the reason, never 0. Behind a flag, off by default.
- **Acceptance:** flag off → screens unchanged (browser snapshot); flag on → every engine number with its status; a G2
  failure shows "not measured — reason" in that line, the rest of the screen works; 4 languages, 3 themes, 320–1280 px.
- **Blockers:** G2. **Size:** 2 PRs, about 1 week (preliminary).

## 2. C06 — Floor Plan (canonical engine only) and PR #28

- **State:** PR #28 (demo room plan, open) uses the old geometry (`lib/floorGeo.ts`, `lib/v2/roomPlan.ts`,
  `lib/v2/roomFit.ts`, `lib/survey.ts`); PR #29 (the first core, `lib/geometry/`, open) was superseded by `lib/geo`.
- **Rule:** C06 uses **only the canonical Geometry Engine** (`lib/geo`: Stage A operations, Stage B migration, the
  measurement). It does not return to PR #29's core.
- **Moving PR #28's useful UI without its geometry** (a separate plan, step 3a, approved separately):

| PR #28 feature | moved as | replaced underneath by |
|---|---|---|
| Room / Floor plan views, SVG to scale, walls A–D, doors, windows, partitions, niches | UI components | reading the canonical room (walls with stable IDs, openings by wall ID + offset) |
| finger drawing → straight walls → typed lengths → solved shape | UI + `lib/outline.ts` (pure, unchanged) | the solved shape becomes a canonical room through Stage A operations |
| exact wall lengths, add door / window / partition / niche on a wall | UI forms | Stage A operations with the diff guard and preview confirmation |
| zoom, pan, fit; undo (50 steps) | UI | undo over Stage A operations (each step a diff) |
| floor plan: drag rooms, total floor | UI | room placement kept per room; totals become Q5 (survey totals) |
| edit in words, 4 languages (demo) | UI | the Multilingual Dimension Reader (DR) when approved; until then demo only |
| sizes entered once (`lib/v2/surveyStore.ts`) | store, adapted | stores the canonical room beside the old fields (§12) |
| i18n strings (`lib/v2/dict.ts`, ids) | moved | — |

  Not moved: `lib/floorGeo.ts`, `lib/v2/roomFit.ts`, `lib/v2/roomPlan.ts` geometry, PR #29's `lib/geometry/*`.
- **Acceptance:** every edit is a Stage A operation with undo; no hidden size change; plan and survey show the same
  numbers; browser checks at phone and desktop width; PR #28's demo checks re-pass on the new base.
- **Blockers:** G2. PR #28 / #29 stay open until the owner decides; this plan does not close them.
- **Size:** 3–4 PRs, about 2 weeks (preliminary).

## 3. C07 — 3D (moved next to C06)

- **Why here:** the 3D view checks the geometry visually **before** the material calculators are connected.
- **Changes:** draw from the engine's resolved pieces (T / L / X trimmed), doorway jambs and head, glass apart; parts
  that are `unavailable` drawn as "not measured", never invented; G2 failures highlighted.
- **Acceptance:** what is drawn equals the measured pieces (tested on the C3 goldens and the 11 C4 scenarios).
- **Blockers:** fixtures and tray ceilings not in the model (§10). **Size:** 2 PRs, about 1 week (preliminary).

## 4. C08 — LiDAR / Apple RoomPlan (two separate steps)

- **L1 — synthetic importer** (after C06 and G2): RoomPlan export → canonical room (walls with stable IDs, openings,
  heights); the scan's confidence → `provisional` until confirmed; re-scan matching never resolves an ambiguity on its
  own; synthetic RoomPlan files only. 3 PRs, 1.5–2 weeks.
- **L2 — real scans** (only after **all gates** and the owner's separate permission): native iOS integration (RoomPlan
  in the mobile app), a check that the device has LiDAR (no LiDAR → manual measuring, said plainly), manual editing of
  the result, and the owner's confirmation of the measurements before any estimate uses them. 3–4 PRs, 2–3 weeks.
- **Acceptance:** synthetic round-trip; a noisy re-scan never moves a confirmed wall silently; an unconfirmed scan
  never reaches an estimate as exact.

## 5. Material calculators

- **State:** recipes per sq ft / lin ft / each (F8); `paint_room_floor_sqft` uses a fixed 384 / 144 ratio.
- **Rule:** **exact geometry is not an exact material quantity.** The result keeps: the geometry's status and reasons,
  the material's parameters (coverage, coats, tile size), the waste factor, and the pack rounding rule — all shown.
- **Changes:** a boundary adapter (sq in ÷ 144, cu in ÷ 1728); `provisional` needs confirmation; `unavailable` leaves
  the line out with its reason and marks the estimate incomplete; `known` / `atMost` never a purchase quantity. The
  recipes, waste and rounding stay as they are (money logic: a change needs approval).
- **Acceptance:** C4's material checks pass; no purchase rests on an unconfirmed or incomplete quantity.
- **Dependencies:** Q1, C07. **Size:** 2–3 PRs, 1–1.5 weeks (preliminary).

## 6. AI Estimate — programmatic validation

- **Rule:** the prompt is **not** a safety mechanism. Every AI result passes a programmatic validator before it is
  shown or saved. The AI may **not**:
  - invent a geometric quantity the engine did not give (every quantity must trace to an engine quantity or an owner
    entry);
  - turn `unavailable` into 0 (or into any number);
  - use `known` or `atMost` as an actual quantity;
  - silently change a confirmed measurement;
  - present an incomplete estimate as complete (any line resting on `unavailable` / unconfirmed data keeps the
    estimate marked incomplete).
  A violation rejects the result (or the line) with the reason; nothing is corrected silently.
- **Changes:** the prompt receives quantities with status and reasons (approval: AI prompts); the validator is code.
- **Acceptance:** a synthetic regression set with recorded AI outputs (no paid calls in tests), including outputs that
  break each rule — all rejected.
- **Dependencies:** MC, DR. **Size:** 2–3 PRs, 1.5 weeks (preliminary).

## 7. Migration and compatibility with existing projects

- **State:** Stage B migrates on request, keeps the old fields untouched, stores the record beside them; the record has
  a source fingerprint and a produced fingerprint, so stale old fields and later edits are already detected
  (`record-stale`, `record-edited`, `record-conflict`, `record-outdated`).
- **Steps:** (1) dry run on an isolated copy (after G1, G2, G3, RB and permission) — per-room report, no writes;
  (2) lazy migration per room on the owner's confirmation; rooms without a record keep F1 unchanged.
- **Old saved estimates are never recalculated automatically** (§11).

## 8. Independent audit (G3) — started in parallel with G2

- **Audit package for the independent Codex** (prepared as the first deliverable of G3, separately approved):
  scope list with commit SHA; the documents (`QM2-GEO-V2.md`, `QM2-GEO-MIGRATION.md`, `QM2-GEO-MEASURE.md`,
  `QM2-GEO-ORACLE-AUDIT.md`, `QM2-GEO-C4-REPORT.md`, `QM2-GEOMETRY-CONTROL.md`); the code (`lib/geo/**`); every oracle
  (`tests/unit/geo/*Oracle.mjs`) and the C4 classification (`c4Compare.mjs`, its cause registry); the open questions
  (T height, `Math.max(0, …)` in C3b.2, the shared-author risk of oracles and engine); reproduction commands; and the
  request: find mathematical errors, oracle errors that hide engine errors, and classification rules that hide defects.
- **Process:** an auditor who did not write the code (independent Codex task); findings tracked in
  `QM2-GEOMETRY-CONTROL.md`; each confirmed finding fixed with a failing test first.
- **Acceptance:** no open high-severity finding; the owner signs off. Required before any real data.

## 9. The three production gates

| gate | what closes it | required before |
|---|---|---|
| G2 — runtime validation | `docs/QM2-GEO-G2-PLAN.md` implemented and tested | **any demo integration** |
| G1 — T ownership with an unconfirmed height | the owner's rule, implemented; dependent surfaces exact only after confirmation | any real data |
| G3 — independent audit | §8 | any real data |

## 10. Missing quantities — priority (owner, 14 December 2026)

| priority | quantity | used for |
|---|---|---|
| 1 | baseboards and linear runs (walls less door widths, around partitions; casing; tile edges; glass edges as lengths) | almost every job |
| 2 | shower and tub zones (pan, tiled shower walls, floor outside the pan) — fixtures in the model | bathrooms |
| 3 | tile and finish areas per surface (wall by wall, partition faces, niches, benches) with layout inputs | tile, paint |
| 4 | niches (depth) and benches (incl. against a wall) | shower niches, benches |
| 5 | totals of several rooms (survey totals, shared walls) | whole-job estimates |
| 6 | others by practical need (reveals, tray ceilings, equal-height X) | as needed |

Each only when a screen or calculator needs it.

## 11. D1–D18 and the Multilingual Dimension Reader

- **Old saved estimates are not recalculated automatically.** They stay as saved.
- **New estimates after the switch:** a migrated room uses the engine, where D1–D11 and D18 do not exist; where a
  number still comes from an old formula (an unmigrated room, a text formula before DR), the line carries "from the old
  formula" and, if a known defect applies to its input (detected by the C4 cause rules), a warning — **known defects
  are never used silently in a new estimate**.
- **DR — Multilingual Dimension Reader:** one reader for EN / UK / PL / ES used by F5, F6 and F7 (room, height,
  door, window, shower, unit words; mixed ft and inches per number; several door / window groups; a door without a
  count = 1). Closes D12–D17 (D15 included). Acceptance: all 22 checks of `tests/unit/geo/c4Lang.mjs` read correctly,
  plus new boundary cases (decimal comma, `5' 7 1/2"`, fractions, "x" / "×" / "на" / "by" / "por", a unit after each
  number, negative or zero sizes refused). **No change of the financial formulas in use without separate approval.**

## 12. Safe switch and the rollback contract

Keeping `geo` beside the old fields does **not** by itself make rollback lossless once the room is edited in the new
plan. The contract:

1. **Revision / version:** every save of a room increments a room revision; the migration record keeps the migrator
   version and the source / produced fingerprints (exists, Stage B).
2. **Source of truth, per room:** `legacy` until the owner confirms the migrated room; `geo` afterwards. Stored as a
   field, never inferred.
3. **Stale legacy fields detected:** once `geo` is the source of truth, the old fields are marked stale (fingerprint
   mismatch → `record-stale` / `record-conflict`); no screen may show stale old fields as current.
4. **History:** every edit of `geo` is a Stage A operation kept in a per-room history (who, when, the diff), bounded.
5. **Restoring a previous version:** the owner can restore any kept revision; restoring is itself a new revision.
6. **No silent loss of new drawings:** turning a feature flag off never discards `geo` or its history; with the flag off
   a room whose source of truth is `geo` is shown read-only with "edited in the new plan" — never silently reverted to
   the stale old fields.
7. **No automatic reverse migration with loss:** converting `geo` back to old fields happens only on the owner's
   explicit request, with a preview of what the old format cannot hold (it is listed, not dropped silently).
8. **Drills:** rollback is tested after creating a room, after editing it, and after reopening it — with the flag on,
   off, and on again — and nothing drawn is lost.

Steps: shadow (old numbers main, new shown apart) → opt-in per surface → default only after a shadow period with no
unexplained difference on real rooms and all gates closed. RB (2 PRs, about 1 week, preliminary) lands with C06.

## Not in this plan

No new geometry sub-stage; no change of the engine without a practical need; no merge or closing of PR #28 / #29; no
change of `main`, production, real data, server APIs, estimate formulas, AI prompts or CI without the owner's approval.
