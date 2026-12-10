-- Round 6. Runs inside BEGIN ... ROLLBACK on a database with migrations up to 20261210220000 (local test DB; not production).
-- psql -v owner_user=<uuid> -v second_user=<uuid> -f tests/sql/round6.sql
select set_config('qm.owner_user', :'owner_user', false), set_config('qm.second_user', :'second_user', false);  -- psql variables are not substituted inside DO $$ … $$
begin;
do $$
declare a uuid := current_setting('qm.owner_user')::uuid; b uuid := current_setting('qm.second_user')::uuid;
  tok uuid := gen_random_uuid(); sh uuid; rid uuid; c uuid; done uuid[]; n int; r text; sid text;
  hd text := encode(sha256('dev-A-0123456789'::bytea),'hex'); hd2 text := encode(sha256('dev-B-0123456789'::bytea),'hex');
begin
  select e->>'id' into sid from user_statements s, jsonb_array_elements(s.statements) e where s.user_id=a and not coalesce((e->>'own')::bool,false) limit 1;
  insert into worker_links(token,user_id,worker,projects) values (tok,a,'🧪 r6',array[sid]);

  -- (3) save OK → crash before finish_inbox → lease expired → helper returns → reopen_shift must NOT delete the hours
  insert into worker_shifts(token,user_id,sid,worker,start_at,source) values (tok,a,sid,'🧪 r6',now()-interval '3 hours','geo') returning id into sh;
  perform close_shift(sh, now()-interval '10 minutes', 3, '{"date":"2026-12-10","hours":3}');
  select id into rid from worker_inbox where payload->>'shift'=sh::text;
  perform set_config('request.jwt.claims', json_build_object('sub',a,'role','authenticated')::text, true);
  set local role authenticated;
  select max(claim_id::text)::uuid into c from claim_inbox(600) where id=rid;
  reset role;
  -- the owner's app saved the entry into the account (saveCloud OK) …
  update user_statements set statements=(select jsonb_agg(case when e->>'id'=sid then
      e || jsonb_build_object('workLog', coalesce(e->'workLog','[]')||jsonb_build_array(jsonb_build_object('id',rid::text,'inbox',rid::text,'hours',3))) else e end)
      from jsonb_array_elements(statements) e) where user_id=a;
  -- … then crashed before finish_inbox; the 10-min lease and the 15-min reopen guard both expire
  update worker_inbox set claimed_at=now()-interval '20 minutes' where id=rid;
  if reopen_shift(sh, tok) then raise exception 'reopen_shift deleted hours already stored in the account'; end if;
  select count(*) into n from worker_inbox where id=rid; if n<>1 then raise exception 'hours row deleted'; end if;
  if (select end_at from worker_shifts where id=sh) is null then raise exception 'old shift reopened'; end if;
  -- recovery: next run re-claims and finishes (entry is stored) → applied exactly once
  set local role authenticated;
  select max(claim_id::text)::uuid into c from claim_inbox(600) where id=rid;
  done := finish_inbox(c, array[rid]); if not (rid = any(done)) then raise exception 'recovery finish failed'; end if;
  reset role;
  -- control: not stored, lease expired → reopen still works
  insert into worker_shifts(token,user_id,sid,worker,start_at,source) values (tok,a,sid,'🧪 r6',now()-interval '2 hours','geo') returning id into sh;
  perform close_shift(sh, now()-interval '5 minutes', 2, '{"date":"2026-12-10","hours":2}');
  if not reopen_shift(sh, tok) then raise exception 'reopen refused for a row that was never stored'; end if;

  -- (2) retried GPS event does not create a second break
  insert into worker_gaps(token,user_id,sid,worker,from_at,to_at) values (tok,a,sid,'🧪 r6','2026-12-10T12:00:00Z','2026-12-10T12:40:00Z') on conflict (token,from_at) do nothing;
  insert into worker_gaps(token,user_id,sid,worker,from_at,to_at) values (tok,a,sid,'🧪 r6','2026-12-10T12:00:00Z','2026-12-10T12:40:00Z') on conflict (token,from_at) do nothing;
  select count(*) into n from worker_gaps where token::text=tok::text; if n<>1 then raise exception 'duplicate break: %', n; end if;

  -- (5) push: a failed owner claim must not remove the helper's binding
  update worker_links set geo_device=hd, expo_token='ExponentPushToken[r6helper0001]' where token=tok;
  insert into push_subs(endpoint,user_id,sub) values ('expo:ExponentPushToken[r6helper0001]', b, jsonb_build_object('device',hd2));  -- another account holds it as owner token
  r := claim_push_endpoint(a,'expo:ExponentPushToken[r6helper0001]','{}',hd,'t');
  if r<>'conflict' then raise exception 'expected conflict, got %', r; end if;
  if (select expo_token from worker_links where token=tok) is distinct from 'ExponentPushToken[r6helper0001]' then raise exception 'helper binding removed although the new binding was refused'; end if;
  if (select user_id from push_subs where endpoint='expo:ExponentPushToken[r6helper0001]')<>b then raise exception 'other account lost its token'; end if;
  -- other device: conflict_helper, nothing changed
  r := claim_push_endpoint(a,'expo:ExponentPushToken[r6helper0001]','{}',hd2,'t'); if r<>'conflict_helper' then raise exception 'other device: %', r; end if;
  if (select expo_token from worker_links where token=tok) is null then raise exception 'helper binding removed on conflict_helper'; end if;
  -- success path: token free in push_subs, same phone → helper loses it, owner gets it (exactly one holder)
  delete from push_subs where endpoint='expo:ExponentPushToken[r6helper0001]';
  r := claim_push_endpoint(a,'expo:ExponentPushToken[r6helper0001]','{}',hd,'t'); if r<>'insert' then raise exception 'role switch: %', r; end if;
  if (select expo_token from worker_links where token=tok) is not null then raise exception 'token still on helper'; end if;
end $$;
select 'ROUND6 SQL OK' as result;
rollback;
