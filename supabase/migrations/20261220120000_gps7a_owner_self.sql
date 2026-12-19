-- GPS-7a: the owner's own GPS identity ("self link").
-- A self link is a SERVICE GPS token: it shares the GPS core with the helpers (events, diagnostics, device binding), but it is
-- never a helper link. The server decides what is a self link — a signed-in client can neither create one nor flip the flag.
-- Nothing existing is rewritten: every current link keeps self = false; no shift, event, inbox or hours row is touched.

alter table public.worker_links add column if not exists self boolean not null default false;
alter table public.worker_links add column if not exists gps_domain text;
do $$ begin
  alter table public.worker_links add constraint worker_links_gps_domain_check check (gps_domain is null or gps_domain in ('renovation','cleaning'));
exception when duplicate_object then null; end $$;

-- one active self link per owner and domain (renovation now; K&V Cleaning later gets its own)
create unique index if not exists worker_links_one_self on public.worker_links (user_id, coalesce(gps_domain,'renovation')) where self and not revoked;

-- The owner's browser keeps its RLS access to its own rows (helpers' links work exactly as before).
-- For self links the client may only revoke: it cannot create one, set/clear the flag, or edit any other field.
create or replace function public.worker_links_guard_self() returns trigger language plpgsql as $$
begin
  if current_user not in ('authenticated','anon') then return coalesce(new, old); end if;   -- server (service role) / migrations
  if tg_op = 'INSERT' then
    if new.self or new.gps_domain is not null then raise exception 'self links are created by the server' using errcode = '42501'; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.self is distinct from old.self or new.gps_domain is distinct from old.gps_domain then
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
drop trigger if exists worker_links_guard_self on public.worker_links;
create trigger worker_links_guard_self before insert or update on public.worker_links
  for each row execute function public.worker_links_guard_self();

-- Create or return the owner's self link (idempotent; concurrent calls get the same token). Server only.
create or replace function public.owner_self_link(p_user uuid, p_domain text default 'renovation') returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if p_user is null then raise exception 'user required'; end if;
  if p_domain is null or p_domain not in ('renovation','cleaning') then raise exception 'bad domain'; end if;
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'unknown user'; end if;
  select token into t from worker_links where user_id = p_user and self and not revoked and coalesce(gps_domain,'renovation') = p_domain limit 1;
  if t is not null then return t; end if;
  begin
    insert into worker_links (token, user_id, worker, rate, projects, self, gps_domain)
    values (gen_random_uuid(), p_user, 'Я', 0, '{}', true, p_domain) returning token into t;
  exception when unique_violation then
    select token into t from worker_links where user_id = p_user and self and not revoked and coalesce(gps_domain,'renovation') = p_domain limit 1;
  end;
  return t;
end $$;
revoke all on function public.owner_self_link(uuid, text) from public, anon, authenticated;
grant execute on function public.owner_self_link(uuid, text) to service_role;
