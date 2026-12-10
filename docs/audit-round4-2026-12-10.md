# QuoteMaister — audit round 4 (changes on top of 0317b1a)

Compare with **`0317b1aef9fe9bc6d823ef4dc5b33726116834a6`**. Production (`origin/main` cf21a4b) not changed. No design change, no feature removed, no customer/financial data deleted.

## P0-1. Helper hours / receipts / photos can no longer be lost — `lib/inboxApply.ts`, `components/PaymentsScreen.tsx`, migration `20261210180000_audit_round4.sql`
Before (0317b1a): `applied_at` was set when the rows were claimed, i.e. before the save to Supabase was confirmed → offline / app killed / CAS failure lost the records.
Now (lease + verify):
1. `claim_inbox(600)` — sets `claimed_at` (10-min lease) on the owner's unapplied rows only (RLS + `auth.uid()`); a second device gets nothing while the lease is active.
2. `applyRows()` — idempotent: every entry keeps the inbox row id (`hours` → row id, receipt/photo → payload id or row id); entries already present are not added again.
3. `saveCloud()` now returns `true` only if every changed project was stored without error and without unresolved CAS conflict.
4. The app re-reads the account and keeps only entries that are really there.
5. `finish_inbox(ids)` marks only those as applied; everything else → `release_inbox(ids)`; rows for missing projects are released, never silently marked.
6. Failure → message "nothing lost, will retry", automatic retry after 60 s and on returning to the app; a killed app leaves a lease that expires after 10 min, then the idempotent apply finishes the job without duplicates.
7. `reopen_shift` now also refuses rows claimed in the last 15 min, so the server never deletes hours the owner's app is processing.
Tests: `tests/unit/round4.test.mjs` (offline save, CAS failure, crash before finish + lease expiry, save overwritten by another device, verification read failure, receipt without own id) and `tests/sql/round4_inbox_push_links.sql` (claim/lease/finish/release, other account cannot claim/finish, expired lease re-claimable, reopen vs claimed row).

* **Same pattern fixed for receipts from e-mail** (`mail_receipts`, not in the request): `persistConfirmed()` waits for the confirmed save, re-reads the account and marks only receipts that are really there (`.is("applied_at",null)` guard); otherwise they stay pending and are retried (duplicate detection prevents doubles).

## P1-2. No automatic rebinding of public links by name — `lib/clientLinkPick.ts`, `lib/clientPortalRules.ts`, `lib/clientPortal.ts`, `lib/clientLink.ts`
* `pickPortalLink()` — with a clientId: only a link with the same clientId (otherwise a new link); without clientId: only an unpinned link with the same name, and it is **never stamped** with a clientId.
* `belongs()` — a pinned link shows only records with its clientId; an unpinned link shows only **unpinned** records with the same name. A record pinned to a client is never visible through an old name-only link (covers "client deleted, new client with the same name").
* All new public links now carry `clientId` (estimate, change order, invoice, sign-off, bundle, portal); new projects get `clientId` when the name identifies exactly one client.
* One-time migration pinned existing links: by project (`sid` → project's clientId) or by name only when exactly one client has that name **and that client existed before the link was created**. Result: portals 3/3, invoices 10/10, change orders 6/6, bundles 3/3, 3D 3/3, estimates 10/14 (the 4 left unpinned: 2 accepted, 1 without a name, 1 for a client without a portal — none disappears from a working portal).
* Verified on the preview: all 3 portals show exactly the same items as before (4+12, 1+1, 3+0).

## P1-3. GPS: unverified events, thresholds — `lib/geoCheck.ts`, `mobile/geo.ts`, `app/api/worker-geo/route.ts`
* `verified` = fresh fix (≤ 5 min from the event, `fixAt` sent by the app) **and** accuracy ≤ 200 m **and** distance ≤ radius + accuracy + 150 m.
* `rejected` (422, no shift) only with a fresh, accurate fix farther than radius + accuracy + 1000 m.
* Everything else (no coordinates, stale or inaccurate fix, offline-queued events, intermediate distance) is accepted and stored as `worker_shifts.start_verified = false`; the hours record gets "⚠️ arrival not confirmed by coordinates".
* Why: iOS region events can arrive minutes late and queued offline; a stale fix can legitimately be kilometres away (driving in). Rejecting those would lose real hours, so they are flagged instead of blocked. The previous 400 m / 500 m allowances applied to *any* fix; now the generous margin applies only to flagging, and rejection needs a fresh, accurate fix.
* The app now requests a fresh position (8 s) and falls back to the last known one (≤ 2 min), sending `fixAt`; fixes without accuracy are not trusted.

## P1-4. Push ownership atomic — migration, `app/api/push/route.ts`, `app/api/worker/route.ts`
* `claim_push_endpoint()` (owner path, Expo and Web Push) and `claim_worker_push()` (helper path): one advisory lock per token/endpoint shared by both paths, all checks and writes in one transaction, every outcome returned as a status the routes map to 200/403/409/503; any DB error → 503.
* Expo: another account can take a token only from the same device (device-id hash); a token used by another owner's helper → 409; helper path refuses tokens owned by another account and the owner's own phone.
* Web Push: another account can take an endpoint only with the same browser keys; the stored subscription is reduced to endpoint + keys.
* `lib/pushClaim.ts` (round 3 JS rule) removed — the SQL functions are the single source of truth; tested in `round4_inbox_push_links.sql`.

## P1-5. Rate limiting — `lib/rateCore.ts`
Allowed only when the RPC answers exactly `true`; `false` → limited; `null`, strings, numbers, objects, errors, exceptions → error (deny / 503 for GPS). Tested.

## 6–9. Verification
| Check | Result |
|---|---|
| Unit tests (5 files) | CAS ✅ · redact+merge ✅ · safeFetch 38 ✅ · round3 41 ✅ · round4 33 ✅ |
| SQL `round4_inbox_push_links.sql` | ✅ in a rolled-back transaction together with the migration; migration then applied |
| HTTP security suite on preview 06f63ba | ✅ 33/33, no side effects |
| Public pages on preview | ✅ all kinds render, portal contents unchanged |
| CI (typecheck, lint, tests, production build, iOS typecheck) on 06f63ba | ✅ success |
| Lint | 0 errors, 62 warnings (all pre-existing) |
| TestFlight | build from this branch (see report message) |

## Still open
* Real-phone check of GPS/push after merge (helper back next week); `GEO_REQUIRE_DEVICE` / `PUSH_REQUIRE_DEVICE` after all helpers update.
* Device id is still app-generated; binding is first-come (owner notified). Owner-approved pairing would need a UI change.
* 62 pre-existing lint warnings. Stripe Connect — separate phase.
