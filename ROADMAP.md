# QuoteMaister 2.0 — roadmap

Order of work and what stands between the phases. No dates: each phase starts when the owner approves it.
State as of 11 December 2026. See `QUOTEMAISTER_V2_MASTER_SPEC.md` for the rules, `FEATURE_INVENTORY.md` for the
function list and `docs/QM2-CONNECTION-PLAN.md` for the connection architecture.

## Done

- **Security audit of the current application**, eight review rounds, installed in production (commit `36838cd`).
- **Design preview** of the three portals under `/v2` with sample data, four languages, light and dark themes.
- **Review round 1** of the preview: data isolation by DTO, accessibility, CSV import, pricing engine rules.
- **AI collaboration**: Codex reviews every pull request automatically; shared rules in `redesign-v2`
  (`AGENTS.md`, `CLAUDE.md`, `SECURITY.md`).
- **CI on `redesign-v2`**: one run per change, secret scan (gitleaks), static-export isolation check; Vercel builds
  only `main` and `redesign-v2` from this branch on.
- **Plan agreed (11 December 2026)**: master specification, feature inventory and this roadmap merged; the owner's
  decisions recorded (all 97 functions kept; four languages; Light / Dark / System; native Apple style; the regional
  calculator without invented prices).
- **Defects fixed**: buttons lost their styles (PR #8); CSV delimiter with a blank first line (PR #10).
- **QM2-001** (Issue #12, PR #13): the Regional Price Calculator shows no invented market prices.
- **Estimate block, owner side** (PR #14): check, remembered rules, options and tiers, archive, deposit, versions,
  create project; the four calculation files `lib/calcEngine.ts`, `lib/tiers.ts`, `lib/calcTypes.ts`, `lib/types.ts`
  reused without changing their formulas (owner approval, 11 December 2026).
- **Estimate, client side** (PR #15): the client chooses Good / Better / Best and any of the optional items together
  (confirmed by the owner, 11 December 2026); an optional item is never offered on top of an option that already
  includes the same work; the documents list shows the range of base prices before approval and the approved amount
  after; deposit and Zelle details after approval. Server-side amounts only, isolation tests between companies and
  clients.

## Phase 1 — complete the design (next)

Design work only, sample data only, branch `redesign-v2`. All 97 existing functions get their 2.0 screen, with
maximum reuse of the existing code: current components, libraries and API routes are wrapped in the new design
rather than written again, and proven server logic is not rewritten without need.

1. Native Apple pass over every existing screen (master spec, section 4).
2. (Estimate block done, PR #14 and #15; E15 and E20 are still menu rows. Project money: P06, P07, P12, P14 in PR #16;
   P04, P05, P16, P19, P23, P24, P25, P27 in the second PR. Team block in small PRs: W13 hours calendar (PR #18) and W08 shopping list (PR #19) merged; W15 on-site card (PR #20) merged. Links and account block in small PRs: S12 new version (PR #21) and S11 feedback (PR #22) merged; S02 first-run set-up (PR #23) merged; S05 AI usage (PR #24) merged; C04 client link (PR #25) merged; S01 sign-in (PR #26) merged — the account block is complete. Complex tools, one PR each: C05 site survey (PR #27) merged; C06 room plan in review (one survey shared by the tools and the estimate; still to bring over and kept: wall elevations, tile layout, fixtures, 45° corners, corner dragging and wall locks); C07 3D, C08 iPhone scan, C09 meeting recorder, C10 translator, C11 website leads next; S05 AI usage, C04 links (demo screens) and S01 sign-in (demo screens) next, each its own PR.)
   A designed place for each of the 29 functions that had none, and a full screen for each of the 21 that are only
   a menu row (`FEATURE_INVENTORY.md`, "Plan" tables). Suggested order: estimate (E04, E05, E07, E10, E14–E16, E20)
   → project money (P04–P07, P12, P14, P16, P19, P23–P25, P27) → team (W08, W13, W15) → links and account (C04,
   S01, S02, S05, S11, S12) → tools that are menu rows today.
3. Regional Price Calculator: the invented sample price book is removed and the regional and hybrid modes show
   "No market price source connected" (QM2-001, done). Still to design: the company price list and price history
   screens behind their rows.
4. Content translation shown in the design (document language, helper's scope, message to the client).
5. Real-device pass: VoiceOver, Dynamic Type, iPhone sizes, iPad, Mac.

Gate: every row of the inventory has a screen in the preview; ChatGPT review of the design has no open P0 / P1; the
owner approves the screens.

## Phase 2 — infrastructure waiting for the owner (prepared, postponed)

| Item | Where |
|---|---|
| CI once per change + secret scan on `main` | PR #3 |
| Remove client names from the code; personal-data check in CI | PR #5 (after #3) |
| Vercel builds only `main` and `redesign-v2` (`main` side) | PR #6 |
| Branch protection for `main` and `redesign-v2` | two ruleset files prepared for import |
| Repository to private | after protection; needs a test pull request afterwards |
| Separate, restricted GitHub identity for Claude | plan prepared; not started |
| Close the audit-only PR #2 | after PR #10 is decided |

Gate: none of this blocks design work; it has to be done before the test environment gets any key.

## Phase 3 — isolated test environment and read-only connection

Steps 0–3 of `docs/QM2-CONNECTION-PLAN.md`: separate Supabase and Vercel projects with synthetic data; the data
interface; read-only Owner, Helper and Client portals. Two-account isolation tests in CI.

Gate: the owner creates the test projects and approves each step (Supabase and keys are protected areas).

## Phase 4 — actions

Step 4 of the plan: writes per area through the existing API routes and their protections. Order, lowest risk
first: clients → estimates → project statements and payments → helpers' hours and receipts → client approval and
online payment (Stripe test mode). GPS, authorization and Stripe logic are reused, not rewritten.

Gate per area: the inventory rows of that area proven by their listed tests; Codex clean; owner's approval.

## Phase 5 — device testing and switch-over

Steps 5–7 of the plan: TestFlight build against the test environment; checklist on real phones (owner, helper,
client link); production for the owner's account behind a switch; then, area by area, the new screen becomes the
default while the old one stays reachable. Rollback plan before each switch.

Gate: the owner's explicit approval for each switch and for every production deployment.

## After 2.0 — separate phases, each with its own approval

The lists below contain what is recorded in this repository and the working notes, plus the future functions the
owner listed on 11 December 2026. They are a backlog, not a commitment: none is designed, estimated or approved for
building, and each starts only with its own approval. Anything agreed elsewhere and still missing should be added
by an issue (`docs/AI-TASK-HANDOFF.md`).

### AI functions

Kept from the current application (inventory rows): AI estimate from text, voice and photos (E01, E02, E06); edit
by voice (E03); review (E04); learning from edits (E05); receipt reading (P03, P04); voice log (P19); "where did I
buy this" (P24); meeting recorder (C09); live translator (C10); room plan and render (C05–C07); automatic
translation of content (E18); help "Ask" (S10).

Planned, not built:

| Function | Notes |
|---|---|
| Built-in assistant that works like a chat with the owner's data: "how many hours did the helper work this week — check it" → day-by-day breakdown (arrivals, gaps, material runs) → the owner says what to record or fix | To be built last, after the other changes. Every write it proposes is confirmed by the owner. Reads are tenant-scoped; touches hours accounting (protected) |
| AI estimate output, PDFs and push text in the document / user language | Needs server work (master spec, section 5) |
| Import of 3D room scans made in other apps into a client's project, with marks and sizes, shareable to the client | Next after launch, per the owner |
| 360° panorama walk-through | Possibly later |
| Room-plan editor at a professional level: exact dimensions, rotate / zoom / move in 2D as in 3D | So users can edit plans themselves |
| Per-plan AI usage limits and cost reporting | Builds on the existing usage counter (S05) |

### Future functions (owner's list, 11 December 2026)

"Builds on" names what already exists in the application (inventory row). "Needs" names what does not exist yet or
is a protected area. Nothing here uses real client data in a demo.

| Function | Builds on | Needs / open points |
|---|---|---|
| **QuoteMaister AI Intelligence** — the umbrella for the AI functions: one assistant across estimates, money, team and schedule | built-in assistant above; E03–E05, P19, S10 | scope definition; tenant-scoped reads; every write confirmed by the user; AI cost per plan |
| **AI Room Designer Before / After** — a picture of the finished room from a photo of the room as it is | room render and 3D (C07), project photos (P26) | image model and its cost; a clear "illustration, not a promise" label for the client |
| **3D Scan to AI Estimate** — a room scan becomes quantities and a draft estimate | LiDAR scan (C08), site survey (C05), AI estimate (E01), photo measurements (E06) | import of scans from other apps; accuracy check of quantities against a hand measurement |
| **Material Quantity Calculator** — tile, grout, thinset, drywall, paint and the like from room sizes, with waste | room geometry and tiles (`lib/roomGeom.ts`, `lib/tiles.ts`), materials in the estimate (E22), shopping list (P18) | coverage rules per material, reviewed by the owner as a contractor |
| **Store Price Comparison** — where a material is cheaper | the owner's own purchase history from receipts (P03, P04), store import (P23), "where did I buy this" (P24) | **only permitted sources**: the user's own receipts and store exports, and store data only under an API or licence that allows it; no scraping |
| **AI Profit Forecast** — expected profit of a job before and during it | profit card and hours budget (P08), materials estimate → actual (P07), team hours (W11) | financial formulas are a protected area; a forecast is shown as an estimate, never as a result |
| **AI Receptionist** — answers calls or messages from new clients and books a visit | website leads (C11), schedule (W14), meeting recorder (C09) | telephony / messaging provider (paid service — owner's approval); consent and call-recording rules by state; hand-over to a person |
| **Smart Scheduling** — proposes who works where and when | jobs schedule (W14), hours calendar (W13), geofence data (W05, read-only) | GPS data is a protected area; suggestions only, the owner confirms |
| **Digital Contracts and E-Signatures** | estimate acceptance by typed name (E13), sign-off with a finger (P16), change-order approval (P09) | contract templates reviewed by a lawyer; signature evidence (who, when, what version); state rules |
| **Payment Reminders** — automatic reminders to clients | "awaiting payment" with a ready SMS (P13), payment schedule (P12), invoice link (P10) | sending channel (e-mail / SMS provider); the owner switches each reminder on; no message goes without his set-up |
| **Mileage Tracking** — trips to jobs for taxes | owner and helper arrival / departure (W05, W15) | location in the iPhone app is a protected area; current tax rate entered by the user, not assumed |
| **Tool and Material Inventory** | receipts (P03), own expenses (P20), shopping list (P18) | new data (items, location, who has it); new tables need an approved migration |
| **Warranty Management** — what was installed, when, and until when it is covered | project statement (P01), sign-off date (P16), project photos (P26), receipts (P03) | reminder rules; what the client sees in his portal |
| **QuickBooks Integration** | year report and CSV for QuickBooks (P22), statements, receipts, payments | Intuit developer account and app review; OAuth tokens stored as secrets (protected); mapping of accounts |
| **Apple Watch** — start / finish work, hours, a quick note | helper portal actions (W03, W04), iPhone app (S16) | a native watch app; App Store release (protected) |
| **Siri and Shortcuts** — "start work", "add a receipt", "how much does this client owe" | voice log (P19), helper actions (W04), iPhone app (S16) | native intents in the iPhone app; nothing spoken aloud that exposes client sums on a lock screen without set-up |
| **Offline Mode** — the app works without a connection and syncs later | offline GPS events (W05), conflict-safe saving (S17), helper inbox (W10) | which screens work offline; conflict rules shown to the user; storage on the device |

### Commercial model

Recorded today:

- Sold by subscription to other contractors; the current code has a 14-day trial from registration, then an
  active Stripe subscription; promo codes; the first testers get the first month free.
- The subscription runs through the owner's existing Stripe account for now; a separate account may come later.
- Sign-up and set-up have to be simple for contractors who are not technical.
- Reliability before growth: self-signup, App Store and wider billing open after the app is proven reliable.

**Preliminary proposal — not approved prices.** Recorded on 11 December 2026 at the owner's request as a starting
point for discussion:

| Plan | Per month | Per year |
|---|---:|---:|
| Starter | $19.99 | $199.99 |
| Professional | $39.99 | $399.99 |
| Business | $69.99 | $699.99 |

Final prices, limits and what each plan contains are agreed separately. Nothing in the application charges these
amounts; changing what Stripe charges is a protected area.

To decide (owner): the final plans and prices; what each plan includes (helpers, AI usage, storage, which of the
future functions); annual billing; what happens to data when a subscription ends; refund and cancellation rules;
taxes; the legal entity that sells.

Separate phase: **Stripe Connect** so each contractor takes client payments into his own account
(`docs/stripe-connect-design.md`) — split of subscription and job payments, separate webhooks, optional platform fee.

### Super Admin

Exists today, scattered: admin sees AI usage of all users and sets limits and the translator switch; the feedback
list; translating new interface strings; a notice about each new registration. Admin is decided by a server-side
list of account ids.

Planned as one console, a protected area (admin rights, tenant isolation): companies and their subscription state;
AI usage and limits; feedback and client-error log; support view of a company's set-up without reading its client
data by default; audit log of every admin action; switching a company off. Every admin read of tenant data is
logged. Design and scope need the owner's and ChatGPT's approval before any code.

Recorded for this console by the owner on 11 December 2026 (the user's side of each is in Phase 1):
- **Feedback (S11):** the list of messages from all companies (problem / idea / other, from the tag at the start of
  the text), status new / done, a push to the admin for each new message — today `FeedbackAdmin` and
  `GET / PATCH api/feedback`.
- **AI usage (S05):** usage of every company for the month and per-company monthly limits; a limit stops further AI
  calls — today `AiUsage` (admin view) and `api/ai-usage`. Owner, 12 Dec 2026: the admin sees the **real** provider
  cost in dollars, tokens and the models used, and the profitability of each company and each plan (users see
  credits only).

### App Store

Today: the iPhone app is distributed through TestFlight from the owner's individual Apple Developer account; the
privacy and terms pages and Sign in with Apple exist.

Before submission (to verify against Apple's current rules at that time, not assumed here):

- in-app account deletion;
- wording and review notes for "Always" location (helper shifts by geofence);
- whether the subscription may be sold outside in-app purchase for this kind of app, and how the app may mention it;
- privacy "nutrition labels", screenshots in four languages, support URL, age rating;
- a demo account for Apple's reviewers (from the test environment, not production);
- if the app is sold later: a separate company developer account rather than converting the personal one.

App Store and TestFlight releases are a protected area: the owner approves each build.

### Price data

A licensed market price source for the Regional Price Calculator, chosen by the owner
(`docs/QM2-PRICE-SOURCES-UK.md`). Until then: company prices only.

## QuoteMaister Geometry Engine — the mandatory foundation of 2.0 (owner, 12 December 2026)

Every tool that reads or changes a room — site survey (C05), room plan (C06), 3D (C07), LiDAR / RoomPlan (C08),
material calculator, tile layout and AI estimates — uses **one** geometry core, `lib/geometry/`. No tool keeps its own
copy of sizes or its own area formula; a size changed in one tool changes the dependent numbers in all of them.
Architecture approved by the owner on 12 December 2026 after the five Codex rounds on PR #28. Order of work:
**PR A** (core and tests) → **PR B** (C05 and C06 moved onto the core) → final full check of PR #28 → only then C07.

| Module | What it holds |
|---|---|
| `units.ts` | one internal unit: inches as unrounded numbers; the length grammar (fractions, ft / in, decimal comma); rounding for display only |
| `shape.ts` | a room's shape (length × width or drawn outline), walls with stable IDs, polygon maths, outline validation |
| `measure.ts` | the one set of area formulas: floor, ceiling, perimeter, gross and net walls, openings, partitions, volume, each wall A–D |
| `fit.ts` | the one check that keeps partitions, doors, windows, niches and cut corners inside the shape, listing every adjustment |
| `openings.ts` | one model for doors and windows: a wall by stable ID, an exact place from the wall's start, width, height, sill; straight and slanted walls; no overlap along the wall or in height; old openings read as the sketch draws them, doubtful ones marked for the owner |
| `ops.ts` | the one way to change a room: validated, atomic, never mutating, confirmation before removing or resizing anything |
| `model.ts` | stable, unique IDs for rooms, outline walls and every element (old projects get them once) |
| `history.ts` | one Undo / Redo for all tools, as full snapshots of the survey |
| `draft.ts` | typing a size is a draft; geometry changes only when the entry is committed |
| `floor.ts` | rooms on the shared floor plan; moving one never moves another |

Rules the core keeps (tested in `tests/unit/geometry_engine.test.mjs`):
- **Accuracy.** Lengths are held exactly (sixteenths never drift; thirds are not cut to 4 decimals). Rounding is for
  display only. Gross and net wall area, floor, ceiling, perimeter and volume are separate values; doors, windows,
  niches, cut corners, partitions and drawn outlines are counted.
- **Data protection.** Stable unique IDs; an invalid operation leaves the previous state untouched (the same object);
  removing an element, or any adjustment that removes or resizes one, needs confirmation and shows a preview first;
  Undo / Redo restore the full state including every dependent element; saved projects load and measure exactly as
  before (`roomAreas` is the core's result rounded as it always was — compared on thousands of rooms).
- **Atomic.** One operation, or several together (`applyAll`), either succeeds completely or nothing is kept.
- **Pure.** No UI, AI, database, storage or network in `lib/geometry/`; the isolation test enforces it.
- **Not blocked for later** (not built now): walls at any angle (the shape is a polygon, not a rectangle), 3D (height
  and volume are in the core), LiDAR / RoomPlan (an outline with stable wall IDs is what a scan produces), fixtures and
  furniture (`room.fixtures` keeps IDs and its wall), wall elevations and tile layout (each wall has an ID, side,
  length and its openings), material calculator and AI estimates (exact areas per wall and per room).

Compatibility with the current app — what is read the same way, the contradictions inside the current app that the
core records instead of copying, and what is not covered yet — is in `docs/QM2-GEOMETRY-COMPAT.md`.

**Two formula sets still differ — to unify later, not changed now (owner):** `lib/bathroomGeometry.ts`, used by the
server estimate parser (`app/api/parse-calculator-estimate`), computes bathroom areas from free text with its own
rules: a fixed 20 sq ft door, paint area that includes the ceiling, shower walls as (short side + 2 × depth) × height,
sizes guessed as feet or inches from the words, and no partitions, niches or drawn outlines. The core subtracts each
real door and window, keeps walls and ceiling apart and counts partitions and outlines. Unifying them changes estimate
numbers, so it needs the owner's approval and a comparison on real past estimates first.

## Geometry Engine v2 (`lib/geo`) — after the audit of PR #29 (owner, 12 December 2026)

The audit of PR #29 (21 findings) led to a canonical model built in stages, each its own PR with a Codex review:

| Stage | State | |
|---|---|---|
| A — canonical model | merged into `v2/geometry-engine` (PR #31) | stored walls with stable IDs, explicit opening kinds, one diff guard, confirmation bound to the preview (`docs/QM2-GEO-V2.md`) |
| B — migration of old rooms | merged into `v2/geometry-engine` (PR #33, approved `ca80323`, merge `781e300`; 8 review rounds, final Codex review clean) | `lib/geo/migrate/`, original kept, questions instead of guesses (`docs/QM2-GEO-MIGRATION.md`) |
| C — validated measurements | C1 merged (PR #37, merge `45174f4`); C2 merged (PR #40, approved `9e32332`, merge `a1c680f`; final Codex review clean); C3 split approved (C3a / C3b / C3c, issue #36); C3a merged (PR #42, approved `a0fc800`, merge `e63d8bc`); C3a.1 junction resolution merged (PR #44, approved `1649b1e`, merge `6ae35db`; Codex clean in round 3); C3a.2 L / X junctions merged (PR #46, approved `a8feec5`, merge `7ab2f71`; Codex clean in round 2); C3b plan approved (two PRs); C3b.1 vertical faces merged (PR #48, approved `d77c9fa`, merge `a912fc6`; Codex clean in round 2); C3b.2 merged (PR #50, approved `e186e4f`, merge `7cb0aa3`; Codex clean after round 3); C3c merged (PR #54, approved `2713b45`, merge `1bc9b2f`; Codex clean in round 1); C4 merged (PR #56, approved `9153a24`, merge `6a18625`; Codex clean in rounds 1 and 2; synthetic data only; `docs/QM2-GEO-C4-REPORT.md`) — **all 11 planned stages complete (A, B, C1, C2, C3a, C3a.1, C3a.2, C3b.1, C3b.2, C3c, C4); not production-ready** | loop, walls, openings and partition geometry with statuses (`docs/QM2-GEO-MEASURE.md`); `roomAreas` and estimate formulas unchanged until approved |
| UI integration | not started — master integration plan approved (PR #57, merge `5fb20f9`): `docs/QM2-GEO-INTEGRATION-PLAN.md`; G2 first (plan `docs/QM2-GEO-G2-PLAN.md`): G2-1 (V1 / V2 / V3 / V8, crash guard) PR open, G2-2 and G2-3 not started — G2 not closed; G3 audit package in parallel | C05 / C06 move onto `lib/geo`; the PR #29 lazy migration is retired then |

Control table of all findings: `docs/QM2-GEOMETRY-CONTROL.md`.

**Residual risks kept on record (owner, 12 December 2026):**
- **LiDAR / RoomPlan re-scans.** Wall matching uses a geometric tolerance; a noisy re-scan will give more "ambiguous"
  matches. They are never resolved automatically (shown for confirmation); the tolerance must be tuned on real scans.
- **Full-height partitions.** A partition without its own height follows the ceiling, so every ceiling change asks for
  confirmation (safe by design; may feel noisy in the UI).
- **Fixtures / plumbing (L-3).** Kept in the old fields, not fitted to walls; a migrated room with fixtures is marked
  not complete.
- **Door swing and corner conflicts (L-4).** Not checked yet.
- **Tray ceilings (L-2).** Kept in the old fields; not in the model or the ceiling area yet.
- **Niches / cuts that make an old rectangle cross itself.** Such rooms are not migrated until fixed in the current app.

**Stage B residual risks (owner, 13 December 2026) — conditions before the migration runs on production data:**
- **Dry run on an isolated copy of real data.** Only generated and demo rooms were used. Before production the
  migration must run on an isolated copy of real surveys (owner's separate permission), with a report of outcomes per
  room (ready / incomplete / damaged / questions) and no writes to the live data.
- **Independent test of the size parser.** Sizes ("5' 7 1/2", "62,5") are parsed by the shared units grammar in both
  the migration and the tests; an independent parser test with known answers is still to be written.
- **Shared history of oracle and engine.** The inventory oracle and the engine were changed in the same rounds by the
  same author; independent Codex reviews were the external check. A second independent reading of the oracle against
  the old drawing code is recommended before production.
- **Unusual numeric formats.** Values the old views read with ToNumber (`" 2"`, `"1e3"`, `"0x10"` → 16) are read the
  same way; real data may hold formats nobody intended. The dry run must list every such value for review.

**Stage C1 residual risks (owner, 13 December 2026) — conditions before measurements are used in production:**
- **Confirmed edits.** A migration record has no mark of a confirmed edit, so any change of the canonical geometry
  after migration measures as `provisional`. A confirmation field (set when the owner accepts an edit) is needed for
  an edited room to become `exact` — a Migration Engine change, owner's approval first.
- **Trusted records.** Coverage and provenance are checked for readability and consistency, but the record is not
  signed: a record edited consistently on the client cannot be told from a genuine one. Before production a
  server-side check of a trusted record is required, not only the client fingerprint.
- **Independent oracle audit.** The C1 oracle was written in the same stage as the engine; an independent audit of it
  is required before production.
- **Per-wall provisional.** A part (niche / cut) not migrated makes every wall length provisional; later, only the walls
  it touches should be.
- **Room status.** The room's overall status is the worst of its quantities; it must not block independent `exact`
  quantities (e.g. a tray ceiling makes the room `unavailable` while floor and perimeter are `exact`). Consumers read
  each quantity's own status.
- **Size parser (issue #38).** A fraction of a foot (`5 1/2'`) is not read; the 12 000" limit is applied by callers.

**Stage C2 residual risks (owner, 13 December 2026); the C1 risks above remain in force:**
- **Per-wall missing openings.** An opening Stage B could not place makes every wall's openings and net provisional,
  because the wall it belonged to is not reliably known; later, only the walls it may belong to.
- **Net of openings is not exposed area.** `netOfOpenings` excludes partition contacts, which come in C3; no consumer may
  treat it as the final finish surface.
- **Absent openings lists.** A migrated room whose old record stores no openings list is provisional; if real data
  often lacks the field, many rooms will be provisional — to be seen in the dry run on a copy of real data.
- **Cross-kind overlap.** Where openings of different kinds touch within Stage A's tolerance, the kinds' areas add up
  to more than the union; the difference (`crossKind`) is shown and never shared out, so a material calculator must
  handle it explicitly.

**Stage C3a residual risks (owner, 13 December 2026, recorded at the approval of C3a); the C1 and C2 risks above remain in force:**
- **T junctions drawn to the axis.** The old app snaps a partition's end to another partition's line; the two solids
  then share volume and both partitions are `unavailable`. A joint rule (which partition owns the shared block) is
  needed before C3b/C3c can measure them — owner's decision.
- **Contacts over openings.** A partition contact that meets an opening on the same wall is flagged
  (`overlapsOpening`), not resolved; C3c must decide how the exposed area treats it.
- **Square-ended rectangle for unmeasurable partitions.** Walls it reaches become unavailable; this is deliberately
  conservative and may mark a neighbouring wall unavailable when the true joint would not reach it.
- **Shared history of oracle and engine.** The C3a oracle uses different derivations, but the same author; an
  independent audit is required before production.

**Stage C3a.1 residual risks (owner, 13 December 2026, recorded at the approval of C3a.1); the earlier risks remain:**
- **L and X unavailable** until Stage C3a.2 (rules approved: mitre corner with the corner fill reported; X — taller,
  then thicker, a tie unavailable; an explicit owner choice later needs a model change).
- **Contacts with length that are not a flush butt** (faces side by side, an end against part of a face): the hidden
  surface is not modelled; `hidden` is unavailable for both partitions (C3a numbers unchanged).
- **Stepped ends** (a butting partition taller than, or starting below, a snapped main) stay unavailable.
- **Doorways and niches at a joint:** a doorway at an oblique cut, a niche ending at a cut or at a flush butt, a main's
  doorway / niche over a contact — unavailable; a doorway ending within 1e-6" of a cut is treated as ending at it.
- **Multiple partitions in one block, one end meeting two partitions, overlapping strips on one face, contacts on a
  cut-back face** stay unavailable with their reasons.
- **Codex findings C3a.1-1 … C3a.1-4** (doorways at flush butts, strip bound statuses, strips on cut-back faces, a
  doorway ending at a snapped-T cut) are fixed with regression tests; similar boundary cases may exist in shapes the
  generator does not produce — the dry run on a copy of real data must list every unavailable reason by frequency.
- **Shared author of oracle and engine** — the C3a.1 oracle walks along the main's face line and checks the
  "trimmed = drawn − shared block" identity; an independent audit is still required before production.

**Stage C3a.2 residual risks (owner, 13 December 2026, recorded at the approval of C3a.2); the earlier risks remain:**
- **Stepped L** (different heights, e.g. a bench meeting a knee wall) and **side-by-side contacts** remain unavailable
  (wanted before launch; no new stage opened).
- **X ties** (equal height and thickness) wait for an explicit owner choice, which needs a model change.
- **Thin against thick at an angle:** the mitre would leave drawn area with neither partition, so such L corners are
  `junction-l-fill` — common when glass-thin and solid partitions meet obliquely (glass L is unavailable anyway).
- **Certainty:** X and L never rest on an assumed room height or default thickness; C3a.1's T height condition still
  does (its strip is provisional then) — to be made consistent.
- **Spatial checks in tests only:** the engine checks each L corner locally; the full-room coverage / 3D union check
  runs in the tests, not at runtime.
- **Shared author of oracle and engine** — independent audit before production.

**Geometry Engine — mandatory checks before production (owner, 13 December 2026):**
1. **Unconfirmed height and ownership in T junctions.** C3a.1's T rule compares the branch's interval with the main's;
   with a full-height partition and an assumed room height (default / tray) that comparison — and so who owns the
   shared block — rests on an assumption. Before production: treat it like `junction-*-uncertain` (unavailable or
   provably bounded), consistent with L and X.
2. **Runtime spatial and no-double-counting checks.** The full-room coverage (each drawn footprint covered exactly once,
   measured polygons disjoint, nothing outside the drawn footprints except L fills) and the 3D-union volume check run in
   the tests only. Before production they must run with every measurement (and fail closed to `unavailable`).
3. **Independent audit of the geometry core and the oracles.** The engine (Stages A–C) and its oracles share an author;
   an independent audit of both — including the C3b.1 face oracle — is required before production.

**Stage C3b.1 residual risks (owner, 13 December 2026, recorded at the approval of C3b.1); the earlier risks remain:**
- **Face contacts unresolved:** a face along a room wall or touching another partition along its length is unavailable
  on that face only (side-by-side contacts remain wanted before launch).
- **Niche insides** need a stored depth (model change); until then they are unavailable.
- **Faces only:** `partitionFaces` excludes caps, tops, bottoms, reveals and glass edges — never present it as the full
  partition surface; the total arrives with C3b.2.
- **Safety net, not a model:** a C3a side-by-side contact that no face locates keeps both faces unavailable; an opening
  outside a measured stretch is reported, not resolved.
- **Shared author of the face oracle and the engine** — the independent audit of every oracle (C3a, C3a.1, C3a.2,
  C3b.1) and of the geometry core remains **mandatory before production**.

**Stage C3b.2 residual risks (owner, 14 December 2026, recorded at the approval of C3b.2); the earlier risks remain:**
- **Q1 conservative:** surfaces depending on a T whose comparison rests on an assumed room height are unavailable; the
  T itself (C3a.1) is unchanged — pre-production check 1 remains open.
- **Known subtotal:** `known` is explicitly incomplete (provisional, `known-incomplete`); a consumer must never use it
  as a total, for purchasing or in a final estimate.
- **Unresolved partners:** a partition with no measured outline makes every surface it hides or touches unavailable
  (often large parts of a room until its junctions are resolved).
- **Niche insides** remain unknown without a depth field; the totals of partitions with niches stay unavailable.
- **Shared author of the 3D surface oracle and the engine** — part of the mandatory independent audit before production.
- **CI web job close to its 20-minute limit:** the job was cancelled at its 20-minute limit twice — on `e186e4f`
  (production build) and on the merge commit `7cb0aa3` (build without mobile / demo) — and passed on re-run in about
  13–16 minutes (unit tests grow with each geometry stage). Tests are not
  to be shortened and the CI configuration not changed without the owner's separate approval.

**Mandatory before production (all three remain open):** (1) unconfirmed height in T ownership (C3b.2 Q1 marks the
dependent surfaces unavailable, the T itself unchanged); (2) runtime spatial / double-count checks; (3) the independent
audit — Geometry Core, Migration Engine and every measurement oracle (C1, C2, C3a, C3a.1, C3a.2, C3b.1, C3b.2, C3c),
including the `Math.max(0, …)` of the C3b.2 helpers.

**Branch protection is not yet technical:** the ruleset `.github/rulesets/v2-geometry-engine.json` is prepared but not
active (owner, 14 December 2026); until the owner activates it and its five required checks, direct / force push and
deletion bans and empty bypass list are verified, merging rests on the process only.

No further geometry sub-stages are opened (owner, 13 December 2026); stepped L, side-by-side contacts and X ties stay
unavailable until decided.

## S02 first-run set-up — production-ready conditions (owner, 12 December 2026)

The demo screen (PR #23) is **Demo Ready** only. It becomes Production Ready when all of these hold; most belong to
Phase 3–4 and touch protected areas (financial formulas, authorization), so each needs the owner's approval first.

1. Company settings are saved on the server (today the current app writes `user_settings`; 2.0 uses the same record).
2. One source for the company's financial parameters (labor rate, minimum job price, markup, overhead, margin, travel).
3. S02, the price calculator, the price list and estimates all read that one source — no separate copies (today the
   2.0 calculator has its own sample rate of $85 and S02 starts at $95: the demo marks the S02 rate as not used yet).
4. The price list is rescaled only after the user confirms, with a preview of each changed price (today the current
   app rescales once, silently, and only when no price list exists yet).
5. One shared module for the financial formulas, no duplicates (see Technical debt).
6. Prices the user set by hand in the price list are protected from rescaling.
7. Estimates created earlier keep the prices they were made with (historical prices are never recalculated).
8. The set-up opens by itself after a real user signs up (today's rule: the saved company name is empty and the
   set-up was not finished or skipped), never in a loop, and stays reachable from More.

Progress is tracked with the readiness levels in `FEATURE_INVENTORY.md` (UI Ready → Demo Ready → Backend Connected →
Production Ready).

## S05 AI usage — production-ready conditions (owner, 12 December 2026)

The demo screen is **Demo Ready** only. Plans (Starter $19.99 / 100 credits / AI budget $2.50, Professional $39.99 /
250 / $5, Business $69.99 / 500 / $10), credits per feature and warnings are **preliminary**, not the final
commercial model. Users see credits; the platform admin sees dollars. Today's server (`lib/aiGuard.ts`) meters every
paid AI route with a fixed estimated dollar cost per call and a monthly dollar limit per account; it is a protected
area and is not changed by the demo.

Production Ready only when all hold (each step needs the owner's approval — AI cost control, database, admin rights):

1. The real provider cost of every AI request is recorded (tokens in / out, audio seconds, images, model) from the
   provider's response — not an estimate fixed in code.
2. A versioned catalog of model prices; each recorded cost names the catalog version it was priced with.
3. Credits are reserved atomically together with the limit check (one database operation), then settled with the
   actual amount after the reply.
4. No double charge and no double run of a repeated request: each request carries an id; a retry with the same id
   reuses the first result or reservation.
5. Stuck reservations (a request that never finished) are released automatically after a time limit.
6. The platform's cost and the user's credits are kept apart. A request that failed for the user may still have cost
   the platform money: returning the user's credits never deletes the record of the platform's real cost.
7. Limits on tokens per reply, file size per upload and length of voice sessions, per feature.
8. Daily maximums for the expensive features (picture of the finished room, live translator).
9. A total monthly AI budget for the platform and a server-side AI kill switch (stops every paid AI call at once).
10. The admin is notified of unusual usage (a company far above its normal rate, a sudden spike, repeated failures).
11. Protection against overspending even when the accounting system is unavailable: expensive features fail closed;
    cheap ones run only under a small per-account allowance held in a second store. The provider's own budget alerts
    are a last warning only, never the mechanism that stops spending.
12. An append-only journal of every credit operation (grant, reserve, settle, release, refund, purchase, expiry).
13. Company data isolation: usage, credits and costs of one company are never visible to another (two-account tests).

Later, each its own approval: buying extra credits (Stripe, one-time; monthly allowance used first, bought credits
after; expiry) and moving to a bigger plan. Reuse: the credits rules in `lib/aiCredits/core.ts` name no business,
so a later separate cleaning-company app can bring its own catalog and reuse them; that app is not built in this
repository.

## S01 sign-in — production-ready conditions (12 December 2026)

The demo screen is **Demo Ready** only. Authorization is a protected area: every step needs the owner's approval.

1. The screen calls the existing sign-in unchanged — `supabase.auth.signInWithPassword`, `signInWithOtp` (existing
   accounts only), `resetPasswordForEmail`, `signUp`, `signInWithOAuth` on the web and `NativeOAuthController`
   (Authorization Code + PKCE) in the iPhone app; no new sign-in code, no token handling in the screen.
2. Apple and Google buttons use the providers' official button artwork and wording (the demo shows plain text).
3. In the iPhone app the Apple and Google buttons show only in builds with the PKCE bridge (today's rule).
4. The new password rule is the sign-in service's own setting, not the demo's 8 characters.
5. The e-mail link gives **the same answer for every e-mail**, registered or not (owner, 12 Dec 2026). Today the
   server asks with `shouldCreateUser: false` and shows the error for an unknown e-mail, which tells that it has no
   account; the connected screen must show one neutral answer ("if this e-mail has an account, a link is on its
   way"). The server code is not changed until this step is approved.
6. Errors in the four languages from the service's answers; rate limits and a closed account have their own words.
7. Face ID / password manager fill keeps working; e-mail links, password reset and returning from Apple / Google
   go to quotemaister.com (redirect list unchanged).
8. Device tests: sign in, sign out, Apple, Google, cancel half-way, no internet, e-mail link, reset (iPhone and web).

## Technical debt

1. **One module for the price of the client's choice.** The rule "option total + chosen optional items; deposit as a
   percentage of that sum" exists twice: `quoteWithOptions` in `lib/sharedQuote.ts` (current application) and
   `priceOfChoice` in `lib/v2/dto.ts` (2.0). The owner approved the three-line copy as temporary on 11 December 2026,
   guarded by `tests/unit/v2_client_estimate.test.mjs`, which compares the two on every combination of the sample and
   on 300 random choices. To do before Phase 3 (connection): move the rule into one independent module without
   database, network or profile-cache access, used by both applications; the formula itself does not change. This
   touches the financial formulas of the current application, so it needs the owner's approval first.
2. **Two display rules that live in screen components.** `scheduleStatus` (payments close the stages in order) is
   exported from `components/PaymentSchedule.tsx`, and the "estimate → receipts" figures are computed inside
   `components/MaterialsCompare.tsx`. 2.0 copies them in `lib/v2/projectMoney.ts`; `tests/unit/v2_project_money.test.mjs`
   compares the schedule copy with the original on every sample project and 300 random schedules, and checks that
   the component still contains the materials formulas the copy follows. To do with item 1: move both into
   `lib/statement.ts` unchanged and use them from both applications (needs the owner's approval).
3. **Small screen rules copied in the second project-money PR.** The client-decisions history rule
   (`components/ClientDecisions.tsx`), the store list and map search (`components/StoreLinks.tsx`) and the import's
   store-from-file-name rule (`components/StoreImport.tsx`) live in screen components; `lib/v2/receiptTools.ts`
   copies them and `tests/unit/v2_receipts.test.mjs` checks the originals still contain the same lines. Move them
   into `lib/` with item 2.
5. **Room-plan helpers still inside components.** FloorDraft's geometry moved to `lib/floorGeo.ts` (C06) and the area
   formulas into the geometry core (`lib/geometry/measure.ts`, `roomAreas` now reads them). RoomDraw's save step and
   RoomSketch's resize keeping openings in place are still inside their components; move them onto the core (with
   tests) when the 2.0 plan takes over those parts. `lib/v2/roomPlan.ts` and `lib/v2/roomFit.ts` keep their own
   copies of the shape helpers until PR B moves C05 / C06 onto the core and removes them.
6. **Bathroom areas in the estimate parser.** `lib/bathroomGeometry.ts` keeps its own formulas (see "QuoteMaister
   Geometry Engine" above). Unify with the core only with the owner's approval.
4. **The labor price-list rescale lives in a screen component.** `components/Onboarding.tsx` scales every labor rate
   by "rate / 95" when it saves (once, only if no price list exists). Before S02 is connected, move it into the shared
   formulas module (item 1) with confirmation, preview and protection of hand-set prices (S02 conditions 4–6). Needs
   the owner's approval: financial formula.

## Open questions

1. Hybrid pricing rule; whole-dollar rounding; per-trade labor rates.
2. Test environment: sign-in methods, whether it needs its own TestFlight build, who gets test accounts.
3. Final plans, prices and limits of the subscription (the three-plan table above is only a proposal).
4. When the repository becomes private.
5. Items of the AI, commercial and Super Admin plans agreed elsewhere and not yet written in this file.

**Stage C3c residual risks (owner, 14 December 2026, recorded at the approval of C3c); the earlier risks remain:**
- **Wall opening reveals** are not measured (Q4: no wall thickness in the model) — listed, never assumed.
- **Niches:** occupied volume and net air of a room with a niche are unavailable; only `known` / `atMost` (upper bound).
- **Unresolved partitions** make the floor, ceiling or wall they reach unavailable — large parts of complex rooms.
- **`Math.max(0, …)` in the C3b.2 exposed-surface helpers** (`lib/geo/measure/surfaces.ts`) stays as approved and
  unchanged — a documented risk for the independent audit (a negative result there would be hidden, not reported);
  C3c itself never clamps.
- **Shared author of the room oracle and the engine** — part of the mandatory independent audit.

**CI: unit tests in their own job (owner, 14 December 2026):** cause of the `web` timeouts — `npm run test:unit` grew
to 11–18 minutes (runner speed varies; the geometry suites C1–C3b.2 dominate) and, with typecheck, lint and three builds,
passed the 20-minute limit of `web` three times. Fix: a parallel job `unit` (30 minutes, the same command, nothing
skipped); `web` keeps 20 minutes for typecheck, lint and builds. Required checks: `unit`, `web`, `sql`, `mobile`,
`secrets` — the repository has no branch protection yet; `.github/rulesets/v2-geometry-engine.json` is prepared for the
owner to import (Settings → Rules → Rulesets → Import), with no bypass actors. Before production: confirm CI timing
stays stable with C3c added.

**Stage C4 — comparison with the formulas in use (owner, 14 December 2026; merged — PR #56, merge `6a18625`).** Synthetic data
only (5 000 clean random rooms, every Stage B generator room that migrates, 11 scenarios, generated texts); report
`docs/QM2-GEO-C4-REPORT.md`, regression counts `tests/unit/geo/c4Expected.json`. No `new-suspect`, no unexplained
difference. Nothing under `lib/` or `app/` changed. Findings in the formulas in use (legacy-error, recorded, **not
fixed** — each fix needs the owner's approval):
- F1 takes a partition end within its thickness of the room's outline for an end on a wall (wall area and end lost);
  it skips glass, so a glass edge on a wall stays in the paint area; it counts the hidden strips and ends at T / L / X
  junctions; it counts a doorway that reaches a partition's end, or is wider than the partition, in full.
- F1's per-wall table (A–D) uses the full length or width: wrong for a drawn outline and for walls with a niche or a
  cut corner; an opening without a wall letter is put on wall A wherever the sketch draws it.
- F1 lets an implausible count (2⁶⁰, negative, infinite) multiply an opening; a partition thickness stored as text
  makes its wall totals NaN.
- F6 / F7 read only the first group of doors and of windows, not a door written without a count, and read every number
  as ft when a text mixes ft and inches; F5 reads a height in inches as ft in a mixed text, and assumes a 30" shower
  depth.
- **Defect D15 (separate): F7 (`app/api/parse-estimate/route.ts`, `calculateRoomAreas`) does not read the Ukrainian
  height word «висота» / «стеля»** — both height patterns use `\w`, which does not match Cyrillic, so a Ukrainian room
  text gets no verified areas at all; F6 (calculator) has a third pattern that reads it. Not fixed (owner's approval).
- Polish and Spanish dimension texts are read by none of F5 / F6 / F7; F5 reads a shower size only after "shower".
  Regression baseline for the future fix, all four languages (EN, UK, PL, ES): `tests/unit/geo/c4Lang.mjs` — today's
  outcomes are stored; the target is "read" for every case. The full defect list D1–D18: report §1a.
- F5 takes a fixed 20 sq ft for the door; `paint_room_floor_sqft` derives the walls from the floor with a fixed
  384 / 144 ratio — semantics, to be replaced by drawn rooms on integration (recommendation only).
Residual risks of C4: the migration answers questions with their first option (synthetic) — such differences are
`missing-parameter`, not verdicts; causes that cannot arise on the migration path (overlapping openings) are in the
registry but never compared; the C4 classification shares its author with the engine — part of the mandatory
independent audit; missing quantities (linear runs, shower zone, niche insides, survey totals) are listed, not built.

**Geometry Engine: all 11 planned stages complete (owner, 14 December 2026) — this is not production-ready.** The three
production gates stay open (T height, runtime checks, independent audit); no screen, calculator or AI prompt uses the
engine yet; it has run on synthetic data only; D1–D18 stay documented and unfixed. Next: the master integration plan
(`docs/QM2-GEO-INTEGRATION-PLAN.md`), only a plan until approved — and not a permission to implement: every step needs its
own approval. Order: G2 before any demo integration (plan `docs/QM2-GEO-G2-PLAN.md`), the G3 audit in parallel; G1
and G3 before any real data.

**Mandatory before a commercial launch (owner, 14 December 2026):** one multilingual dimension reader for EN, UK, PL
and ES; F5 / F6 / F7 on it, so they cannot differ; correct reading of mixed ft and inches; regression tests of all 22
language checks (`tests/unit/geo/c4Lang.mjs`) plus boundary cases. Changes formulas that set money quantities — owner's
approval per PR.

