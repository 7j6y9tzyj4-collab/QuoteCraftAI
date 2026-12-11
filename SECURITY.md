# Security policy and protected areas

## Reporting a problem

Report a vulnerability privately to the repository owner (GitHub: @7j6y9tzyj4-collab). Do not open a public issue
with exploit details and do not include client data in a report.

## Protected areas

A change in these paths needs the owner's explicit approval **before** it is written, is never part of an automatic
fix round, and is never deployed by an agent. An agent does not merge it either; the single exception is
`AGENTS.md` rule 1a (a merge into `redesign-v2` on the owner's direct command), and only when the owner has also
approved that protected change directly, not through GitHub (rule 1b).

| Area | Paths |
|---|---|
| Production and `main` | the `main` branch, Vercel production, any production configuration |
| Database: SQL, RLS, Supabase | `supabase/**`, `lib/supabase.ts`, `lib/supabaseAdmin.ts`, `tests/sql/**` |
| Authentication: OAuth, PKCE, sessions | `lib/nativeOAuth.ts`, `lib/oauthRules.ts`, `lib/cacheOwner.ts`, `mobile/oauth*`, `mobile/App.tsx`, the sign-in code in `components/QuoteCraftApp.tsx` |
| GPS, geofencing, working hours | `app/api/worker-geo/**`, `app/api/worker/**`, `app/api/owner-geo/**`, `mobile/geo.ts`, `mobile/ownerGeo.ts`, `components/HoursCalendar.tsx`, `components/WorkerInbox.tsx` |
| Stripe, subscriptions, payments | `app/api/billing/**`, `app/api/stripe-webhook/**`, `app/api/pay/**`, `lib/stripe.ts`, `lib/billing.ts`, `components/Subscription.tsx` |
| Financial formulas and records | `components/PaymentsScreen.tsx`, `components/CrewOwed.tsx`, `components/PaymentsDue.tsx`, `lib/clients.ts`, estimate and price calculation in `lib/` |
| Company (tenant) data isolation | every query filter by user / tenant, RLS policies, `lib/v2/dto.ts`, `lib/v2/portalData.ts` |
| Super Admin and administrative rights | `lib/supabaseAdmin.ts`, `components/FeedbackAdmin.tsx`, any service-role use, any role or permission check |
| Personal links of clients and workers | `app/q/**`, `app/w/**`, `app/e/**`, `app/api/share-link/**`, `app/api/quote-*/**`, `app/api/signoff-sign/**`, `lib/clientLink*.ts`, `lib/clientPortal.ts` |
| API keys and secrets | environment variables, GitHub Secrets, Vercel / Supabase / Stripe / Apple settings — never in the repository |
| Backups | `app/api/cron/backup/**`, `lib/backupTables.ts`, `components/BackupPanel.tsx`, backup storage buckets |
| Outbound requests | `lib/safeFetch.ts`, `app/api/receipts-mail/**` |
| Production deployment | Vercel projects and domains, `.vercelignore`, `next.config.*` |
| App Store and TestFlight release | `mobile/app.json`, `mobile/eas.json`, the iOS workflow in `.github/workflows/` |
| Automation and its rules | `.github/**`, `AGENTS.md`, `CLAUDE.md`, `SECURITY.md` |

## Invariants

1. **Tenant isolation.** Every row belongs to one account; every query is filtered by the authenticated user and
   enforced by RLS. A worker link or client link opens only what was shared with that worker or client.
2. **Identity by id.** Clients, workers and records are matched by id, never by name.
3. **No secrets in the repository or in CI.** CI runs with placeholder values. Production keys exist only in the
   hosting provider's settings. Agent keys, if ever used, live only in GitHub Secrets.
4. **Portals get DTOs.** Worker and client views receive allow-listed fields built on the server after an access
   check; hiding a field in the interface is not protection.
5. **Money.** Financial records are written atomically and idempotently; amounts are verified on the server.
6. **Outbound URLs** go through `lib/safeFetch.ts`.
7. **The `/v2` preview** uses invented data only and reaches no API, database or production host.

## What automation may never do

Merge to `main`, deploy to production, apply migrations to production, read or export production data, change the
protected areas above without approval, add or call a paid API without approval, disable a check.
