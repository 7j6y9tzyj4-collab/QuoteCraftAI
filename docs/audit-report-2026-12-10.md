# Audit fixes — report (ChatGPT independent audit, 2026-12-10)

Branch: `audit-fixes-2026-12-10` (commits 5476f93, 3c3da63). **Not yet merged to production** — waiting for the owner's OK.
Backup: schema `backup_20261210` in Supabase (copy of all 35 public tables, made before any change).
Rule kept: no design changes, no features removed, no working data deleted (only fields/columns added).

## Status by item
| # | Item | Status | Verified by |
|---|---|---|---|
| 1 | Optimistic locking (revision + CAS) for clients, estimates, schedule, projects/finance | ✅ Done | SQL test (stale write rejected, fresh accepted); live RPC check with the owner's session (stale → conflict, data unchanged); JS concurrency test (two devices, both edits kept) |
| 2 | GPS shift close + hours in one transaction, idempotent | ✅ Done (`close_shift` RPC + unique index) | SQL test: 2nd close returns false, exactly 1 hours record |
| 3 | GPS events: timestamp, device auth, rate limit, replay protection | ✅ Done (server); device id sent by the new iOS build | Code review + typecheck. ⚠️ Not exercised end-to-end (needs a helper on site) |
| 4 | SSRF in receipts-mail + other server fetches | ✅ Done (`lib/safeFetch.ts`: https only, DNS → private-IP block, re-checked redirects, size/time/type limits; calendar-ics host allow-list) | Unit test: 10 rejection cases |
| 5 | WebView native handlers: exact origin, role, schema | ✅ Done (`mobile/App.tsx`) | Typecheck. ⚠️ Needs a TestFlight build + manual check |
| 6 | Immutable client ID instead of name | ✅ Done (`clientId` on projects/estimates/quotes; lookups prefer id) | Backfill: 16/17 projects, 22/23 estimates linked (1+1 have no matching client) |
| 7 | RLS / RPC / Storage review + two-account test | ✅ Done | Tenant test with a second real account: 0 leaks (reads, writes, storage, privileged RPCs, self-granting subscription/AI limits). **Found & fixed 3 issues:** users could self-raise AI limit / enable translator / set subscription; shared invoice + worker + find-purchase could sign another tenant's storage path |
| 8 | Shared links: expiry, revocation, rotation | ✅ Done (`revoked_at`, `expires_at` default 365 days for new links, `/api/share-link` revoke/rotate/extend) | Preview: revoked link shows "no longer valid", normal link opens |
| 9 | Push-token rebinding | ✅ Done (web push needs same device keys; helper device can't be bound to another owner) | Code review |
| 10 | AI receipts: validation + prompt-injection | ✅ Done (untrusted-data instruction in prompts; injection/huge-amount/store-mismatch → manual review; earlier: fake-sample rejection, low confidence → review) | Code review |
| 11 | Stripe webhook: idempotency, amount match, atomicity | ✅ Done (`stripe_events`, amount check, `record_stripe_payment` single transaction) | SQL test: same session twice → 1 payment |
| 12 | Secrets/PII in logs | ✅ Done (`lib/redact.ts` on all server logs) | Unit test |
| 13 | Versioned SQL migrations | ✅ Done: `supabase/migrations/` baseline + 3 audit migrations | All parse (pglast); P0/P1 applied after dry-run |
| 14 | Stripe Connect design | 📝 Design doc (`docs/stripe-connect-design.md`), not implemented | — |
| 15 | Separate subscription vs client payments | ◑ Partly: separate code paths/metadata/columns; still one Stripe account | Needs platform Stripe account (owner) |
| 16 | Regression / concurrency / tenant-isolation tests | ✅ `npm run test:unit` (3 suites) + `tests/sql/*` | All pass |

## SQL migrations (applied to production after rolled-back dry runs)
- `20261209000000_baseline_schema.sql` — snapshot of the pre-audit schema (not re-applied; for rebuilding).
- `20261210120000_audit_p0.sql` — revisions + triggers, `save_statements_cas`, `close_shift`, `worker_geo_events`, `geo_device`.
- `20261210121000_backfill_client_ids.sql` — adds `clientId` (data kept).
- `20261210130000_audit_p1.sql` — `revoked_at`/`expires_at`, `stripe_events`, `record_stripe_payment`.

## Files changed
app/api: worker-geo, worker, receipts-mail, calendar-ics, stripe-webhook, push, find-purchase, share-link (new), quote-accept, quote-view, pay, signoff-sign, client-error, transcribe, render, parse-*; app/q/[token]/page.tsx;
components: PaymentsScreen, JobsSchedule, QuoteCraftApp, AwaitingReplies, AppleHome, PaymentsDue; lib: casCore (new), upsertMerged, safeFetch (new), redact (new), clients, statement, calcTypes, parseReceiptAI; mobile: App.tsx, geo.ts; supabase/migrations/*, tests/*, docs/*.

## Open issues (not marked fixed)
- Old GPS events from not-updated phones are still accepted until the device is bound (needed so Andriy's current app keeps working); binding happens on first event from the new build. A helper's new phone needs a new link.
- DNS-rebinding window in `safeFetch` (resolve-then-fetch) is narrowed but not fully closed.
- Expo push tokens can still be re-registered to a new account (no way to prove device ownership for Expo tokens).
- Owner UI buttons for revoke/rotate of client links are not added (API exists) — to avoid design changes.
- End-to-end checks of the GPS flow and the iOS WebView handlers need a TestFlight build on a real phone.
- Supabase email limits / login by code: needs Resend (owner action). Stripe Connect: needs platform account (owner action).
