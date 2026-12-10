# Rollback plan — audit fixes (branch `audit-fixes-2026-12-10`)

Last verified: 2026-12-10. Everything below was executed as a dry run (inside `BEGIN … ROLLBACK`) against the production database. Nothing was kept.

## What is already in production and what is not

| Layer | State | Reversible by |
|---|---|---|
| Database migrations `audit_p0_cas_shift_geo`, `audit_p1_links_stripe`, backfill of `clientId`, `audit_hardening_search_path` | **Applied** (additive only: columns, tables, triggers, functions, one unique index, privileges) | Not needed for an app rollback (see compatibility test). An optional down script exists. |
| Web app code (Vercel) | **Not merged.** Production still runs `origin/main` = `cf21a4b` | Vercel Instant Rollback, or `git revert -m 1 <merge sha>` |
| iOS app (TestFlight) | Branch build only (internal testers) | The previous TestFlight build stays installable; the app is a WebView, so the web rollback covers most behaviour |

## 1. Backup

* Schema `backup_20261210`: full copy of all 35 `public` tables, taken **before** any audit migration.
* Restore drill (`tests/sql/backup_restore.sql`): every table recreated with the current structure and reloaded from the backup → **35 / 35 tables identical** (row count and md5 over every row), 3,510 rows.
* Not covered by this backup: Storage files (receipt photos, logos). The audit changes never write to or delete Storage objects.
* Same failure domain caveat: the backup lives in the same database. For an off-site copy the owner can download a dump from Supabase Dashboard → Database → Backups (or `pg_dump` with the DB password, which Claude does not hold).

## 2. Rolling back the app (most likely case)

1. Vercel → Project `quotecraftai-app` → Deployments → the last deployment of `cf21a4b` → **Instant Rollback**. Takes seconds; no DB change needed.
2. Or in git: `git revert -m 1 <merge sha> && git push origin main` (triggers a new deploy + TestFlight build).
3. Why no DB rollback is needed: `tests/sql/compat_prod_main.sql` replays every write pattern of the pre-audit code (whole-list statements upsert, client/estimate upsert, schedule/settings upsert, shared link insert, worker hours insert) against the migrated schema → **passed**. Postgres error log since the migrations: **0 errors**.

## 3. Restoring data from the backup (only if data were damaged)

Per table, inside a transaction, after checking the diff:

```sql
begin;
-- inspect first
select count(*) from backup_20261210.user_statements;
-- restore one owner's row (example)
update public.user_statements p set statements = b.statements, updated_at = now()
from backup_20261210.user_statements b where b.user_id = p.user_id and p.user_id = '<uuid>';
-- verify, then
commit;   -- or rollback;
```

Never restore whole tables blindly: rows written after 2026-12-10 (new hours, payments, receipts) would be lost. Restore only the rows that were damaged.

## 4. Optional DB down-migration

`supabase/rollback/20261210_audit_down.sql` drops the audit triggers, functions and the unique index, and re-grants `keep_quote_version`. It **keeps every added column and table**, so no value is deleted.
Dry run: statements 17 → 17, clients 15 → 15, shared links 39 → 39, worker inbox 37 → 37; the pre-audit write pattern still works afterwards.

Run it only if the web rollback is done **first** (the new code calls `save_statements_cas`, `close_shift`, `record_stripe_payment`, which the down script removes).

## 5. Decision table

| Symptom after merge | Action |
|---|---|
| UI bug, saves fail with "conflict" loops | Vercel Instant Rollback |
| Worker GPS events rejected (403/426) | Set `GEO_REQUIRE_DEVICE` unset/0 in Vercel; if a worker changed phone, clear `worker_links.geo_device` for that link |
| Stripe payment not recorded | Check `stripe_events`; webhook retries are idempotent. Rollback only if `record_stripe_payment` errors |
| Data looks wrong | Stop, compare with `backup_20261210`, restore affected rows only (section 3) |
