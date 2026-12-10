# QuoteMaister — audit follow-up report (ChatGPT re-review request, 2026-12-10)

Branch: `audit-fixes-2026-12-10` (not merged; production still runs `origin/main` = `cf21a4b`).
Scope rules followed: no design changes, no features removed, no customer or financial data deleted. The only rows deleted were test fixtures created and removed by these tests (owner data before/after: 17 projects, 15 clients, 39 shared links — identical to the pre-audit backup).
Stripe Connect: kept as a separate SaaS phase (design only, `docs/stripe-connect-design.md`).

Legend: ✅ verified by a test that ran today · ⚠️ partly verified · ❌ not done

| # | Request | Status |
|---|---|---|
| 1 | DNS rebinding in safeFetch | ✅ |
| 2 | Prod app ↔ applied migrations compatibility | ✅ |
| 3 | Backup restorable + rollback plan | ✅ |
| 4 | Unmatched project/estimate, legacy name matching | ✅ |
| 5 | Plan to disable legacy GPS events | ✅ code + switch; ⚠️ real-device check pending |
| 6 | Expo push-token rebinding | ✅ (server) ⚠️ real-device check pending |
| 7 | Automated security tests | ✅ |
| 8 | TestFlight build | ✅ build 13 submitted (see limits) |
| 9 | Existing public pages / records keep working | ✅ public pages; ⚠️ owner screens not clicked through on preview |
| 10 | Build, typecheck, lint, tests | ✅ with listed lint findings |
| 11 | Source ZIP for re-audit | ✅ |

---

## 1. DNS rebinding (lib/safeFetch.ts) — ✅

Before: `assertPublicUrl()` resolved the host, then `fetch()` resolved it again → time-of-check/time-of-use gap.
Now: requests go through `https.request` with a custom `lookup` (`pinnedLookup`). The socket's own DNS resolution is the validation: every returned address is checked, and the socket connects only to an address that passed. There is no second resolution.
TLS unchanged: `servername` = original host (SNI), `rejectUnauthorized: true`, default CA store, `agent: false` (no pooled socket from another host). Redirects: manual, each hop re-validated, max 4. Private ranges extended (CGNAT, TEST-NETs, benchmarking, IPv4-mapped IPv6, NAT64 `64:ff9b::`, 6to4, ULA, link-local, multicast).
Tests (`tests/unit/safeFetch.test.mjs`, 38 checks, offline):
* rebinding resolver (public on 1st lookup, 127.0.0.1 on 2nd): the socket lookup refuses → `private address`; a local HTTPS server receives **0 connections**;
* mixed public+private answer set refused; `all:true` and `family:6` paths;
* TLS: same request options against a local self-signed server → rejected without CA; accepted with CA for the right name; **rejected for the wrong hostname** (hostname verification on);
* URL rejections (http, IP literals, localhost/.local/.internal/.home.arpa, creds in URL, non-443 port, allow-list).
Users: `app/api/receipts-mail` (image only), `app/api/calendar-ics` (Google hosts only).
Residual: none known. Cert generated per test run; no key material in the repo.

## 2. Backward compatibility with production — ✅

`tests/sql/compat_prod_main.sql` replays every write pattern of the **current production code** (`origin/main`) against the migrated DB, as the signed-in owner, inside BEGIN…ROLLBACK:
whole-list `user_statements` upsert without `rev` (rev of the changed project +1, others keep `rev`, count unchanged); client/estimate upsert without `revision` (bumped); schedule/company settings upsert; shared link insert (gets 365-day expiry; **existing links keep `expires_at = NULL`**); service-role hours insert (duplicate for the same shift → unique violation, manual hours without shift unlimited).
Result: `COMPAT WITH PROD MAIN OK`.
Postgres error log since the migrations were applied: **0 ERROR/FATAL entries**.
Behaviour change visible to production: a second hours row for the *same shift* is now refused (previously duplicated). The only main-branch path that could hit it is a race between GPS exit and the manual "Finished" button; the worker would see an error, but hours are recorded once.
Advisor follow-up applied (`20261210140000_audit_hardening.sql`, dry-run first): pinned `search_path` on 5 trigger functions; revoked `EXECUTE` on trigger function `keep_quote_version()` from anon/authenticated (trigger still fires — verified).

