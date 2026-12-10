-- Audit round 6 (2026-12-10). NOT applied to production — tested only in a rolled-back transaction (tests/sql/round6.sql).
-- Requires 20261210200000. Additive; no data deleted.

-- (2) A retried GPS event must not create a second break record.
create unique index if not exists worker_gaps_one_per_break on worker_gaps (token, from_at);

-- (3) reopen_shift: never delete an hours row whose entry is already stored in the owner's statements,
--     even if applied_at is not set yet (app saved, then crashed before finish_inbox, lease expired).
create or replace function reopen_shift(p_shift uuid, p_token uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare s worker_shifts; busy int;
begin
  select * into s from worker_shifts where id = p_shift and token = p_token and end_at is not null and source = 'geo' for update;
  if not found then return false; end if;
  perform 1 from worker_inbox where kind = 'hours' and payload->>'shift' = p_shift::text for update;
  select count(*) into busy from worker_inbox w where w.kind = 'hours' and w.payload->>'shift' = p_shift::text
     and (w.applied_at is not null
          or w.claimed_at > now() - interval '15 minutes'
          or inbox_entry_stored(w.user_id, w));                 -- already in the financial records
  if busy > 0 then return false; end if;
  if exists (select 1 from worker_shifts where token = p_token and end_at is null) then return false; end if;
  delete from worker_inbox where kind = 'hours' and payload->>'shift' = p_shift::text and applied_at is null;
  update worker_shifts set end_at = null, hours = null where id = p_shift;
  return true;
end $$;
revoke all on function reopen_shift(uuid, uuid) from public, anon, authenticated;

-- (5) claim_push_endpoint: decide first, write last. The helper link loses its Expo token only after every check
--     for the new owner binding has passed (no early clearing on a path that ends in 'conflict').
create or replace function claim_push_endpoint(p_uid uuid, p_endpoint text, p_sub jsonb, p_device_hash text, p_ua text)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare ex push_subs; expo text; dev text := coalesce(p_device_hash,''); v_sub jsonb := p_sub; wl worker_links;
        has_helper boolean := false; outcome text;
begin
  if p_uid is null or coalesce(p_endpoint,'') = '' then return 'bad'; end if;
  expo := case when p_endpoint like 'expo:%' then substr(p_endpoint,6) end;
  perform pg_advisory_xact_lock(hashtext('push:' || coalesce(expo, p_endpoint)));
  -- 1. checks only
  if expo is not null then
    select * into wl from worker_links where expo_token = expo for update;
    has_helper := found;
    if has_helper and (dev = '' or wl.geo_device is distinct from dev) then return 'conflict_helper'; end if;
    if dev <> '' then v_sub := v_sub || jsonb_build_object('device', dev); end if;
  end if;
  select * into ex from push_subs where endpoint = p_endpoint for update;
  if not found then outcome := 'insert';
  elsif ex.user_id = p_uid then
    outcome := 'refresh';
    if expo is not null and dev = '' and ex.sub ? 'device' then v_sub := v_sub || jsonb_build_object('device', ex.sub->>'device'); end if;
  elsif (expo is not null and coalesce(ex.sub->>'device','') <> '' and ex.sub->>'device' = dev)
     or (expo is null and ex.sub->'keys'->>'p256dh' = p_sub->'keys'->>'p256dh' and ex.sub->'keys'->>'auth' = p_sub->'keys'->>'auth') then
    outcome := 'rebind';
  else
    return 'conflict';                                         -- nothing has been written
  end if;
  -- 2. all checks passed → writes
  if has_helper then update worker_links set expo_token = null where expo_token = expo; end if;   -- same phone: helper → owner
  if outcome = 'insert' then
    insert into push_subs(endpoint, user_id, sub, ua, created_at) values (p_endpoint, p_uid, v_sub, left(coalesce(p_ua,''),200), now());
  elsif outcome = 'refresh' then
    update push_subs set sub = v_sub, ua = left(coalesce(p_ua,''),200), created_at = now() where endpoint = p_endpoint and user_id = p_uid;
  else
    update push_subs set user_id = p_uid, sub = v_sub, ua = left(coalesce(p_ua,''),200), created_at = now() where endpoint = p_endpoint and user_id = ex.user_id;
  end if;
  return outcome;
end $$;
revoke all on function claim_push_endpoint(uuid, text, jsonb, text, text) from public, anon, authenticated;
