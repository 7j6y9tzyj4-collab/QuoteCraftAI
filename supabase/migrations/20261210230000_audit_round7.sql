-- Audit round 7 (2026-12-10). NOT applied to production. Requires 20261210200000 + 20261210220000.
-- Additive except finish_geo_event's return type (void → boolean); no data deleted.

-- (5) finish_geo_event confirms the real update: true only when the event row existed and was marked processed
--     (or, for p_ok = false, removed while still pending). The server treats anything but an explicit true as "not confirmed".
drop function if exists finish_geo_event(uuid, text, boolean);
create function finish_geo_event(p_token uuid, p_eid text, p_ok boolean) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if p_ok then
    update worker_geo_events set status = 'processed', claimed_at = null where token = p_token and eid = p_eid;
  else
    delete from worker_geo_events where token = p_token and eid = p_eid and status = 'pending';
  end if;
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke all on function finish_geo_event(uuid, text, boolean) from public, anon, authenticated;

-- (4) reopen_shift with the event time: the return must not be earlier than the recorded exit, must be within the
--     20-minute rejoin window, and no other shift of this helper may have ended after the exit (newer activity).
create or replace function reopen_shift(p_shift uuid, p_token uuid, p_at timestamptz) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare s worker_shifts; busy int;
begin
  if p_at is null then return false; end if;
  select * into s from worker_shifts where id = p_shift and token = p_token and end_at is not null and source = 'geo' for update;
  if not found then return false; end if;
  if p_at < s.end_at or p_at - s.end_at >= interval '20 minutes' then return false; end if;   -- return before the exit / too late
  if exists (select 1 from worker_shifts where token = p_token and id <> p_shift and end_at is not null and end_at > s.end_at) then
    return false;                                              -- a newer shift already ended: this exit is not the latest
  end if;
  perform 1 from worker_inbox where kind = 'hours' and payload->>'shift' = p_shift::text for update;
  select count(*) into busy from worker_inbox w where w.kind = 'hours' and w.payload->>'shift' = p_shift::text
     and (w.applied_at is not null or w.claimed_at > now() - interval '15 minutes' or inbox_entry_stored(w.user_id, w));
  if busy > 0 then return false; end if;
  if exists (select 1 from worker_shifts where token = p_token and end_at is null) then return false; end if;
  delete from worker_inbox where kind = 'hours' and payload->>'shift' = p_shift::text and applied_at is null;
  update worker_shifts set end_at = null, hours = null where id = p_shift;
  return true;
end $$;
revoke all on function reopen_shift(uuid, uuid, timestamptz) from public, anon, authenticated;

-- The 2-argument version (called by the current production code) keeps working, now with the same time rules (event time = now).
create or replace function reopen_shift(p_shift uuid, p_token uuid) returns boolean
language sql security definer set search_path = public, pg_temp as $$ select reopen_shift(p_shift, p_token, now()) $$;
revoke all on function reopen_shift(uuid, uuid) from public, anon, authenticated;
