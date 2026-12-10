-- OPTIONAL down-migration for the 2026-12-10 audit. NOT applied. Run only if a DB-level rollback is ever needed.
-- Normally NOT needed: the pre-audit app (origin/main cf21a4b) works against the migrated schema
-- (tests/sql/compat_prod_main.sql). This script removes behaviour (triggers, functions, unique index)
-- but KEEPS every added column and table, so no row and no value is deleted.
begin;
-- P0
drop trigger if exists trg_rev_clients    on user_clients;
drop trigger if exists trg_rev_calcs      on user_calc_estimates;
drop trigger if exists trg_rev_schedule   on user_settings;
drop trigger if exists trg_rev_statements on user_statements;
drop function if exists save_statements_cas(jsonb, text[]);
drop function if exists close_shift(uuid, timestamptz, numeric, jsonb);
drop index if exists worker_inbox_one_hours_per_shift;
-- P1
drop trigger if exists trg_shared_quote_expiry on shared_quotes;
drop function if exists record_stripe_payment(uuid, text, jsonb, text, text);
-- round 4
drop function if exists claim_inbox(int);
drop function if exists finish_inbox(uuid[]);
drop function if exists release_inbox(uuid[]);
drop function if exists claim_push_endpoint(uuid, text, jsonb, text, text);
drop function if exists claim_worker_push(uuid, text, text, boolean);
-- (kept: worker_inbox.claimed_at, worker_shifts.start_verified, clientId keys added to shared_quotes.data)
-- round 3
drop function if exists bind_geo_device(uuid, text);
drop function if exists reopen_shift(uuid, uuid);
-- hardening
grant execute on function public.keep_quote_version() to public, anon, authenticated;
-- kept on purpose (data-preserving): user_clients.revision, user_calc_estimates.revision, user_settings.schedule_rev,
-- shared_quotes.revoked_at / expires_at, worker_links.geo_device, tables worker_geo_events / stripe_events,
-- statements[].rev / clientId keys, schema backup_20261210, functions bump_* / shared_quote_default_expiry (unused once triggers are gone).
commit;
