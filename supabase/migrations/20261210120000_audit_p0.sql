-- Audit 2026-12-10, P0: optimistic locking, atomic shift close, geo replay protection
-- Safe/idempotent: only adds columns, indexes, functions, triggers. No data is deleted.

-- (1) Optimistic locking: row revisions bumped by the server on every update
alter table user_clients        add column if not exists revision int not null default 0;
alter table user_calc_estimates add column if not exists revision int not null default 0;
alter table user_settings       add column if not exists schedule_rev int not null default 0;

create or replace function bump_revision() returns trigger language plpgsql as $$
begin new.revision := old.revision + 1; return new; end $$;
drop trigger if exists trg_rev_clients on user_clients;
create trigger trg_rev_clients before update on user_clients for each row execute function bump_revision();
drop trigger if exists trg_rev_calcs on user_calc_estimates;
create trigger trg_rev_calcs before update on user_calc_estimates for each row execute function bump_revision();

create or replace function bump_schedule_rev() returns trigger language plpgsql as $$
begin
  if new.schedule is distinct from old.schedule then new.schedule_rev := old.schedule_rev + 1;
  else new.schedule_rev := old.schedule_rev; end if;
  return new;
end $$;
drop trigger if exists trg_rev_schedule on user_settings;
create trigger trg_rev_schedule before update on user_settings for each row execute function bump_schedule_rev();

-- per-project revision inside user_statements.statements[] (every writer bumps it automatically)
create or replace function bump_statement_revs() returns trigger language plpgsql as $$
declare olds jsonb;
begin
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_object_agg(e->>'id', e), '{}'::jsonb) into olds from jsonb_array_elements(coalesce(old.statements,'[]'::jsonb)) e;
  else olds := '{}'::jsonb; end if;
  new.statements := (
    select coalesce(jsonb_agg(
      case when olds ? (e->>'id') then
             case when (e - 'rev') = ((olds->(e->>'id')) - 'rev')
                  then e || jsonb_build_object('rev', coalesce((olds->(e->>'id')->>'rev')::int, 0))
                  else e || jsonb_build_object('rev', coalesce((olds->(e->>'id')->>'rev')::int, 0) + 1) end
           else e || jsonb_build_object('rev', coalesce((e->>'rev')::int, 0)) end
      order by o), '[]'::jsonb)
    from jsonb_array_elements(coalesce(new.statements,'[]'::jsonb)) with ordinality t(e,o));
  return new;
end $$;
drop trigger if exists trg_rev_statements on user_statements;
create trigger trg_rev_statements before insert or update of statements on user_statements for each row execute function bump_statement_revs();

-- compare-and-swap save: a changed project is written only if its rev still equals the rev the client started from
create or replace function save_statements_cas(p_changed jsonb, p_deleted text[]) returns jsonb
language plpgsql set search_path to 'public' as $$
declare cur jsonb; uid uuid := auth.uid(); conflicts text[];
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select statements into cur from user_statements where user_id = uid for update;
  cur := coalesce(cur, '[]'::jsonb);
  select coalesce(array_agg(ch->>'id'), '{}') into conflicts
    from jsonb_array_elements(coalesce(p_changed,'[]'::jsonb)) ch
    join jsonb_array_elements(cur) x on x->>'id' = ch->>'id'
    where coalesce((x->>'rev')::int,0) <> coalesce((ch->>'rev')::int,0);
  with ch as (select e, e->>'id' id from jsonb_array_elements(coalesce(p_changed,'[]'::jsonb)) e where not ((e->>'id') = any(conflicts))),
  kept as (select coalesce(ch.e, x.e) e, x.ord from jsonb_array_elements(cur) with ordinality x(e,ord) left join ch on ch.id = x.e->>'id'
           where not ((x.e->>'id') = any(coalesce(p_deleted,'{}'::text[])))),
  added as (select ch.e, 1000000 + row_number() over () ord from ch where not exists (select 1 from jsonb_array_elements(cur) y where y->>'id' = ch.id))
  select coalesce(jsonb_agg(z.e order by z.ord), '[]'::jsonb) into cur from (select e, ord from kept union all select e, ord from added) z;
  insert into user_statements(user_id, statements, updated_at) values (uid, cur, now())
    on conflict (user_id) do update set statements = excluded.statements, updated_at = now();
  return jsonb_build_object('conflicts', to_jsonb(conflicts),
    'revs', (select coalesce(jsonb_object_agg(e->>'id', coalesce((e->>'rev')::int,0)), '{}'::jsonb)
             from user_statements s, jsonb_array_elements(s.statements) e where s.user_id = uid));
end $$;
revoke all on function save_statements_cas(jsonb, text[]) from public, anon;
grant execute on function save_statements_cas(jsonb, text[]) to authenticated;

-- (2) Atomic + idempotent shift close: one hours record per shift
create unique index if not exists worker_inbox_one_hours_per_shift on worker_inbox ((payload->>'shift')) where kind = 'hours' and payload ? 'shift';
create or replace function close_shift(p_shift uuid, p_end timestamptz, p_hours numeric, p_inbox jsonb) returns boolean
language plpgsql security definer set search_path to 'public' as $$
declare s worker_shifts;
begin
  update worker_shifts set end_at = p_end, hours = p_hours where id = p_shift and end_at is null returning * into s;
  if not found then return false; end if;
  if p_inbox is not null then
    insert into worker_inbox(token, user_id, worker, sid, kind, payload)
    values (s.token, s.user_id, s.worker, s.sid, 'hours', p_inbox || jsonb_build_object('shift', s.id::text))
    on conflict do nothing;
  end if;
  return true;
end $$;
revoke all on function close_shift(uuid, timestamptz, numeric, jsonb) from public, anon, authenticated;

-- (3) Geo events: replay protection + device binding
create table if not exists worker_geo_events (
  token uuid not null, eid text not null, event text, at timestamptz, created_at timestamptz not null default now(),
  primary key (token, eid));
alter table worker_geo_events enable row level security;
alter table worker_links add column if not exists geo_device text;