## 3. Backup restore + rollback — ✅

* Restore drill `tests/sql/backup_restore.sql`: every table of `backup_20261210` recreated with the current structure and reloaded → **35/35 tables identical** (row count + md5 of all rows), 3,510 rows. Rolled back.
* `docs/rollback-plan.md`: app rollback (Vercel Instant Rollback / `git revert -m 1`), why DB rollback is not needed (item 2), per-row restore procedure, decision table.
* `supabase/rollback/20261210_audit_down.sql` (not applied): drops audit triggers/functions/unique index, re-grants; **keeps every added column/table** (no data loss). Dry run: row counts unchanged (17/15/39/37), old write pattern works afterwards.
* Caveat: the backup schema is in the same database; Storage files are not in it (audit never touches Storage).

## 4. Unmatched records + legacy name matching — ✅

Identified, not modified, not guessed:
* project `own-expenses` ("My expenses", `own: true`) — not a client project; correctly has no `clientId`;
* estimate `0f3fab74-…` (Oct 3, total $7,755.84) — **empty client name**; left unassigned.
Name matching hardened so it can never mix two clients:
* `lib/clientPortal.ts`: `resolveClient()` → by `clientId`; legacy (no id) by name **only if exactly one client has that name**; two clients with the same name → `ambiguous` → the portal shows nothing. `belongs()` — a record with a `clientId` matches only that id; a record without id matches by name.
* Client portal page, "pay all" (`/api/pay`) and the list of waiting quotes use it.
* `lib/clients.ts` `findClient()`: name fallback returns null when the name is ambiguous.
* `lib/clientLink.ts`: portal link stores `clientId`, reuses only the link of that client (or a legacy link without id and the same name), never a revoked/expired one.
Current data: 0 duplicate client names. Live check of a legacy portal link on the preview: 4 projects + 12 waiting quotes = 16 items, identical to the previous behaviour.

## 5. Disabling legacy GPS events — ✅ (⚠️ device check pending)

`app/api/worker-geo/route.ts`:
* a link becomes **strict permanently** once the updated app binds a device (`worker_links.geo_device`): from then on `device` must match and every event needs an `eid` (replay protection);
* `GEO_REQUIRE_DEVICE=1` (Vercel env) rejects legacy events (no device) for all links with HTTP 426 — the switch to flip after every helper runs build ≥13;
* old event ids are purged after 30 days.
Migration plan: (1) merge → (2) helpers install TestFlight build 13 and open the app once (binds device) → (3) check `worker_links.geo_device` is set for every active helper → (4) set `GEO_REQUIRE_DEVICE=1`. A helper who changes phone: clear `geo_device` for that link.
HTTP tests (preview): replay ignored, other device 403, missing device 403, missing eid 400, rate limit 429.

## 6. Expo push-token rebinding — ✅ server (⚠️ device check pending)

* native app passes its device id with the push token (`mobile/App.tsx` → `WorkerPortal.tsx` → `/api/worker`);
* if the link has a bound device, only that device can change the token (403 otherwise); first token with a device binds it; rate limit 10/hour per link;
* still in place: owner's own device never stored as helper token; a token bound to another owner's helper → 409.
* `PUSH_REQUIRE_DEVICE=1` closes the last legacy path (token replacement without device on unbound links).
Residual: until a link is bound, whoever holds the helper link URL can register a token (same trust level as the link itself).

## 7. Automated security tests — ✅

