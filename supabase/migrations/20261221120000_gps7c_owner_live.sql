-- GPS-7 (owner hours): the moment from which the owner's own GPS writes REAL hours into "Me".
-- NULL (default) = test data only (GPS-7a behaviour). Set ONLY by the server / an approved SQL update — never by the client.
-- Events from before that moment stay test data (no retroactive hours). Nothing existing is rewritten.
alter table public.worker_links add column if not exists self_live_since timestamptz;

create or replace function public.worker_links_guard_self() returns trigger language plpgsql as $$
begin
  if current_user not in ('authenticated','anon') then return coalesce(new, old); end if;   -- server (service role) / migrations
  if tg_op = 'DELETE' then
    -- a self link is only revoked, never deleted by the client (deleting would free its token for re-use as a helper link)
    if old.self then raise exception 'a self link can only be revoked by the owner' using errcode = '42501'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.self or new.gps_domain is not null or new.self_live_since is not null then
      raise exception 'self links are created by the server' using errcode = '42501';
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.self is distinct from old.self or new.gps_domain is distinct from old.gps_domain or new.self_live_since is distinct from old.self_live_since then
      raise exception 'self flag is set by the server' using errcode = '42501';
    end if;
    if old.self and (new.token, new.user_id, new.worker, new.rate, new.projects, new.expo_token, new.geo_device)
                    is distinct from (old.token, old.user_id, old.worker, old.rate, old.projects, old.expo_token, old.geo_device) then
      raise exception 'a self link can only be revoked by the owner' using errcode = '42501';
    end if;
    if old.self and old.revoked and not new.revoked then
      raise exception 'a revoked self link cannot be restored; ask the server for a new one' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.worker_links_guard_self() from public, anon, authenticated;
drop trigger if exists worker_links_guard_self_delete on public.worker_links;
create trigger worker_links_guard_self_delete before delete on public.worker_links
  for each row execute function public.worker_links_guard_self();
