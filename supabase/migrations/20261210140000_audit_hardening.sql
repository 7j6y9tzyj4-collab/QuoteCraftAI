-- Audit follow-up 2026-12-10: advisor hardening. Only privileges/settings change, no data touched.
-- Pin search_path on the trigger functions added by the audit (+ billing guard).
alter function public.bump_revision()              set search_path = public, pg_temp;
alter function public.bump_schedule_rev()          set search_path = public, pg_temp;
alter function public.bump_statement_revs()        set search_path = public, pg_temp;
alter function public.shared_quote_default_expiry() set search_path = public, pg_temp;
alter function public.protect_billing_cols()       set search_path = public, pg_temp;
-- keep_quote_version is a trigger function (fires on shared_quotes). It must not be callable as /rpc.
-- Triggers do not need EXECUTE for the session user, so this does not change trigger behaviour.
revoke execute on function public.keep_quote_version() from public, anon, authenticated;
