# QuoteMaister — audit round 3 (fixes on top of d5de774)

Base for comparison: **`d5de7744315feaaefba8e24c51fc2409a488f423`** (previous re-audit package). All changes below are new commits after it.
Not merged; production (`origin/main` cf21a4b) unchanged. No design change, no feature removed, no customer/financial data deleted.

## 1. Expo push-token rebinding — `app/api/push/route.ts`, `lib/pushClaim.ts`, `components/PushSetup.tsx`
Before: `upsert(onConflict: endpoint)` let any signed-in account take over another account's iPhone token (and its notifications).
Now:
* decision function `expoClaim(existing, uid, deviceHash)`: new → insert; same account → refresh; another account → **409**, except the same phone (same device-id hash stored with the token) signing into another account;
* a token used by another owner's helper link → 409;
* no upsert race: insert only when the row does not exist, otherwise a conditional update scoped to the current owner; unique violation → 409;
* rate limit 20/hour per account; the iOS wrapper now sends its device id with the token (stored as sha256 only).

## 2. Legacy client-portal link rebinding — `lib/clientLink.ts`, `lib/clientLinkPick.ts`
Before: a legacy link (name only, no `clientId`) was adopted by any client with that name and then stamped with that client's id.
Now `pickPortalLink()`: a link with a `clientId` is reused only for that client; a legacy link is adopted only if the account has **no more than one client with that name**; otherwise a new link is created. Revoked/expired links are never reused; a link carrying another `clientId` is never taken.

## 3. Atomic GPS device binding — migration `20261210160000_audit_round3.sql`, `app/api/worker-geo/route.ts`, `app/api/worker/route.ts`
* `bind_geo_device(token, sha256)` (SECURITY DEFINER, not callable by users): `UPDATE … WHERE geo_device IS NULL AND NOT revoked RETURNING`, else returns the current value. First device wins under a row lock; the loser gets 403.
* Only `sha256(device id)` is stored (`lib/geoCheck.ts deviceHash`); existing plaintext values are converted by the migration (0 real links were bound).
* The owner gets a push when a helper link is bound to a phone (visible takeover attempt).
* Same function used for the helper push-token path.

## 4. GPS authentication + coordinate validation — `lib/geoCheck.ts`, `mobile/geo.ts`, `app/api/worker-geo/route.ts`
* Bound link: device hash must match (403), event id required (400), malformed device ids are treated as missing.
* The app now sends coordinates with every event (last known fix ≤ 10 min; current fix on start-up check).
* `parseFix()` rejects out-of-range / NaN / (0,0) / accuracy > 1.5 km. `arrivalCheck()`: an "arrived" event whose fix is farther than `radius + min(acc,500) + 400 m` from the geocoded site is **rejected with 422 before any shift is opened**. Events without coordinates (old app) or sites without a geocode are not blocked.
* Arrival coordinates, accuracy, distance and site coordinates are now stored on the shift.

## 5. Atomic `reopen_shift` — migration + route + `components/PaymentsScreen.tsx`
* `reopen_shift(shift, token)`: locks the shift and its hours rows, refuses if the owner already applied the hours, if the token differs, or if another shift is open; otherwise deletes the unapplied hours row and reopens the shift — one transaction.
* Owner side: hours/receipts from helpers are **claimed first** (`UPDATE … SET applied_at WHERE applied_at IS NULL RETURNING`) and only claimed rows are added to Payments, so a row removed by a reopen (or claimed by another device) can never be added twice. RLS verified: another account cannot claim; the owner claims exactly once.

## 6. Replay-protection error handling — `app/api/worker-geo/route.ts`
Before: an insert error other than "duplicate" let the event through without replay protection (fail-open).
Now: any other error → **503** (the phone keeps the event and retries); the event id is removed again if processing fails, so a retry is possible; reading the link's binding fails → 503.

## 7. Rate limiting fail-open — `lib/rateCore.ts`, `lib/rateLimit.ts`
`rateState()` returns `ok | limited | error`; errors are no longer turned into "allowed". `rateOk()` now defaults to **deny** on error (AI routes, scan-claim, push registration) and logs it; the GPS endpoint uses `rateCheck()` and answers 503 on error so queued events are retried instead of dropped.

## 8. Regression tests
| Test | Covers | Result |
|---|---|---|
| `tests/unit/round3.test.mjs` | device hash, coordinate validation + far arrival, rate-limit errors, Expo claim rules, portal-link pick | **46 checks pass** |
| `tests/sql/round3_bind_reopen.sql` | atomic bind (first wins, revoked not bindable, hash only), reopen_shift (applied / foreign token / second open shift), functions not callable by users, owner claim RLS | **pass** (dry run before migration and on applied schema) |
| `tests/http/security.test.mjs` (preview of 3f62bc3) | all previous checks + far arrival 422, malformed device, bound device | **32/32** |
| existing unit suites | CAS concurrency, redact+merge3, safeFetch (38) | pass |

## 9. ESLint + CI
* `eslint.config.mjs` (ESLint 9, typescript-eslint, react-hooks, @next/next core-web-vitals), `npm run lint`, `npm run typecheck`.
* Result: **0 errors, 62 warnings** (all pre-existing code: 23 `<img>`, 20 unused vars, 9 hook deps, 5 prefer-const, 3 unused disable directives, 2 full-reload `<a>` links kept to avoid behaviour change).
* `.github/workflows/ci.yml`: on every push/PR — web typecheck, lint, unit/regression tests, production build (placeholder env, no secrets, no deploy) + iOS wrapper typecheck. First run on 3f62bc3: **web ✅ mobile ✅**.

## Database migration applied (after a rolled-back dry run)
`audit_round3_bind_reopen` — two functions + hashing of existing device ids (0 rows affected). Down script updated (`supabase/rollback/20261210_audit_down.sql`).

## Still open
* Real-phone verification after merge (helper back next week); `GEO_REQUIRE_DEVICE` / `PUSH_REQUIRE_DEVICE` to be set after all helpers run the new build.
* A device id is still a client-generated secret; binding is first-come (mitigated by the owner notification and revoke/rotate). Owner-approved pairing would remove the first-come window — not done (UI change).
* Lint warnings above (pre-existing).
* Stripe Connect — separate SaaS phase.
