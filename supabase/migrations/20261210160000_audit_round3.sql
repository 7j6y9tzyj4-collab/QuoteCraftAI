-- Audit round 3 (2026-12-10): atomic GPS device binding, atomic shift reopen.
-- Additive only. No data deleted except converting test-only plaintext device ids to their hash.

-- (3) GPS device binding: store only sha256(device id); bind atomically (first device wins, row lock).
update worker_links set geo_device = encode(sha256(convert_to(geo_device,'UTF8')),'hex')
 where geo_device is not null and geo_device !~ '^[0-9a-f]{64}$';
create or replace function bind_geo_device(p_token uuid, p_device_hash text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare cur text;
begin
  if p_device_hash !~ '^[0-9a-f]{64}$' then raise exception 'bad device hash'; end if;
  update worker_links set geo_device = p_device_hash
   where token = p_token and geo_device is null and not revoked
   returning geo_device into cur;
  if cur is null then select geo_device into cur from worker_links where token = p_token; end if;
  return cur;   -- caller compares with its own hash: equal = this device owns the link
end $$;
revoke all on function bind_geo_device(uuid, text) from public, anon, authenticated;

-- (5) Reopen a just-closed GPS shift (worker stepped out and came back) atomically:
-- lock the shift and its hours rows; refuse if the owner already applied the hours or another shift is open.
create or replace function reopen_shift(p_shift uuid, p_token uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare s worker_shifts; applied int;
begin
  select * into s from worker_shifts where id = p_shift and token = p_token and end_at is not null and source = 'geo' for update;
  if not found then return false; end if;
  perform 1 from worker_inbox where kind = 'hours' and payload->>'shift' = p_shift::text for update;
  select count(*) into applied from worker_inbox where kind = 'hours' and payload->>'shift' = p_shift::text and applied_at is not null;
  if applied > 0 then return false; end if;
  if exists (select 1 from worker_shifts where token = p_token and end_at is null) then return false; end if;
  delete from worker_inbox where kind = 'hours' and payload->>'shift' = p_shift::text and applied_at is null;
  update worker_shifts set end_at = null, hours = null where id = p_shift;
  return true;
end $$;
revoke all on function reopen_shift(uuid, uuid) from public, anon, authenticated;
