# QuoteMaister 2.0 — master specification

The single description of what QuoteMaister 2.0 is, what it must keep, and how work on it is accepted. Claude, Codex
and ChatGPT read this file together with `AGENTS.md` (rules), `SECURITY.md` (protected areas),
`FEATURE_INVENTORY.md` (what exists today) and `ROADMAP.md` (order of work). When this file and a task disagree,
stop and ask the owner.

Status: first version merged into `redesign-v2` on 11 December 2026 at the owner's instruction. Section 3a records
the owner's decisions of that day. Later changes go through a pull request like any other.

## 1. Product

QuoteMaister is an application for a small renovation contractor: estimates, client approvals, project money,
helpers' hours and receipts, and a client portal. It runs in production today for one company and is being prepared
to be sold to other contractors by subscription.

Version 2.0 is a **redesign of the interface**, not a rewrite of the business logic. The current application's
calculations, data, links and integrations stay; they get new screens.

## 2. Three portals

| Portal | Who | Reached by | Must never show |
|---|---|---|---|
| Owner | the contractor | sign-in | another company's data |
| Worker | a helper | personal link | client prices, contract sums, profit, other helpers' pay, projects he is not assigned to |
| Client | the customer | personal link | costs, margins, helpers' hours and pay, other clients' data |

Screens in the preview today (`app/v2`): Owner — Home, Projects, Project details, Estimates, New estimate (request and
result), Clients, Client profile, Payments & Finances, More, Regional Price Calculator. Worker — Home, Jobs, Hours,
Receipts, More. Client — Overview, Documents, Document, Payments, Photos.

## 3. Principles

1. **Full Feature Parity.** A current screen is replaced only when every function it has is present and working in
   the new one, or the owner has recorded a decision about the difference (`AGENTS.md`). `FEATURE_INVENTORY.md` is
   the checklist.
2. **Existing data keeps working.** No migration, renaming or reformatting of stored records without an approved
   plan and a rollback. Existing worker links, client links and shared documents keep opening.
3. **Protected areas change only with the owner's explicit approval** (`SECURITY.md`): production and `main`; SQL,
   RLS, Supabase; OAuth, PKCE and authorization; GPS, geofencing and hours accounting; Stripe and financial formulas;
   subscriptions and payments; tenant isolation; admin rights; personal links; keys and secrets; backups; deployment;
   App Store and TestFlight releases.
4. **The new version lives beside the old one** under `/v2` on branch `redesign-v2`, with sample data only, until
   the owner approves a connection to real data.
5. **Isolation by construction.** Worker and Client pages receive a DTO built on the server after an access check
   (`lib/v2/dto.ts`, `lib/v2/portalData.ts`); a field that is not in the DTO is not in the page. Clients are matched
   by `clientId`, never by name.
6. **Money is exact.** Amounts are computed in integer cents; USD and US units in every language. No label promises
   more than the number means ("gross profit", not "net profit", while overhead and taxes are not included).
7. **Nothing invented is shown as real.** Sample prices are labelled as samples; no market price source is connected
   without the owner's approval and a licence (`docs/QM2-PRICING-ENGINE-SPEC.md`, `docs/QM2-PRICE-SOURCES-UK.md`).
8. **One source of geometry.** Every room size, outline, door, window, partition, niche and area comes from the
   QuoteMaister Geometry Engine (`lib/geometry/`, `ROADMAP.md`): exact inches, rounding only for display, one Undo /
   Redo, confirmation before anything is removed or resized. No tool keeps its own geometry or area formula.

## 3a. Owner's decisions (11 December 2026)

1. **All 97 functions of the current application are kept.** None is removed without the owner's separate
   permission. Each of the 29 functions that had no place in the preview gets one (`FEATURE_INVENTORY.md`, "Plan").
2. **Languages:** English, Ukrainian, Polish, Spanish — approved. Automatic translation of work content, documents
   and messages is kept.
3. **Appearance:** Light / Dark / System — approved. The interface is as close to native Apple conventions as
   possible.
4. **Regional Price Calculator:** approved. No invented regional factors or prices. The contractor's own prices,
   the price history and manual editing are kept.
5. Changes to `main`, production, the working database, authorization, RLS, Stripe, GPS and the other protected
   areas still need a separate approval each time.
6. Approvals of protected changes through GitHub comments are not sufficient until the owner and the AI agents
   have separate GitHub accounts.
7. The next stage is completing the design of all 97 functions with maximum reuse of the existing code; proven
   server logic is not rewritten without need.

## 4. Design system

