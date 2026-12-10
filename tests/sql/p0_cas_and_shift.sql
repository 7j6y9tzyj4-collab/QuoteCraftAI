-- Runs inside BEGIN ... ROLLBACK (no data is kept). Raises an exception on any failed assertion.
select set_config('qm.owner_user', :'owner_user', false);  -- psql variables are not substituted inside DO $$ … $$
begin;
do $$
declare uid uuid := current_setting('qm.owner_user')::uuid; sid text; r0 int; r1 int; res jsonb; item jsonb; ok boolean; sh uuid; n int;
begin
  -- statements: trigger bumps rev of the changed project only
  select e->>'id', coalesce((e->>'rev')::int,0) into sid, r0 from user_statements s, jsonb_array_elements(s.statements) e where s.user_id=uid limit 1;
  update user_statements set statements=(select jsonb_agg(case when e->>'id'=sid then e||'{"__t":1}'::jsonb else e end) from jsonb_array_elements(statements) e) where user_id=uid;
  select coalesce((e->>'rev')::int,0) into r1 from user_statements s, jsonb_array_elements(s.statements) e where s.user_id=uid and e->>'id'=sid;
  if r1 <> r0+1 then raise exception 'rev not bumped: % -> %', r0, r1; end if;

  -- CAS as the owner: stale rev -> conflict, fresh rev -> saved
  perform set_config('request.jwt.claims', json_build_object('sub',uid,'role','authenticated')::text, true);
  set local role authenticated;
  select e into item from user_statements s, jsonb_array_elements(s.statements) e where s.user_id=uid and e->>'id'=sid;
  res := save_statements_cas(jsonb_build_array(item || jsonb_build_object('rev', r0, '__stale', 1)), '{}');
  if not (res->'conflicts') ? sid then raise exception 'stale write was not rejected: %', res; end if;
  res := save_statements_cas(jsonb_build_array(item || jsonb_build_object('__fresh', 1)), '{}');
  if jsonb_array_length(res->'conflicts')>0 then raise exception 'fresh write rejected: %', res; end if;
  reset role;
  select e into item from user_statements s, jsonb_array_elements(s.statements) e where s.user_id=uid and e->>'id'=sid;
  if item ? '__stale' or not item ? '__fresh' then raise exception 'wrong content after CAS: %', item; end if;
  if (item->>'rev')::int <> r1+1 then raise exception 'rev after CAS %', item->>'rev'; end if;

  -- clients: revision bumps, conditional update with stale revision updates 0 rows
  update user_clients set data=data where id=(select id from user_clients where user_id=uid limit 1);
  update user_clients set data=data||'{"__x":1}' where user_id=uid and revision=-1; get diagnostics n=row_count;
  if n<>0 then raise exception 'stale client update applied'; end if;

  -- shift close: atomic + idempotent
  insert into worker_shifts(token,user_id,sid,worker,start_at,source) values ('6b9f75cb-a337-4102-9c84-e602db94d44b',uid,'test-sid','Test',now()-interval '3 hours','geo') returning id into sh;
  ok := close_shift(sh, now(), 3, '{"date":"2026-12-10","hours":3,"note":"t"}');
  if not ok then raise exception 'first close failed'; end if;
  ok := close_shift(sh, now(), 3, '{"date":"2026-12-10","hours":3,"note":"t"}');
  if ok then raise exception 'second close not idempotent'; end if;
  select count(*) into n from worker_inbox where payload->>'shift'=sh::text;
  if n<>1 then raise exception 'expected 1 inbox row, got %', n; end if;
  raise notice 'P0 SQL tests passed';
end $$;
select 'OK' as result;
rollback;
