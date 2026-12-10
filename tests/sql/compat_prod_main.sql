-- Backward compatibility: replays the write patterns used by the CURRENT production code (origin/main, cf21a4b)
-- against the migrated schema. Runs inside BEGIN ... ROLLBACK: nothing is kept.
-- psql -v owner_user=<uuid> -f tests/sql/compat_prod_main.sql
select set_config('qm.owner_user', :'owner_user', false);  -- psql variables are not substituted inside DO $$ … $$
begin;
do $$
declare uid uuid := current_setting('qm.owner_user')::uuid; n0 int; n1 int; r0 int; r1 int; s jsonb; cid uuid; tok uuid := gen_random_uuid(); lk uuid; sh uuid;
begin
  perform set_config('request.jwt.claims', json_build_object('sub',uid,'role','authenticated')::text, true);
  set local role authenticated;

  -- (a) PaymentsScreen (main): whole-list upsert of statements WITHOUT rev fields
  select statements into s from user_statements where user_id=uid;
  n0 := jsonb_array_length(s);
  select (s->0->>'rev')::int into r0;
  s := (select jsonb_agg(case when o=1 then (e - 'rev') || jsonb_build_object('note_compat_test','x') else e - 'rev' end order by o)
        from jsonb_array_elements(s) with ordinality t(e,o));
  insert into user_statements(user_id,statements,updated_at) values (uid,s,now())
    on conflict (user_id) do update set statements=excluded.statements, updated_at=excluded.updated_at;
  select jsonb_array_length(statements), (statements->0->>'rev')::int into n1, r1 from user_statements where user_id=uid;
  if n1<>n0 then raise exception 'statements count changed % -> %',n0,n1; end if;
  if r1<>coalesce(r0,0)+1 then raise exception 'changed project rev not bumped (% -> %)',r0,r1; end if;
  if exists (select 1 from user_statements, jsonb_array_elements(statements) with ordinality t(e,o) where user_id=uid and o>1 and not (e ? 'rev')) then
    raise exception 'unchanged projects lost rev'; end if;

  -- (b) upsertMerged (main): clients / estimates upsert WITHOUT revision column
  select id, revision into cid, r0 from user_clients where user_id=uid limit 1;
  insert into user_clients(id,user_id,data,updated_at) select id,user_id,data||'{"compat":1}',now() from user_clients where id=cid
    on conflict (id) do update set data=excluded.data, updated_at=excluded.updated_at;
  select revision into r1 from user_clients where id=cid;
  if r1<>r0+1 then raise exception 'client revision not bumped'; end if;
  insert into user_calc_estimates(id,user_id,data,updated_at) select id,user_id,data,now() from user_calc_estimates where user_id=uid limit 1
    on conflict (id) do update set data=excluded.data, updated_at=excluded.updated_at;

  -- (c) JobsSchedule / settings (main): upsert without schedule_rev
  select schedule_rev into r0 from user_settings where user_id=uid;
  insert into user_settings(user_id,schedule,updated_at) select user_id, coalesce(schedule,'[]')||'[]', now() from user_settings where user_id=uid
    on conflict (user_id) do update set schedule=excluded.schedule, updated_at=excluded.updated_at;
  insert into user_settings(user_id,company,updated_at) select user_id, company, now() from user_settings where user_id=uid
    on conflict (user_id) do update set company=excluded.company, updated_at=excluded.updated_at;

  -- (d) shared links (main): insert without expiry columns, then read the way main reads it
  insert into shared_quotes(token,user_id,data,status) values (tok,uid,'{"v":1,"kind":"invoice"}','sent');
  if not exists (select 1 from shared_quotes where token=tok and expires_at > now()+interval '364 days' and revoked_at is null) then
    raise exception 'new link default expiry missing'; end if;
  if (select count(*) from shared_quotes where user_id=uid and expires_at is not null and token<>tok) > 0 then
    raise exception 'existing links were given an expiry (would break old links)'; end if;

  reset role;
  -- (e) worker hours (main, service role): duplicate hours for one shift -> second insert is refused, first kept
  select token into lk from worker_links where user_id=uid limit 1;
  sh := gen_random_uuid();
  insert into worker_inbox(token,user_id,worker,sid,kind,payload) values (lk,uid,'compat','x','hours',jsonb_build_object('date','2026-12-10','hours',1,'shift',sh::text));
  begin
    insert into worker_inbox(token,user_id,worker,sid,kind,payload) values (lk,uid,'compat','x','hours',jsonb_build_object('date','2026-12-10','hours',1,'shift',sh::text));
    raise exception 'duplicate hours for one shift was accepted';
  exception when unique_violation then null; end;
  -- manual hours without a shift are still unlimited (main "action=hours")
  insert into worker_inbox(token,user_id,worker,sid,kind,payload) values (lk,uid,'compat','x','hours','{"date":"2026-12-10","hours":1}');
  insert into worker_inbox(token,user_id,worker,sid,kind,payload) values (lk,uid,'compat','x','hours','{"date":"2026-12-10","hours":1}');
  -- ai-usage (main, service role): settings upsert still works with billing guard
  update user_settings set updated_at=now() where user_id=uid;
end $$;
select 'COMPAT WITH PROD MAIN OK' as result;
rollback;
