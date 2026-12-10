-- Rollback of audit migrations 5–7 (20261210200000, 20261210220000, 20261210230000) → exact production state after round 4.
-- Function bodies below are copied verbatim from production (pg_get_functiondef) on 2026-12-10, before migrations 5–7.
-- Run ONLY if the new code has already been rolled back (Vercel Instant Rollback to cf21a4b): the round-7 code needs the functions removed here.
-- Deletes no business data. Removes only processing-state columns added by round 5 (worker_inbox.claim_id,
-- worker_geo_events.status / claimed_at) — they did not exist in round 4 and hold only in-flight reservation state.
-- The final DO block verifies every restored function against the production md5 and aborts the whole transaction if anything differs.
begin;
-- objects that did not exist in round 4
drop function if exists reopen_shift(uuid, uuid, timestamptz);
drop function if exists finish_geo_event(uuid, text, boolean);
drop function if exists begin_geo_event(uuid, text, text, timestamptz);
drop function if exists finish_inbox(uuid, uuid[]);
drop function if exists release_inbox(uuid, uuid[]);
drop function if exists inbox_entry_stored(uuid, worker_inbox);
drop index if exists worker_gaps_one_per_break;
-- round-4 signatures that rounds 5–7 replaced (claim_inbox changed its result columns, so it is dropped and recreated)
drop function if exists claim_inbox(integer);
drop function if exists reopen_shift(uuid, uuid);
CREATE OR REPLACE FUNCTION public.claim_inbox(p_lease_sec integer DEFAULT 600)
 RETURNS TABLE(id uuid, token uuid, worker text, sid text, kind text, payload jsonb, created_at timestamp with time zone)
 LANGUAGE sql
 SET search_path TO 'public', 'pg_temp'
AS $function$
  update worker_inbox w set claimed_at = now()
   where w.user_id = auth.uid() and w.applied_at is null
     and (w.claimed_at is null or w.claimed_at < now() - make_interval(secs => greatest(60, least(p_lease_sec, 3600))))
  returning w.id, w.token, w.worker, w.sid, w.kind, w.payload, w.created_at;
$function$
;
CREATE OR REPLACE FUNCTION public.claim_push_endpoint(p_uid uuid, p_endpoint text, p_sub jsonb, p_device_hash text, p_ua text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare ex push_subs; expo text; dev text := coalesce(p_device_hash,''); v_sub jsonb := p_sub;
begin
  if p_uid is null or coalesce(p_endpoint,'') = '' then return 'bad'; end if;
  expo := case when p_endpoint like 'expo:%' then substr(p_endpoint,6) end;
  perform pg_advisory_xact_lock(hashtext('push:' || coalesce(expo, p_endpoint)));
  if expo is not null then
    if exists (select 1 from worker_links where expo_token = expo and user_id <> p_uid) then return 'conflict_helper'; end if;
    if dev <> '' then v_sub := v_sub || jsonb_build_object('device', dev); end if;
  end if;
  select * into ex from push_subs where endpoint = p_endpoint for update;
  if not found then
    insert into push_subs(endpoint, user_id, sub, ua, created_at) values (p_endpoint, p_uid, v_sub, left(coalesce(p_ua,''),200), now());
    return 'insert';
  end if;
  if ex.user_id = p_uid then
    if expo is not null and dev = '' and ex.sub ? 'device' then v_sub := v_sub || jsonb_build_object('device', ex.sub->>'device'); end if;
    update push_subs set sub = v_sub, ua = left(coalesce(p_ua,''),200), created_at = now() where endpoint = p_endpoint and user_id = p_uid;
    return 'refresh';
  end if;
  if (expo is not null and coalesce(ex.sub->>'device','') <> '' and ex.sub->>'device' = dev)
     or (expo is null and ex.sub->'keys'->>'p256dh' = p_sub->'keys'->>'p256dh' and ex.sub->'keys'->>'auth' = p_sub->'keys'->>'auth') then
    update push_subs set user_id = p_uid, sub = v_sub, ua = left(coalesce(p_ua,''),200), created_at = now() where endpoint = p_endpoint and user_id = ex.user_id;
    return 'rebind';
  end if;
  return 'conflict';
end $function$
;
CREATE OR REPLACE FUNCTION public.finish_inbox(p_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare n int;
begin
  update worker_inbox set applied_at = now(), claimed_at = null
   where id = any(p_ids) and user_id = auth.uid() and applied_at is null;
  get diagnostics n = row_count; return n;
end $function$
;
CREATE OR REPLACE FUNCTION public.release_inbox(p_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare n int;
begin
  update worker_inbox set claimed_at = null where id = any(p_ids) and user_id = auth.uid() and applied_at is null;
  get diagnostics n = row_count; return n;
end $function$
;
CREATE OR REPLACE FUNCTION public.reopen_shift(p_shift uuid, p_token uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare s worker_shifts; busy int;
begin
  select * into s from worker_shifts where id = p_shift and token = p_token and end_at is not null and source = 'geo' for update;
  if not found then return false; end if;
  perform 1 from worker_inbox where kind = 'hours' and payload->>'shift' = p_shift::text for update;
  select count(*) into busy from worker_inbox where kind = 'hours' and payload->>'shift' = p_shift::text
     and (applied_at is not null or claimed_at > now() - interval '15 minutes');
  if busy > 0 then return false; end if;
  if exists (select 1 from worker_shifts where token = p_token and end_at is null) then return false; end if;
  delete from worker_inbox where kind = 'hours' and payload->>'shift' = p_shift::text and applied_at is null;
  update worker_shifts set end_at = null, hours = null where id = p_shift;
  return true;
end $function$
;revoke all on function claim_inbox(integer), finish_inbox(uuid[]), release_inbox(uuid[]) from public, anon;
grant execute on function claim_inbox(integer), finish_inbox(uuid[]), release_inbox(uuid[]) to authenticated;
revoke all on function claim_push_endpoint(uuid, text, jsonb, text, text), reopen_shift(uuid, uuid) from public, anon, authenticated;
alter table worker_inbox drop column if exists claim_id;
alter table worker_geo_events drop column if exists status;
alter table worker_geo_events drop column if exists claimed_at;
-- verification against production round 4 (md5 of pg_get_functiondef)
do $$
declare want jsonb := '{"claim_inbox(integer)":"1f6240142a71d56a9047e937fec0b9be","claim_push_endpoint(uuid,text,jsonb,text,text)":"e65962cacd0010ac115f216ead8f06f1","finish_inbox(uuid[])":"33deafbe8fb97ec0dc601d03f174556c","release_inbox(uuid[])":"f4dba50ff485082ba9af8e306b3788ef","reopen_shift(uuid,uuid)":"a41fe8a67649554160eecf1677d80803"}';
  k text; got text; extra int;
begin
  for k in select jsonb_object_keys(want) loop
    select md5(pg_get_functiondef(to_regprocedure(k))) into got;
    if got is distinct from want->>k then raise exception 'rollback verification failed for %: % <> %', k, got, want->>k; end if;
  end loop;
  select count(*) into extra from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname in ('begin_geo_event','finish_geo_event','inbox_entry_stored')
      or p.oid::regprocedure::text in ('reopen_shift(uuid,uuid,timestamp with time zone)','finish_inbox(uuid,uuid[])','release_inbox(uuid,uuid[])');
  if extra > 0 then raise exception 'rollback verification failed: % round 5–7 functions still present', extra; end if;
  if to_regclass('public.worker_gaps_one_per_break') is not null then raise exception 'rollback verification failed: index still present'; end if;
  raise notice 'ROLLBACK TO ROUND 4 VERIFIED';
end $$;
commit;
