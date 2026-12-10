-- Baseline snapshot of the public schema as it existed in production on 2026-12-10 (before the audit migrations).
-- Generated from the live catalog (pg_catalog). Idempotent: safe to run on an empty or existing database.
-- Order of later files: 20261209000000_baseline → 2026121012* audit P0 → 2026121013* audit P1.

-- ── tables ──────────────────────────────────────────────────────────────
create table if not exists public.app_secrets (key text primary key, value jsonb not null, created_at timestamptz not null default now());
create table if not exists public.ai_usage (user_id uuid, month text not null, calls integer not null default 0, cost numeric not null default 0, by_feature jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
create table if not exists public.calc_lessons (id uuid primary key default gen_random_uuid(), user_id uuid not null, text text not null, count integer not null default 1, source text, example text, active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.estimates (id text primary key, user_id uuid not null references auth.users(id) on delete cascade, estimate_data jsonb not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), share_token uuid unique, status text not null default 'draft', viewed_at timestamptz);
create table if not exists public.feedback (id uuid primary key default gen_random_uuid(), user_id uuid, email text, company text, screen text, text text not null, ua text, status text not null default 'new', created_at timestamptz not null default now());
create table if not exists public.geo_cache (address text primary key, lat double precision, lng double precision, created_at timestamptz not null default now());
create table if not exists public.i18n (key text primary key, en text, updated_at timestamptz not null default now());
create table if not exists public.kvc_teams (id uuid primary key default gen_random_uuid(), name text not null, cleaners text[] not null default '{}', created_at timestamptz not null default now());
create table if not exists public.kvc_members (team_id uuid not null references public.kvc_teams(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade, display_name text not null default '', role text not null default 'member', primary key (team_id, user_id));
create table if not exists public.kvc_leads (id uuid primary key default gen_random_uuid(), team_id uuid not null references public.kvc_teams(id) on delete cascade, source text not null default 'other', status text not null default 'new', client_name text not null default '', phone text not null default '', email text not null default '', address text not null default '', city text not null default '', zip text not null default '', service_type text not null default 'standard', beds integer not null default 1, baths integer not null default 1, sqft integer not null default 1000, addons text[] not null default '{}', preferred_date text not null default '', notes text not null default '', raw_text text not null default '', price numeric not null default 0, price_lines jsonb not null default '[]', price_override boolean not null default false, reply_text text not null default '', job_id uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), hours integer not null default 0);
create table if not exists public.kvc_jobs (id uuid primary key default gen_random_uuid(), team_id uuid not null references public.kvc_teams(id) on delete cascade, lead_id uuid references public.kvc_leads(id) on delete set null, date date not null, "time" text not null default '', client text not null default '', address text not null default '', type text not null default '', price numeric not null default 0, tip numeric not null default 0, crew text[] not null default '{}', payments jsonb not null default '[]', note text not null default '', created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.kvc_expenses (id uuid primary key default gen_random_uuid(), team_id uuid not null references public.kvc_teams(id) on delete cascade, date date not null, amount numeric not null default 0, kind text not null default 'Thumbtack', note text not null default '', created_at timestamptz not null default now(), paid_by text not null default '');
create table if not exists public.kvc_push_subs (endpoint text primary key, user_id uuid not null, team_id uuid, sub jsonb not null, created_at timestamptz not null default now());
create table if not exists public.mail_receipts (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, msg_id text not null, store text, subject text, payload jsonb not null default '{}', sid text, suggest text, reason text, confidence numeric, status text not null default 'review' check (status in ('auto','review','applied','skipped')), created_at timestamptz not null default now(), applied_at timestamptz, unique (user_id, msg_id));
create table if not exists public.push_subs (endpoint text primary key, user_id uuid not null references auth.users(id) on delete cascade, sub jsonb not null, ua text, created_at timestamptz not null default now());
create table if not exists public.rate_hits (id bigserial primary key, key text not null, at timestamptz not null default now());
create table if not exists public.scan_devices (key text primary key, user_id uuid not null references auth.users(id) on delete cascade, name text, created_at timestamptz not null default now(), last_seen timestamptz);
create table if not exists public.scan_inbox (token text primary key, user_id uuid not null references auth.users(id) on delete cascade, survey_id text, room_id text, payload jsonb, created_at timestamptz not null default now(), used_at timestamptz, pin text);
create table if not exists public.shared_quotes (token uuid primary key, user_id uuid not null references auth.users(id) on delete cascade, data jsonb not null, status text not null default 'sent', viewed_at timestamptz, accepted_at timestamptz, accepted_name text, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.shared_quote_versions (id uuid primary key default gen_random_uuid(), token uuid not null, user_id uuid not null, data jsonb not null, total numeric, made_at timestamptz, replaced_at timestamptz not null default now());
create table if not exists public.shop_items (id uuid primary key default gen_random_uuid(), user_id uuid not null, sid text not null, text text not null, done boolean not null default false, by text, created_at timestamptz not null default now(), done_at timestamptz, kind text not null default 'shop');
create table if not exists public.site_leads (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now(), source text, name text not null, phone text, address text, description text, calc_type text, calc_range text, calc_summary text, photos jsonb not null default '[]', status text not null default 'new' check (status in ('new','contacted','scheduled','closed')));
create table if not exists public.stripe_payments (id text primary key, user_id uuid not null, sid text not null, payment jsonb not null, session text, created_at timestamptz not null default now());
create table if not exists public.user_calc_estimates (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade, data jsonb not null, updated_at timestamptz not null default now());
create table if not exists public.user_calc_prices (user_id uuid primary key references auth.users(id) on delete cascade, calc_overrides jsonb not null default '{}', updated_at timestamptz not null default now());
create table if not exists public.user_clients (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade, data jsonb not null default '{}', updated_at timestamptz not null default now());
create table if not exists public.user_note_templates (user_id uuid primary key references auth.users(id) on delete cascade, templates jsonb not null default '[]', updated_at timestamptz not null default now());
create table if not exists public.user_prices (user_id uuid primary key references auth.users(id) on delete cascade, prices_data jsonb not null, updated_at timestamptz not null default now());
create table if not exists public.user_settings (user_id uuid primary key references auth.users(id) on delete cascade, min_job_price numeric default 0, updated_at timestamptz default now(), zelle text, schedule jsonb not null default '[]', mail_key uuid unique, ui jsonb, ai_limit numeric, allow_translator boolean not null default false, company jsonb, zip text, region_factor numeric, sub_status text, sub_customer text, sub_id text, sub_period_end timestamptz, trial_ends timestamptz);
create table if not exists public.user_statements (user_id uuid primary key references auth.users(id) on delete cascade, statements jsonb not null default '[]', updated_at timestamptz not null default now());
create table if not exists public.worker_links (token uuid primary key, user_id uuid not null references auth.users(id) on delete cascade, worker text not null, rate numeric not null default 0, projects text[] not null default '{}', revoked boolean not null default false, created_at timestamptz not null default now(), expo_token text, geo_status text, geo_status_at timestamptz, last_orphan_at timestamptz);
create table if not exists public.worker_shifts (id uuid primary key default gen_random_uuid(), token uuid not null, user_id uuid not null, sid text not null, worker text not null, start_at timestamptz not null default now(), start_lat double precision, start_lng double precision, start_acc double precision, start_dist_m double precision, end_at timestamptz, end_lat double precision, end_lng double precision, end_acc double precision, end_dist_m double precision, hours numeric, site_lat double precision, site_lng double precision, created_at timestamptz not null default now(), source text);
create table if not exists public.worker_inbox (id uuid primary key default gen_random_uuid(), token uuid not null, user_id uuid not null references auth.users(id) on delete cascade, worker text not null, sid text not null, kind text not null check (kind in ('hours','receipt','photo')), payload jsonb not null default '{}', created_at timestamptz not null default now(), applied_at timestamptz);
create table if not exists public.worker_gaps (id uuid primary key default gen_random_uuid(), token text not null, user_id uuid not null, sid text not null, worker text, from_at timestamptz not null, to_at timestamptz not null, answer text, created_at timestamptz not null default now());

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname='public' loop execute format('alter table public.%I enable row level security', t); end loop;
end $$;

-- ── indexes ─────────────────────────────────────────────────────────────
create index if not exists rate_hits_key_at on public.rate_hits (key, at);
create index if not exists mail_receipts_pending on public.mail_receipts (user_id) where applied_at is null;
create index if not exists site_leads_user_created on public.site_leads (user_id, created_at desc);
create index if not exists shop_items_sid on public.shop_items (user_id, sid);
create index if not exists shop_items_kind on public.shop_items (user_id, sid, kind);
create index if not exists estimates_user_id_idx on public.estimates (user_id);
create index if not exists estimates_share_token_idx on public.estimates (share_token);
create index if not exists user_clients_user_idx on public.user_clients (user_id);
create index if not exists kvc_expenses_team_date on public.kvc_expenses (team_id, date);
create index if not exists shared_quote_versions_token_idx on public.shared_quote_versions (token, replaced_at desc);
create unique index if not exists ai_usage_um on public.ai_usage (coalesce(user_id,'00000000-0000-0000-0000-000000000000'::uuid), month);
create index if not exists calc_lessons_user on public.calc_lessons (user_id, active);
create index if not exists scan_inbox_user_idx on public.scan_inbox (user_id);
create index if not exists scan_inbox_pin_idx on public.scan_inbox (pin);
create index if not exists kvc_jobs_team_date on public.kvc_jobs (team_id, date);
create index if not exists kvc_leads_team_created on public.kvc_leads (team_id, created_at desc);
create index if not exists worker_inbox_user_pending on public.worker_inbox (user_id) where applied_at is null;
create index if not exists scan_devices_user_idx on public.scan_devices (user_id);
create index if not exists worker_shifts_open on public.worker_shifts (token) where end_at is null;
create unique index if not exists worker_shifts_one_open on public.worker_shifts (token) where end_at is null;
create index if not exists push_subs_user on public.push_subs (user_id);
create index if not exists worker_gaps_token on public.worker_gaps (token) where answer is null;

-- ── functions ───────────────────────────────────────────────────────────
create or replace function public.kvc_my_teams() returns setof uuid language sql stable security definer set search_path to 'public'
as $$ select team_id from public.kvc_members where user_id = auth.uid() $$;

create or replace function public.rate_hit(p_key text, p_max integer, p_window_sec integer) returns boolean language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  delete from rate_hits where at < now()-interval '1 day';
  select count(*) into n from rate_hits where key=p_key and at > now()-make_interval(secs=>p_window_sec);
  if n>=p_max then return false; end if;
  insert into rate_hits(key) values(p_key);
  return true;
end $$;

create or replace function public.ai_track(p_user uuid, p_month text, p_feature text, p_cost numeric) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  update ai_usage set calls=calls+1,cost=cost+p_cost,
    by_feature=jsonb_set(by_feature,array[p_feature],to_jsonb(coalesce((by_feature->>p_feature)::int,0)+1)),updated_at=now()
  where coalesce(user_id,'00000000-0000-0000-0000-000000000000'::uuid)=coalesce(p_user,'00000000-0000-0000-0000-000000000000'::uuid) and month=p_month;
  if not found then insert into ai_usage(user_id,month,calls,cost,by_feature) values(p_user,p_month,1,p_cost,jsonb_build_object(p_feature,1)); end if;
end $$;

create or replace function public.keep_quote_version() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if (old.data->'lines') is distinct from (new.data->'lines') or (old.data->'optional') is distinct from (new.data->'optional')
     or (old.data->'totals') is distinct from (new.data->'totals') or (old.data->'notes') is distinct from (new.data->'notes')
     or (old.data->'tiers') is distinct from (new.data->'tiers') then
    insert into public.shared_quote_versions(token,user_id,data,total,made_at)
    values(old.token,old.user_id,old.data,nullif(old.data->'totals'->>'total','')::numeric,coalesce(old.updated_at,old.created_at));
  end if;
  return new;
end $$;

create or replace function public.add_statement_payment(p_user uuid, p_sid text, p_payment jsonb) returns boolean language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  update user_statements set statements=(select jsonb_agg(case when e->>'id'=p_sid and not exists(select 1 from jsonb_array_elements(coalesce(e->'payments','[]'::jsonb)) p where p->>'id'=p_payment->>'id')
     then jsonb_set(jsonb_set(e,'{payments}',coalesce(e->'payments','[]'::jsonb)||jsonb_build_array(p_payment)),'{updatedAt}',to_jsonb(to_char(now() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))) else e end order by o) from jsonb_array_elements(statements) with ordinality x(e,o)),
   updated_at=now()
  where user_id=p_user;
  get diagnostics n=row_count; return n>0;
end $$;

create or replace function public.set_receipt_payer(p_user uuid, p_sid text, p_rid text, p_paid text) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  update user_statements set statements=(
    select jsonb_agg(case when s->>'id'=p_sid then jsonb_set(s,'{receipts}',(select coalesce(jsonb_agg(case when r->>'id'=p_rid then r||jsonb_build_object('paidBy',p_paid) else r end order by ro),'[]'::jsonb) from jsonb_array_elements(s->'receipts') with ordinality x(r,ro))) else s end order by so)
    from jsonb_array_elements(statements) with ordinality y(s,so)), updated_at=now()
  where user_id=p_user;
end $$;

create or replace function public.save_statements(p_changed jsonb, p_deleted text[]) returns void language plpgsql set search_path to 'public' as $$
declare cur jsonb; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select statements into cur from user_statements where user_id=uid for update;
  cur:=coalesce(cur,'[]'::jsonb);
  with ch as (select e, e->>'id' id from jsonb_array_elements(coalesce(p_changed,'[]'::jsonb)) e),
  kept as (select coalesce(ch.e,x.e) e, x.ord from jsonb_array_elements(cur) with ordinality x(e,ord) left join ch on ch.id=x.e->>'id' where not ((x.e->>'id')=any(coalesce(p_deleted,'{}'::text[])))),
  added as (select ch.e, 1000000+row_number() over () ord from ch where not exists(select 1 from jsonb_array_elements(cur) y where y->>'id'=ch.id))
  select coalesce(jsonb_agg(z.e order by z.ord),'[]'::jsonb) into cur from (select e,ord from kept union all select e,ord from added) z;
  insert into user_statements(user_id,statements,updated_at) values(uid,cur,now()) on conflict (user_id) do update set statements=excluded.statements, updated_at=now();
end $$;

create or replace function public.protect_billing_cols() returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(),'') = 'service_role' or current_user in ('postgres','supabase_admin') then return new; end if;
  if tg_op='INSERT' then
    new.sub_status:=null; new.sub_customer:=null; new.sub_id:=null; new.sub_period_end:=null; new.trial_ends:=null; new.ai_limit:=null; new.allow_translator:=false;
  else
    new.sub_status:=old.sub_status; new.sub_customer:=old.sub_customer; new.sub_id:=old.sub_id; new.sub_period_end:=old.sub_period_end; new.trial_ends:=old.trial_ends; new.ai_limit:=old.ai_limit; new.allow_translator:=old.allow_translator;
  end if;
  return new;
end $$;

revoke all on function public.rate_hit(text,integer,integer), public.ai_track(uuid,text,text,numeric), public.add_statement_payment(uuid,text,jsonb), public.set_receipt_payer(uuid,text,text,text) from public, anon, authenticated;

-- ── triggers ────────────────────────────────────────────────────────────
drop trigger if exists keep_quote_version on public.shared_quotes;
create trigger keep_quote_version before update on public.shared_quotes for each row execute function public.keep_quote_version();
drop trigger if exists trg_protect_billing on public.user_settings;
create trigger trg_protect_billing before insert or update on public.user_settings for each row execute function public.protect_billing_cols();

-- ── row level security policies ─────────────────────────────────────────
do $$ declare r record; begin
  for r in select * from (values
    ('estimates','Users can view own estimates','select','authenticated','(( select auth.uid()) = user_id)',null),
    ('estimates','Users can insert own estimates','insert','authenticated',null,'(( select auth.uid()) = user_id)'),
    ('estimates','Users can update own estimates','update','authenticated','(( select auth.uid()) = user_id)','(( select auth.uid()) = user_id)'),
    ('estimates','Users can delete own estimates','delete','authenticated','(( select auth.uid()) = user_id)',null),
    ('user_prices','Users can view own prices','select','authenticated','(auth.uid() = user_id)',null),
    ('user_prices','Users can insert own prices','insert','authenticated',null,'(auth.uid() = user_id)'),
    ('user_prices','Users can update own prices','update','authenticated','(auth.uid() = user_id)','(auth.uid() = user_id)'),
    ('user_calc_prices','own calc prices','all','public','(auth.uid() = user_id)','(auth.uid() = user_id)'),
    ('user_note_templates','own note templates','all','public','(auth.uid() = user_id)','(auth.uid() = user_id)'),
    ('user_statements','own statements','all','public','(auth.uid() = user_id)','(auth.uid() = user_id)'),
    ('user_settings','own settings','all','public','(auth.uid() = user_id)','(auth.uid() = user_id)'),
    ('user_clients','user_clients select own','select','public','(auth.uid() = user_id)',null),
    ('user_clients','user_clients insert own','insert','public',null,'(auth.uid() = user_id)'),
    ('user_clients','user_clients update own','update','public','(auth.uid() = user_id)','(auth.uid() = user_id)'),
    ('user_clients','user_clients delete own','delete','public','(auth.uid() = user_id)',null),
    ('user_calc_estimates','own calc select','select','public','(auth.uid() = user_id)',null),
    ('user_calc_estimates','own calc insert','insert','public',null,'(auth.uid() = user_id)'),
    ('user_calc_estimates','own calc update','update','public','(auth.uid() = user_id)',null),
    ('user_calc_estimates','own calc delete','delete','public','(auth.uid() = user_id)',null),
    ('shared_quotes','own quotes select','select','public','(auth.uid() = user_id)',null),
    ('shared_quotes','own quotes insert','insert','public',null,'(auth.uid() = user_id)'),
    ('shared_quotes','own quotes update','update','public','(auth.uid() = user_id)',null),
    ('shared_quote_versions','own quote versions select','select','public','(auth.uid() = user_id)',null),
    ('scan_inbox','scan_inbox select own','select','public','(auth.uid() = user_id)',null),
    ('scan_inbox','scan_inbox insert own','insert','public',null,'(auth.uid() = user_id)'),
    ('scan_inbox','scan_inbox delete own','delete','public','(auth.uid() = user_id)',null),
    ('site_leads','site_leads select own','select','public','(auth.uid() = user_id)',null),
    ('site_leads','site_leads update own','update','public','(auth.uid() = user_id)','(auth.uid() = user_id)'),
    ('site_leads','site_leads delete own','delete','public','(auth.uid() = user_id)',null),
    ('worker_links','own worker links','all','public','(auth.uid() = user_id)','(auth.uid() = user_id)'),
    ('worker_inbox','own worker inbox','all','public','(auth.uid() = user_id)','(auth.uid() = user_id)'),
    ('mail_receipts','own mail receipts','all','public','(auth.uid() = user_id)','(auth.uid() = user_id)'),
    ('ai_usage','own ai usage','select','public','(auth.uid() = user_id)',null),
    ('stripe_payments','own read','select','public','(auth.uid() = user_id)',null),
    ('worker_shifts','own read','select','public','(auth.uid() = user_id)',null),
    ('kvc_teams','kvc team read','select','public','(id in (select kvc_my_teams()))',null),
    ('kvc_teams','kvc team update','update','public','(id in (select kvc_my_teams()))',null),
    ('kvc_members','kvc members read','select','public','(team_id in (select kvc_my_teams()))',null),
    ('kvc_leads','kvc leads all','all','public','(team_id in (select kvc_my_teams()))','(team_id in (select kvc_my_teams()))'),
    ('kvc_jobs','kvc jobs all','all','public','(team_id in (select kvc_my_teams()))','(team_id in (select kvc_my_teams()))'),
    ('kvc_expenses','kvc expenses all','all','public','(team_id in (select kvc_my_teams()))','(team_id in (select kvc_my_teams()))')
  ) v(tbl,name,cmd,role,q,w) loop
    execute format('drop policy if exists %I on public.%I', r.name, r.tbl);
    execute format('create policy %I on public.%I for %s to %s%s%s', r.name, r.tbl, r.cmd, r.role,
      coalesce(' using '||r.q,''), coalesce(' with check '||r.w,''));
  end loop;
end $$;

-- storage: receipts bucket, each user only inside their own folder <uid>/...
insert into storage.buckets (id, name, public) values ('receipts','receipts',false), ('backups','backups',false), ('kvc-backups','kvc-backups',false) on conflict (id) do nothing;
drop policy if exists "receipts own read" on storage.objects;
create policy "receipts own read" on storage.objects for select using (bucket_id = 'receipts' and (auth.uid())::text = (storage.foldername(name))[1]);
drop policy if exists "receipts own insert" on storage.objects;
create policy "receipts own insert" on storage.objects for insert with check (bucket_id = 'receipts' and (auth.uid())::text = (storage.foldername(name))[1]);
drop policy if exists "receipts own update" on storage.objects;
create policy "receipts own update" on storage.objects for update using (bucket_id = 'receipts' and (auth.uid())::text = (storage.foldername(name))[1]);
drop policy if exists "receipts own delete" on storage.objects;
create policy "receipts own delete" on storage.objects for delete using (bucket_id = 'receipts' and (auth.uid())::text = (storage.foldername(name))[1]);