| Area | Test | Result |
|---|---|---|
| Cross-tenant | `tests/sql/tenant_isolation.sql` (second real account; reads, writes, deletes, inserts-as-owner, self-grant of billing/AI columns, Storage, privileged RPCs incl. `close_shift`, `record_stripe_payment`, `keep_quote_version`) | **OK** |
| Malicious / expired / revoked links | `tests/http/security.test.mjs` (page + quote-accept, pay, signoff, view beacon; SQLi/path-traversal/NUL/XSS/oversized tokens; leak canaries) | **30/30** |
| Owner APIs without session / forged JWT | same suite | 401 |
| Stripe webhook unsigned / forged | same suite | 400 |
| Replayed GPS events, device binding, rate limit | same suite | pass |
| Simultaneous shift closure | 10 parallel "Finished" requests on preview | **1 closed, 8 "already closed", 1 "not started"; exactly 1 hours row** |
| Concurrent writes | `tests/unit/cas_concurrency.test.mjs` + `tests/sql/p0_cas_and_shift.sql` | pass |
| Duplicate Stripe payments | `tests/sql/p1_stripe_links.sql` (`record_stripe_payment` twice → 1 payment) | pass |
| Backup / compat | `backup_restore.sql`, `compat_prod_main.sql` | pass |
Full HTTP output: `tests/http/RESULTS-2026-12-10.md`. One expectation was corrected: `/api/quote-view` answers `{"ok":true}` for any well-formed token by design (does not reveal whether a link exists); DB confirmed no side effect.

## 8. TestFlight — ✅ submitted

GitHub Actions `mobile-ios.yml` run on the branch (no merge) → EAS build **#13**, auto-submit to TestFlight scheduled.
Limit: the iOS app is a WebView over `https://quotecraftai-app.vercel.app` (production), and preview deployments are behind Vercel auth, so the device will run the **native** changes (exact-origin message checks, device id with GPS events and push token) against the **current production server**, which ignores the extra fields (compatible). End-to-end GPS strict mode on a phone can only be tested after the merge.

## 9. Existing pages and records — ✅ public pages, ⚠️ owner screens

Preview, server-rendered (no view beacon fired, no notification): latest real link of each kind renders with amounts — bundle ("Your estimates", 6 links), change order, client portal (16 items), estimate, invoice, 3D room. Data-level: compat test (item 2) and CAS tests cover schedule, statements/payments/receipts (all inside `user_statements`), clients, estimates. Owner screens (Schedule, Payments, Receipts) were **not clicked through on the preview** — that needs the owner to sign in on the preview URL.

## 10. Build / typecheck / lint / tests

| Check | Result |
|---|---|
| `next build` (placeholder env; real env lives in Vercel) | ✅ compiled, 54 static pages, all routes |
| Vercel preview build of the branch | ✅ success |
| `tsc --noEmit` web | ✅ 0 errors |
| `tsc --noEmit` mobile | ✅ 0 errors |
| unit tests (`npm run test:unit`) | ✅ CAS concurrency, redact+merge3, safeFetch 38 checks |
| SQL suites (tenant, P0+P1, compat, restore) | ✅ all pass (re-run after the hardening migration) |
| HTTP security suite | ✅ 30/30 |
| Lint | No ESLint config in the project. Ran ESLint 9 + typescript-eslint recommended + react-hooks (config not committed). Files touched by the audit: 2 issues in new code fixed; **6 errors remain, all pre-existing in origin/main** (5× unused variable/import, 1× prefer-const) — left as is to avoid touching existing features. Whole repo: 64 errors (37× `require()` in config/scripts, 22× unused vars, 4× prefer-const, 1× `<img>`), 12 warnings. |

## 11. Re-audit package

`QuoteMaister-reaudit-2026-12-10.zip`: full source of the branch (`git archive`), both `package-lock.json`, all migrations + rollback script, tests, docs, `changes.diff` (origin/main…branch) and this report.
Excluded: `.env*`, `node_modules`, build output. Secrets scan: none found. Customer data: client first names in comments/catalogue price-source notes and the owner's account UUID were replaced in the ZIP copy only (`Client A…`, `<OWNER_USER_ID>`); the repository itself is unchanged.

## Open issues

1. Real-device GPS/push verification after merge (helper back next week).
2. `GEO_REQUIRE_DEVICE` / `PUSH_REQUIRE_DEVICE` not set yet — flip after all helpers run build ≥13.
3. Owner screens not clicked through on the preview (needs owner sign-in there).
4. Backup is in the same database; an off-site dump needs the DB password (owner).
5. No revoke/rotate buttons in the owner UI (server API `/api/share-link` exists; not added to keep the design unchanged).
6. Pre-existing lint findings (item 10).
7. Supabase advisor items outside this audit: `kvc_my_teams()` (separate cleaning app, intentionally not touched), leaked-password protection is off (Auth setting for the owner).
8. Stripe Connect / separate platform Stripe account — next SaaS phase.
