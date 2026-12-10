-- Audit round 4 (2026-12-10): no-loss processing of helper inbox, atomic push-token ownership,
-- legacy client-portal links pinned to a client, GPS verification flag. Additive; no data deleted.

-- (1) Helper inbox: lease-based claim → save → confirm.
alter table worker_inbox add column if not exists claimed_at timestamptz;

create or replace function claim_inbox(p_lease_sec int default 600)
returns table(id uuid, token uuid, worker text, sid text, kind text, payload jsonb, created_at timestamptz)
language sql security invoker set search_path = public, pg_temp as $$
  update worker_inbox w set claimed_at = now()
   where w.user_id = auth.uid() and w.applied_at is null
     and (w.claimed_at is null or w.claimed_at < now() - make_interval(secs => greatest(60, least(p_lease_sec, 3600))))
  returning w.id, w.token, w.worker, w.sid, w.kind, w.payload, w.created_at;
$$;
create or replace function finish_inbox(p_ids uuid[]) returns int
language plpgsql security invoker set search_path = public, pg_temp as $$
declare n int;
begin
  update worker_inbox set applied_at = now(), claimed_at = null
   where id = any(p_ids) and user_id = auth.uid() and applied_at is null;
  get diagnostics n = row_count; return n;
end $$;
create or replace function release_inbox(p_ids uuid[]) returns int
language plpgsql security invoker set search_path = public, pg_temp as $$
declare n int;
begin
  update worker_inbox set claimed_at = null where id = any(p_ids) and user_id = auth.uid() and applied_at is null;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function claim_inbox(int), finish_inbox(uuid[]), release_inbox(uuid[]) from public, anon;
grant execute on function claim_inbox(int), finish_inbox(uuid[]), release_inbox(uuid[]) to authenticated;

-- reopen_shift must not delete hours that the owner's app is processing right now (claimed in the last 15 min)
create or replace function reopen_shift(p_shift uuid, p_token uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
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
end $$;
revoke all on function reopen_shift(uuid, uuid) from public, anon, authenticated;

-- (3) GPS: was the arrival confirmed by a fresh, accurate fix near the site?
alter table worker_shifts add column if not exists start_verified boolean;

-- (4) Push endpoints: ownership checked and written atomically, one lock per endpoint / Expo token,
--     shared by the owner path (push_subs) and the helper path (worker_links.expo_token).
create or replace function claim_push_endpoint(p_uid uuid, p_endpoint text, p_sub jsonb, p_device_hash text, p_ua text)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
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
  -- endpoint belongs to another account: only the same physical device may move it
  if (expo is not null and coalesce(ex.sub->>'device','') <> '' and ex.sub->>'device' = dev)
     or (expo is null and ex.sub->'keys'->>'p256dh' = p_sub->'keys'->>'p256dh' and ex.sub->'keys'->>'auth' = p_sub->'keys'->>'auth') then
    update push_subs set user_id = p_uid, sub = v_sub, ua = left(coalesce(p_ua,''),200), created_at = now() where endpoint = p_endpoint and user_id = ex.user_id;
    return 'rebind';
  end if;
  return 'conflict';
end $$;
revoke all on function claim_push_endpoint(uuid, text, jsonb, text, text) from public, anon, authenticated;

create or replace function claim_worker_push(p_token uuid, p_expo text, p_device_hash text, p_require_device boolean default false)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare l worker_links; dev text := coalesce(p_device_hash,''); bound text;
begin
  perform pg_advisory_xact_lock(hashtext('push:' || p_expo));
  select * into l from worker_links where token = p_token and not revoked for update;
  if not found then return 'no_link'; end if;
  if exists (select 1 from push_subs where endpoint = 'expo:' || p_expo and user_id = l.user_id) then return 'owner_device'; end if;
  if exists (select 1 from push_subs where endpoint = 'expo:' || p_expo and user_id <> l.user_id)
     or exists (select 1 from worker_links where expo_token = p_expo and user_id <> l.user_id) then return 'conflict'; end if;
  bound := l.geo_device;
  if bound is null and dev ~ '^[0-9a-f]{64}$' then update worker_links set geo_device = dev where token = p_token; bound := dev; end if;
  if bound is null and dev = '' and p_require_device and l.expo_token is not null and l.expo_token <> p_expo then return 'device_required'; end if;
  if bound is not null and dev <> bound and l.expo_token is distinct from p_expo then return 'device_mismatch'; end if;
  update worker_links set expo_token = null where expo_token = p_expo and user_id = l.user_id and token <> p_token;
  update worker_links set expo_token = p_expo where token = p_token;
  return 'ok';
end $$;
revoke all on function claim_worker_push(uuid, text, text, boolean) from public, anon, authenticated;

-- (2) Pin existing public links to the client they were made for (one-time; never done automatically by the app):
--  a) links tied to a project (invoice / sign-off / change order carry `sid`) take the project's clientId;
--  b) other links (client portal, estimate, bundle, 3D) — only when the name identifies exactly ONE client of that owner
--     AND that client already existed when the link was created (so a later namesake never inherits an old link).
--  Links that match neither stay unpinned and from now on show only records that are unpinned too.
update shared_quotes q set data = q.data || jsonb_build_object('clientId', e->>'clientId')
from user_statements s, jsonb_array_elements(s.statements) e
where s.user_id = q.user_id and not (q.data ? 'clientId') and q.data ? 'sid'
  and e->>'id' = q.data->>'sid' and coalesce(e->>'clientId','') <> '';

update shared_quotes q set data = q.data || jsonb_build_object('clientId', c.id::text)
from (select user_id, lower(regexp_replace(trim(data->>'name'),'\s+',' ','g')) n, min(id::text)::uuid id, count(*) k,
             min(nullif(data->>'createdAt','')::timestamptz) created
        from user_clients group by 1,2) c
where not (q.data ? 'clientId') and not (q.data ? 'sid') and coalesce(q.data->>'client','') <> ''
  and c.user_id = q.user_id and c.k = 1
  and c.created is not null and c.created <= q.created_at
  and c.n = lower(regexp_replace(trim(q.data->>'client'),'\s+',' ','g'));
