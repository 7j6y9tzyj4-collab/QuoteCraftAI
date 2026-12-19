-- GPS-1s: GPS 2.0 server side in test mode (shadow). NOT applied to production without the owner's approval.
-- No raw coordinates anywhere: distances, accuracy, zones and decisions only.
-- Until this migration is applied the server reads no settings → the new logic stays OFF (fail-safe).

-- 1) Diagnostics of the new logic, next to the GPS-0 columns of the same event (one row per event, (token, eid) key unchanged)
alter table worker_geo_events add column if not exists phone_fired_at timestamptz;   -- when iOS fired the event (new app)
alter table worker_geo_events add column if not exists fix_at timestamptz;           -- time of the position that came with the event
alter table worker_geo_events add column if not exists attempts integer;             -- delivery attempts reported by the phone
alter table worker_geo_events add column if not exists app_version text;
alter table worker_geo_events add column if not exists domain text;                  -- NULL on old rows; new rows written explicitly
alter table worker_geo_events add column if not exists assignment_ref text;          -- renovation: project id(s); cleaning: a cleaning job
alter table worker_geo_events add column if not exists zone text;                    -- in / uncertain / out / unknown
alter table worker_geo_events add column if not exists decision_v2 text;
alter table worker_geo_events add column if not exists reason_v2 text;
alter table worker_geo_events add column if not exists confirm_v2 text;              -- result of a later position for the same event
alter table worker_geo_events add column if not exists confirm_reason_v2 text;
do $$ begin
  alter table worker_geo_events add constraint worker_geo_events_domain_chk check (domain is null or domain in ('renovation','cleaning'));
exception when duplicate_object then null; end $$;

-- 2) Mode switch per domain (and optionally per person) — changed on the server, no app reinstall.
--    person: worker link token (helpers) or 'owner'; NULL = the whole domain.
create table if not exists geo_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  domain text not null check (domain in ('renovation','cleaning')),
  person text,
  gps_mode text not null default 'shadow' check (gps_mode in ('off','shadow','live')),
  shadow_outer boolean not null default false,  -- test the larger iOS region (R + 50) already in shadow mode
  updated_at timestamptz not null default now()
);
create unique index if not exists geo_settings_one on geo_settings (user_id, domain, coalesce(person,''));
alter table geo_settings enable row level security;
drop policy if exists geo_settings_own on geo_settings;
create policy geo_settings_own on geo_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 3) Every mode change is logged (who, when, before → after)
create table if not exists geo_mode_log (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  domain text not null,
  person text,
  old_mode text,
  new_mode text not null,
  old_shadow_outer boolean,
  new_shadow_outer boolean,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
alter table geo_mode_log enable row level security;
drop policy if exists geo_mode_log_read on geo_mode_log;
create policy geo_mode_log_read on geo_mode_log for select to authenticated using (user_id = (select auth.uid()));

create or replace function geo_settings_log() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.gps_mode is distinct from old.gps_mode or new.shadow_outer is distinct from old.shadow_outer then
    insert into geo_mode_log (user_id, domain, person, old_mode, new_mode, old_shadow_outer, new_shadow_outer, changed_by)
    values (new.user_id, new.domain, new.person,
            case when tg_op = 'INSERT' then null else old.gps_mode end, new.gps_mode,
            case when tg_op = 'INSERT' then null else old.shadow_outer end, new.shadow_outer,
            auth.uid());
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function geo_settings_log() from public, anon, authenticated;
drop trigger if exists geo_settings_log on geo_settings;
create trigger geo_settings_log before insert or update on geo_settings for each row execute function geo_settings_log();

-- 4) Shifts: which business they belong to. NULL = renovation (all existing rows stay exactly as they are; nothing is rewritten).
alter table worker_shifts add column if not exists domain text;
