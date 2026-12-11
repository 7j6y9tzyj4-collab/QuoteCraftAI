# Security policy and protected areas

## Reporting a problem

Report a vulnerability privately to the repository owner (GitHub: @7j6y9tzyj4-collab). Do not open a public issue
with exploit details and do not include client data in a report.

## Protected areas

A change in these paths needs the owner's explicit approval **before** it is written, is never part of an automatic
fix round, and is never merged or deployed by an agent.

| Area | Paths |
|---|---|
| Database schema, RLS, SQL functions | `supabase/**` |
| Authentication, sessions, OAuth / PKCE | `lib/supabase.ts`, `lib/nativeOAuth.ts`, `lib/oauthRules.ts`, `lib/cacheOwner.ts`, `mobile/oauth*`, `mobile/App.tsx` |
| GPS and time tracking | `app/api/worker-geo/**`, `app/api/worker/**`, `mobile/geo*` |
| Payments, Stripe, billing | `app/api/billing/**`, `app/api/stripe/**`, `app/q/**`, `components/Subscription.tsx` |
| Financial records and calculations | `components/PaymentsScreen.tsx`, `components/CrewOwed.tsx`, `lib/clients.ts`, `lib/clientLink*.ts`, `lib/clientPortal.ts` |
| Outbound requests | `lib/safeFetch.ts`, `app/api/receipts-mail/**` |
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
