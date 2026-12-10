# Tests

CI (`.github/workflows/ci.yml`) runs on every push/PR: typecheck (web + iOS wrapper), ESLint, unit/regression tests, production build. It never deploys and needs no secrets.

## Unit / regression / concurrency (offline)
    npm run test:unit
- `cas_concurrency.test.mjs` — two devices save the same record concurrently; both edits survive, a stale write is rejected.
- `redact_merge.test.mjs` — log redaction removes tokens/JWT/keys/emails/phones; 3-way merge keeps both sides' edits.
- `safeFetch.test.mjs` — SSRF guard: URL/IP rejections, DNS-rebinding (socket lookup pinned to the validated IP), TLS verification kept (local self-signed server, cert generated per run).
- `round3.test.mjs` — device id hashing, coordinate parsing, rate-limit answers (only an explicit `true` allows), client portal link pick (no automatic rebinding of old public links).
- `round4.test.mjs` (round 4 + 5) — reservations with claim id (stale process after lease expiry cannot finish/release), entries keyed by the unique inbox row id (payload.id collisions), bind outcome (NULL / other hash stops processing), portal: no matching by name at all;
  earlier scenarios: helper inbox without loss or duplicates (offline save, CAS failure, app killed before confirm, save overwritten by another device, verification failure, lease expiry), GPS verified / unverified / rejected thresholds, portal record pinning rules.

Unit (`npm run test:unit`) — `round7.test.mjs` calls the real `resolvePick`/`findClient`/`clientHistory`/`enterDecision`/`exitDecision`/`finishConfirmed` and renders `ClientPicker`.

## Database — local, automatic (CI job `sql`)
    PGHOST=… PGUSER=… tests/localdb/run.sh
Creates an empty PostgreSQL database with Supabase stand-ins (`tests/localdb/supabase_stubs.sql`), applies **every migration in order**, loads synthetic data (`tests/localdb/seed.sql`) and runs all SQL tests below (each in its own rolled-back transaction). Production is never touched.
- `round6.sql` — save OK → crash before finish → lease expired → reopen_shift must keep the hours and the old shift closed; recovery finishes exactly once; a retried GPS event cannot create a second break; a refused owner push claim leaves the helper's binding intact.
- `round7.sql` — finish_geo_event returns true only for a real update; reopen_shift(…, p_at) refuses a return before the exit, outside 20 min, after a newer shift, or without a time.
- `manual_pin.sql` — runs `supabase/manual/pin_legacy_client_link.sql` with real psql variables: pins a legacy link, refuses a second pin and a client of another account.

## Database (inside a rolled-back transaction; psql vars `owner_user`, `second_user`)
    psql "$DB_URL" -v owner_user=<uuid> -v second_user=<uuid> -f tests/sql/<file>.sql
- `p0_cas_and_shift.sql` — revision bump, CAS stale/fresh writes, client revision guard, atomic idempotent shift close.
- `p1_stripe_links.sql` — Stripe payment recorded exactly once; new shared links get a default expiry.
- `tenant_isolation.sql` — a second real account cannot read/modify the first account's rows, storage files or privileged RPCs, and cannot self-grant subscription/AI limits.
- `round5.sql` — runs migration 20261210200000 inside a rolled-back transaction: claim id + finish verifies the entry in user_statements in the same transaction, payload.id collision, GPS event pending → processed / crash takeover / busy / failed → re-processable, one Expo token = one role (owner ↔ helper only on the same phone).
- `round4_inbox_push_links.sql` — inbox claim/finish/release with lease and tenant isolation, reopen_shift vs claimed rows, atomic push ownership (owner + helper paths, Expo + Web Push), functions not callable by users.
- `round3_bind_reopen.sql` — atomic device binding (first device wins, revoked link not bindable, hash only), atomic reopen_shift (refuses applied hours, foreign token, second open shift), functions not callable by users.
- `compat_prod_main.sql` — write patterns of the current production code still work on the migrated schema.
- `backup_restore.sql` — every table of the pre-audit backup restores row-for-row.

## HTTP (against a preview deployment, fixtures in tests/http/fixtures*.sql)
    node tests/http/security.test.mjs https://<preview>
Results of the runs are kept in `tests/http/RESULTS-*.md`.
