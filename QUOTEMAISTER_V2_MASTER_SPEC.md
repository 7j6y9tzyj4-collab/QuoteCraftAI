# QuoteMaister 2.0 — master specification

The single description of what QuoteMaister 2.0 is, what it must keep, and how work on it is accepted. Claude, Codex
and ChatGPT read this file together with `AGENTS.md` (rules), `SECURITY.md` (protected areas),
`FEATURE_INVENTORY.md` (what exists today) and `ROADMAP.md` (order of work). When this file and a task disagree,
stop and ask the owner.

Status: **draft for the owner's approval**, 11 December 2026. Nothing in it is approved until the owner says so in
the pull request.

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

## 4. Design system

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

The current application has Ukrainian with automatic English. Replacing that with the four-language dictionary is a
`changed` item awaiting the owner's decision (inventory S06).

## 6. Pricing

The Regional Price Calculator follows `docs/QM2-PRICING-ENGINE-SPEC.md`: versioned price book, regions resolved from
the address, company settings (hourly rate, minimum, markups, overhead, margin, trip fee), three modes (regional,
company, hybrid shown side by side without averaging). Today it runs on an invented sample book.

Open decisions: the hybrid rule; the first real price source and its licence; whole-dollar rounding; per-trade labor
rates.

## 7. Connecting real data (not started; each step needs the owner's approval)

1. Read-only first: a `/v2` screen reads through a server function that verifies the session or link, queries under
   RLS, and maps rows to a DTO. No writes.
2. Then writes, one area at a time, reusing the current application's server routes and their protections
   (revision compare-and-swap, idempotency, rate limits). No new formulas.
3. Each area ships behind a switch, with the old screen still reachable, and is tested with two independent
   accounts for tenant isolation.
4. Authorization, GPS, Stripe and SQL are not changed as a side effect of a screen. If a screen needs such a change,
   it is a separate task with its own approval.

## 8. How work is accepted

- Claude develops on a branch and opens a pull request against `redesign-v2`. Codex reviews every push. ChatGPT
  reviews architecture and release readiness. The owner decides and merges.
- At most three automatic fix rounds per task; then the owner decides.
- Before every push: `npm run typecheck`, `npm run lint`, `npm run test:unit`, `npm run build`, results reported
  exactly; a check that was not run is reported as not run.
- A pull request that proposes replacing a current screen carries the parity checklist for that screen.
- Nobody but the owner merges, deploys, applies a migration to production, reads production data, or adds a paid
  service.

## 9. Definition of done for 2.0

- Every row of `FEATURE_INVENTORY.md` is `same`, or `changed` / dropped with the owner's recorded decision.
- Existing links and documents open; stored data is unchanged or migrated under an approved plan with a rollback.
- Tenant-isolation, concurrency and regression tests pass; a real-device checklist is recorded (iPhone app: sign-in,
  GPS shift, push, offline).
- Independent audit by ChatGPT has no open P0 or P1.
- The owner approves the switch-over and can roll it back.

## 10. Out of scope for 2.0

Stripe Connect for contractors' own client payments (`docs/stripe-connect-design.md`) — a separate commercial
phase. A licensed market price database — after the owner chooses a source.
