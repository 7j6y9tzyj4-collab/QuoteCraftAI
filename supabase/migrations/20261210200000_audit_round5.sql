-- Audit round 5 (2026-12-10). NOT applied to production yet — tested only inside rolled-back transactions
-- (tests/sql/round5.sql). Must be applied before this branch is merged. Additive; no data deleted.

-- (1) Inbox reservations carry a unique claim id; finish/release only act on the caller's own, still valid reservation,
--     and finish marks a row applied only if the entry is really stored in the owner's user_statements (same transaction).
alter table worker_inbox add column if not exists claim_id uuid;

drop function if exists claim_inbox(int);
create or replace function claim_inbox(p_lease_sec int default 600)
returns table(claim_id uuid, id uuid, token uuid, worker text, sid text, kind text, payload jsonb, created_at timestamptz)
language plpgsql security invoker set search_path = public, pg_temp as $$
declare c uuid := gen_random_uuid(); lease interval := make_interval(secs => greatest(60, least(p_lease_sec, 3600)));
begin
  return query
  update worker_inbox w set claimed_at = now(), claim_id = c
   where w.user_id = auth.uid() and w.applied_at is null
     and (w.claimed_at is null or w.claimed_at < now() - lease)
  returning c, w.id, w.token, w.worker, w.sid, w.kind, w.payload, w.created_at;
end $$;

-- entry of an inbox row inside the owner's statements: matched by the row id stored in the entry's "inbox" field
create or replace function inbox_entry_stored(p_user uuid, p_row worker_inbox) returns boolean
language sql stable security invoker set search_path = public, pg_temp as $$
  select exists (
    select 1 from user_statements s, jsonb_array_elements(s.statements) e,
         jsonb_array_elements(coalesce(e -> (case p_row.kind when 'hours' then 'workLog' when 'receipt' then 'receipts' else 'photos' end), '[]'::jsonb)) x
     where s.user_id = p_user and e->>'id' = p_row.sid and x->>'inbox' = p_row.id::text);
$$;

drop function if exists finish_inbox(uuid[]);
create or replace function finish_inbox(p_claim uuid, p_ids uuid[]) returns uuid[]
language plpgsql security invoker set search_path = public, pg_temp as $$
declare done uuid[];
begin
  with upd as (
    update worker_inbox w set applied_at = now(), claimed_at = null, claim_id = null
     where w.id = any(p_ids) and w.user_id = auth.uid() and w.applied_at is null
       and w.claim_id = p_claim                                  -- still this reservation (not re-claimed by another process)
       and inbox_entry_stored(auth.uid(), w)                     -- entry really saved in the account
    returning w.id)
  select coalesce(array_agg(id), '{}') into done from upd;
  return done;
end $$;

drop function if exists release_inbox(uuid[]);
create or replace function release_inbox(p_claim uuid, p_ids uuid[]) returns int
language plpgsql security invoker set search_path = public, pg_temp as $$
declare n int;
begin
  update worker_inbox set claimed_at = null, claim_id = null
   where id = any(p_ids) and user_id = auth.uid() and applied_at is null and claim_id = p_claim;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function claim_inbox(int), finish_inbox(uuid, uuid[]), release_inbox(uuid, uuid[]), inbox_entry_stored(uuid, worker_inbox) from public, anon;
grant execute on function claim_inbox(int), finish_inbox(uuid, uuid[]), release_inbox(uuid, uuid[]) to authenticated;
grant execute on function inbox_entry_stored(uuid, worker_inbox) to authenticated;

-- (4) GPS event ids: pending → processed. A crashed request leaves "pending"; after 2 minutes the phone's retry takes it over.
alter table worker_geo_events add column if not exists status text not null default 'processed';
alter table worker_geo_events add column if not exists claimed_at timestamptz;
create or replace function begin_geo_event(p_token uuid, p_eid text, p_event text, p_at timestamptz) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare st text;
begin
  insert into worker_geo_events(token, eid, event, at, status, claimed_at) values (p_token, p_eid, p_event, p_at, 'pending', now())
  on conflict (token, eid) do nothing;
  if found then return 'new'; end if;
  select status into st from worker_geo_events where token = p_token and eid = p_eid for update;
  if st = 'processed' then return 'duplicate'; end if;
  update worker_geo_events set claimed_at = now() where token = p_token and eid = p_eid and status = 'pending' and claimed_at < now() - interval '2 minutes';
  if found then return 'retry'; end if;                       -- previous attempt crashed: take it over
  return 'busy';                                              -- another request is processing it right now
end $$;
create or replace function finish_geo_event(p_token uuid, p_eid text, p_ok boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_ok then update worker_geo_events set status = 'processed', claimed_at = null where token = p_token and eid = p_eid;
  else delete from worker_geo_events where token = p_token and eid = p_eid and status = 'pending'; end if;
end $$;
revoke all on function begin_geo_event(uuid, text, text, timestamptz), finish_geo_event(uuid, text, boolean) from public, anon, authenticated;

-- (6) One Expo token = one role. Owner registration may take a token from a helper link only on the same physical phone
--     (device hash equals the helper link's bound device); then the helper link loses it. Otherwise → conflict.
create or replace function claim_push_endpoint(p_uid uuid, p_endpoint text, p_sub jsonb, p_device_hash text, p_ua text)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare ex push_subs; expo text; dev text := coalesce(p_device_hash,''); v_sub jsonb := p_sub; wl worker_links;
begin
  if p_uid is null or coalesce(p_endpoint,'') = '' then return 'bad'; end if;
  expo := case when p_endpoint like 'expo:%' then substr(p_endpoint,6) end;
  perform pg_advisory_xact_lock(hashtext('push:' || coalesce(expo, p_endpoint)));
  if expo is not null then
    select * into wl from worker_links where expo_token = expo for update;
    if found then
      if dev = '' or wl.geo_device is distinct from dev then return 'conflict_helper'; end if;
      update worker_links set expo_token = null where expo_token = expo;          -- same phone switches role: helper → owner
    end if;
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
end $$;
revoke all on function claim_push_endpoint(uuid, text, jsonb, text, text) from public, anon, authenticated;
-- helper side (unchanged rule, restated for symmetry): a token registered by ANY owner account is never given to a helper link
-- ('owner_device' for the same owner — owner previewing the helper page; 'conflict' for another owner).
