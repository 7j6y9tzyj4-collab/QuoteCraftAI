-- Round 7. Runs inside BEGIN ... ROLLBACK on a database with migrations up to 20261210230000 (local test DB; not production).
select set_config('qm.owner_user', :'owner_user', false);  -- psql variables are not substituted inside DO $$ … $$
begin;
do $$
declare a uuid := current_setting('qm.owner_user')::uuid; tok uuid := gen_random_uuid(); sh uuid; sh2 uuid; sid text; st text; ok boolean; t0 timestamptz;
begin
  select e->>'id' into sid from user_statements s, jsonb_array_elements(s.statements) e where s.user_id=a and not coalesce((e->>'own')::bool,false) limit 1;
  insert into worker_links(token,user_id,worker,projects) values (tok,a,'🧪 r7',array[sid]);

  -- (5) finish_geo_event confirms only a real update
  st := begin_geo_event(tok,'r7-event-0001','enter',now()); if st<>'new' then raise exception 'begin: %', st; end if;
  ok := finish_geo_event(tok,'r7-event-0001',true);  if ok is distinct from true  then raise exception 'finish of an existing event must return true'; end if;
  if (select status from worker_geo_events where token=tok and eid='r7-event-0001')<>'processed' then raise exception 'not processed'; end if;
  ok := finish_geo_event(tok,'r7-missing-0001',true); if ok is distinct from false then raise exception 'finish of a missing event must return false'; end if;
  ok := finish_geo_event(tok,'r7-event-0001',false);  if ok is distinct from false then raise exception 'release of a processed event must return false (nothing removed)'; end if;
  st := begin_geo_event(tok,'r7-event-0002','exit',now());
  ok := finish_geo_event(tok,'r7-event-0002',false);  if ok is distinct from true  then raise exception 'release of a pending event must return true'; end if;

  -- (4) reopen_shift: return earlier than the exit → refused, shift stays closed
  t0 := now() - interval '1 hour';
  insert into worker_shifts(token,user_id,sid,worker,start_at,source) values (tok,a,sid,'🧪 r7',t0 - interval '3 hours','geo') returning id into sh;
  perform close_shift(sh, t0, 3, '{"date":"2026-12-10","hours":3}');
  if reopen_shift(sh, tok, t0 - interval '5 minutes') then raise exception 'reopened with a return time BEFORE the exit'; end if;
  if (select end_at from worker_shifts where id=sh) is null then raise exception 'shift reopened by an older event'; end if;
  if (select count(*) from worker_inbox where payload->>'shift'=sh::text)<>1 then raise exception 'hours removed by an older event'; end if;
  -- too late (outside the 20-min window) → refused
  if reopen_shift(sh, tok, t0 + interval '25 minutes') then raise exception 'reopened outside the rejoin window'; end if;
  -- a newer shift already ended → this exit is not the latest → refused
  insert into worker_shifts(token,user_id,sid,worker,start_at,source) values (tok,a,sid,'🧪 r7',t0 + interval '2 minutes','geo') returning id into sh2;
  perform close_shift(sh2, t0 + interval '30 minutes', 0, null);
  if reopen_shift(sh, tok, t0 + interval '10 minutes') then raise exception 'reopened an exit older than a newer shift'; end if;
  delete from worker_shifts where id=sh2;
  -- valid: 10 min after the exit → reopened, hours row removed (never claimed / stored)
  if not reopen_shift(sh, tok, t0 + interval '10 minutes') then raise exception 'valid rejoin refused'; end if;
  if (select end_at from worker_shifts where id=sh) is not null then raise exception 'valid rejoin did not reopen'; end if;
  -- null time → refused
  perform close_shift(sh, now(), 4, null);
  if reopen_shift(sh, tok, null) then raise exception 'reopened without an event time'; end if;
end $$;
select 'ROUND7 SQL OK' as result;
rollback;