**Direction: native Apple.** The interface should feel like a system app on iPhone, iPad and Mac: system font and
Dynamic Type sizes, grouped lists as in Settings, large titles, bottom tab bar with at most five tabs, sheets for
short tasks, standard gestures and wording, SF-style line icons, no custom controls where a system pattern exists.
One primary action per screen; nothing important hidden deep in menus.

Defined in `app/v2/v2.css`, scoped under `.qm2`. Accent blue; light and dark themes plus "System"; cards with
16–20 px radii; system font; Lucide icons; touch targets at least 44 × 44; text contrast at least 4.5 : 1 in both
themes (unit-tested on the tokens); bottom tab bar on phones, sidebar from 900 px. Sheets trap focus, close on
Escape and return focus. Details: `docs/QM2-REDESIGN.md`.

Not verified yet: VoiceOver and Dynamic Type on a real iPhone.

## 5. Languages

Interface: English, Ukrainian, Polish, Spanish (US). Every string has a permanent id; each portal remembers its own
language; `?lang=` selects one from a link. Names, addresses, notes and document lines are never machine-translated
by the interface. A document has its own language, chosen separately.

Not localized yet (needs server work and a separate approval): PDF documents, AI estimate output, push text.

Approved (inventory S06). What must not be lost from the current application: **automatic translation of content** —
work items and notes to the client's language, the scope for a helper in his language, change orders, the
accompanying message to a client (`api/translate`, `api/client-message`, the helper portal's scope translation).
Interface language and content translation are separate things: the first comes from the dictionary, the second
stays an automatic server function.

## 6. Pricing

The Regional Price Calculator follows `docs/QM2-PRICING-ENGINE-SPEC.md`: versioned price book, regions resolved from
the address, company settings (hourly rate, minimum, markups, overhead, margin, trip fee), three modes (regional,
company, hybrid shown side by side without averaging).

Approved with conditions (inventory E21):

- **No invented regional factors or prices.** The invented sample book has been removed from the preview (QM2-001). Until a
  licensed source is approved, the regional and hybrid modes say that no price source is connected, and the
  calculator works from the company's own prices.
- **The contractor's own price list stays the base** (E19): edited by hand, raised by a percentage with rollback.
- **Price history stays** (E20): what was charged for each kind of work in past estimates.
- Every calculated line can be edited by hand (E08).

Open decisions: the hybrid rule; the first real price source and its licence; whole-dollar rounding; per-trade labor
rates.

## 7. Connecting the existing server logic (not started; each step needs the owner's approval)

The full plan is `docs/QM2-CONNECTION-PLAN.md`. In short:

1. Three environments: the public demo (static, invented data, no server), a new isolated test environment
   (separate Supabase and Vercel projects, synthetic seed data, Stripe test mode), and production. Real client data
   never reaches the first two.
2. One data interface with two sources — demo and Supabase — so screens do not change when the source changes.
3. Read-only first, then actions one area at a time through the existing API routes and their protections. No new
   formulas, no new authorization logic.
4. Production comes last, for the owner's account first, behind a switch, with the old screens still reachable.
5. Authorization, GPS, Stripe and SQL are not changed as a side effect of a screen.

## 8. How work is accepted

- Tasks arrive as GitHub issues (`docs/AI-TASK-HANDOFF.md`) or from the owner directly.
- Claude develops on a branch and opens a pull request against `redesign-v2`. Codex reviews every push. ChatGPT
  reviews architecture and release readiness. The owner decides and merges. Claude merges only into
  `redesign-v2`, only on the owner's direct command naming the pull request, after CI and Codex are clean
  (`AGENTS.md`, hard rules 1, 1a). No automatic merge.
- At most three automatic fix rounds per task; then the owner decides.
- Before every push: `npm run typecheck`, `npm run lint`, `npm run test:unit`, `npm run build`, results reported
  exactly; a check that was not run is reported as not run.
- A pull request that proposes replacing a current screen carries the parity checklist for that screen.
- Apart from that one case, nobody but the owner merges; nobody but the owner deploys, applies a migration to
  production, reads production data, or adds a paid
  service.

## 9. Definition of done for 2.0

- Every row of `FEATURE_INVENTORY.md` is `same`, or `changed` / dropped with the owner's recorded decision.
- Existing links and documents open; stored data is unchanged or migrated under an approved plan with a rollback.
- Tenant-isolation, concurrency and regression tests pass; a real-device checklist is recorded (iPhone app: sign-in,
  GPS shift, push, offline).
- Independent audit by ChatGPT has no open P0 or P1.
- The owner approves the switch-over and can roll it back.

## 10. After 2.0

Planned in `ROADMAP.md`, each as its own phase with its own approval: the built-in assistant and other AI
functions, the commercial model (plans, self-signup, Stripe Connect — `docs/stripe-connect-design.md`), Super
Admin, the App Store release, a licensed market price source.
