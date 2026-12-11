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
- **Defects fixed**: buttons lost their styles (merged); CSV delimiter with a blank first line (PR #10, open).

## Phase 1 — complete the design (next)

Design work only, sample data only, branch `redesign-v2`.

1. Native Apple pass over every existing screen (master spec, section 4).
2. A designed place for each of the 29 functions that had none, and a full screen for each of the 21 that are only
   a menu row (`FEATURE_INVENTORY.md`, "Plan" tables). Suggested order: estimate (E04, E05, E07, E10, E14–E16, E20)
   → project money (P04–P07, P12, P14, P16, P19, P23–P25, P27) → team (W08, W13, W15) → links and account (C04,
   S01, S02, S05, S11, S12) → tools that are menu rows today.
3. Regional Price Calculator: remove the invented sample price book; "no source connected" state for the regional
   and hybrid modes; company prices, price history and manual editing shown.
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

The lists below contain what is recorded in this repository and in the working notes. **Anything agreed only in a
ChatGPT conversation and not written down here is missing** — ChatGPT or the owner should add it by an issue
(`docs/AI-TASK-HANDOFF.md`) so it is not lost.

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

### Commercial model

Recorded today:

- Sold by subscription to other contractors; the current code has a 14-day trial from registration, then an
  active Stripe subscription; promo codes; the first testers get the first month free.
- The subscription runs through the owner's existing Stripe account for now; a separate account may come later.
- Sign-up and set-up have to be simple for contractors who are not technical.
- Reliability before growth: self-signup, App Store and wider billing open after the app is proven reliable.

To decide (owner): the plans and prices; what each plan includes (helpers, AI usage, storage); annual billing;
what happens to data when a subscription ends; refund and cancellation rules; taxes; the legal entity that sells.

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

## Open questions

1. Hybrid pricing rule; whole-dollar rounding; per-trade labor rates.
2. Test environment: sign-in methods, whether it needs its own TestFlight build, who gets test accounts.
3. Plans and prices of the subscription.
4. When the repository becomes private.
5. Items of the AI, commercial and Super Admin plans agreed elsewhere and not yet written in this file.
