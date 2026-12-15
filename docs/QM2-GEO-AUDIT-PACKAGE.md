# Production gate G3 — audit package for the independent audit of the Geometry Engine (read only)

Owner, 14 December 2026: the independent audit (G3) starts in parallel with G2. This package tells the auditor
(an independent Codex task, who did not write this code) what to audit, at which commit, how to reproduce every
result, and what to hand back. **Read only:** the audit changes nothing; confirmed findings are fixed later, each with a
failing test first, and **only after the owner's separate approval**.

## Commit under audit

| | |
|---|---|
| repository | `7j6y9tzyj4-collab/QuoteCraftAI` |
| branch | `v2/geometry-engine` |
| **audit SHA** | **`5fb20f95b1ade3ef28456e1ff5af274b686d06e4`** (merge of PR #57; Geometry Engine stages A, B, C1–C3c, C4 all merged) |
| not in scope at this SHA | G2 (runtime validation, PRs G2-1…G2-3): added to the audit when merged, at its own SHA |

Audit the code **at this SHA**, not a later head. A finding on a later commit names that commit.

## Scope

1. **Geometry Core** — `lib/geo/*.ts` (types, walls, openings, partitions, check, build, match, ops: the canonical room
   and its operations).
2. **Migration Engine** — `lib/geo/migrate/*.ts` (legacy reader, sources, record, migrate).
3. **Measurement** — `lib/geo/measure/*.ts` (C1–C3c: gate, area, walls, openings, partitions, junctions, faces,
   surfaces, room, quantity, display, units) — 3 901 lines in all three parts.
4. **Every oracle** — `tests/unit/geo/{oracle, sketchOracle, inventoryOracle, measureOracle, partitionOracle,
   junctionOracle, faceOracle, surfaceOracle, roomOracle}.mjs` and the generators (`legacyGen`, `junctionGen`, `c4Gen`,
   `tUnsure`).
5. **The C4 classification** — `tests/unit/geo/c4Compare.mjs` (the term-by-term restatement of the old formula, the
   component split, the cause registry `CAUSES`, the residual rule `assumed`), `c4Run.mjs`, `c4Text.mjs`, `c4Lang.mjs`.
6. **Specific items the owner named**
   - the `Math.max(0, …)` clamps of C3b.2: `lib/geo/measure/surfaces.ts` (ends `exposed: Math.max(0, gross − removed)`,
     horizontal surfaces likewise) and the face net `Math.max(0, f.net)` in `lib/geo/measure/index.ts` — can a clamp hide
     a wrong intermediate value?
   - gate G1: unconfirmed height in T ownership (`junctions.ts`, `tUnsure.mjs`; docs `QM2-GEO-MEASURE.md` §2c–2f);
   - the shared-author risk: oracles and engine were written by the same author — find places where an oracle repeats
     an engine assumption instead of checking it independently;
   - the C4 residual rule: a residual the engine marks as resting on an assumption becomes `missing-parameter` (Stage B
     rooms: 6 407 such components) — can it hide a real difference?

## Documents

`docs/QM2-GEO-V2.md` (model), `docs/QM2-GEO-MIGRATION.md` (Stage B), `docs/QM2-GEO-MEASURE.md` (C1–C3c, tolerances §4,
residual risks §6), `docs/QM2-GEO-ORACLE-AUDIT.md` (earlier oracle audit), `docs/QM2-GEOMETRY-CONTROL.md` (findings
table), `docs/QM2-GEO-C4-REPORT.md` (C4), `docs/QM2-GEO-INTEGRATION-PLAN.md`, `docs/QM2-GEO-G2-PLAN.md`; plans and
decisions in issue #36.

## How to reproduce (Node 22)

```
git checkout 5fb20f95b1ade3ef28456e1ff5af274b686d06e4
npm ci
npx tsx tests/unit/geo_oracle.test.mjs
npx tsx tests/unit/geo_stage_a.test.mjs
npx tsx tests/unit/geo_stage_b.test.mjs
npx tsx tests/unit/geo_stage_c1.test.mjs
npx tsx tests/unit/geo_stage_c2.test.mjs
npx tsx tests/unit/geo_stage_c3a.test.mjs
npx tsx tests/unit/geo_stage_c3a1.test.mjs        # C3a.1 + C3a.2
npx tsx tests/unit/geo_stage_c3b1.test.mjs
npx tsx tests/unit/geo_stage_c3b2.test.mjs
npx tsx tests/unit/geo_stage_c3c.test.mjs
npx tsx tests/unit/geo_stage_c4.test.mjs          # also regenerates nothing unless C4_WRITE_REPORT=1
```

Expected at this SHA: every suite passes (checks: oracle and A as printed; B 78 020; C1 33 693; C2 15 857; C3a 14 152;
C3a.1 + C3a.2 9 151; C3b.1 7 673; C3b.2 7 648; C3c 7 595; C4 672 with new-suspect 0, unexplained 0). Seeds are fixed;
nothing reads the clock or the network. No real project data exists in the repository or is needed.

## What to hand back

For each finding: **severity** (high: a wrong number can be shown as `exact`; medium: a wrong number shown as
`provisional`, or a check that cannot fail; low: clarity, dead code, docs), **file:line at the audit SHA**, a
**reproducible example** (a canonical room or an old room as JSON, and the expected value with its independent
derivation), whether the **engine, an oracle or the C4 classification** is wrong, and a suggested test. Also: what was
checked and found correct, and what could not be checked.

## Rules for the audit

Read only — no commit, no pull request, no change to any branch; no real data; no paid service; findings go to the owner
(issue #36 or a separate issue), who decides what is fixed and when. Fixes follow in separate pull requests, each with a
failing test first, after approval. G3 is closed only when no high-severity finding is open and the owner signs off.
