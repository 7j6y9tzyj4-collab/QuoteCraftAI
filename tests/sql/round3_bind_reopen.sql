-- Round 3: atomic device binding + atomic shift reopen. Runs inside BEGIN ... ROLLBACK (after the round-3 migration).
-- psql -v owner_user=<uuid> -f tests/sql/round3_bind_reopen.sql
select set_config('qm.owner_user', :'owner_user', false), set_config('qm.second_user', :'second_user', false);  -- psql variables are not substituted inside DO $$ … $$
begin;
do $$
declare uid uuid := current_setting('qm.owner_user')::uuid; tok uuid := gen_random_uuid(); h1 text := encode(sha256('device-one'::bytea),'hex'); h2 text := encode(sha256('device-two'::bytea),'hex');
  r text; sh uuid; ok boolean; n int;
begin
  insert into worker_links(token,user_id,worker,projects) values (tok,uid,'🧪 round3','{t}');
  -- binding: first device wins, second gets the first device's hash back, re-bind of the winner is stable
  r := bind_geo_device(tok,h1); if r<>h1 then raise exception 'first bind failed'; end if;
  r := bind_geo_device(tok,h2); if r<>h1 then raise exception 'second device took over the link'; end if;
  r := bind_geo_device(tok,h1); if r<>h1 then raise exception 'rebind of owner device changed'; end if;
  begin perform bind_geo_device(tok,'plain-device-id'); raise exception 'non-hash accepted'; exception when raise_exception then
    if sqlerrm like 'non-hash%' then raise; end if; end;
  -- revoked link cannot be bound
  update worker_links set geo_device=null, revoked=true where token=tok;
  r := bind_geo_device(tok,h2); if r is not null then raise exception 'revoked link bound'; end if;
  update worker_links set revoked=false where token=tok;

  -- reopen: closed geo shift with UNapplied hours -> reopened, hours row removed
  insert into worker_shifts(token,user_id,sid,worker,start_at,source) values (tok,uid,'t','🧪 round3',now()-interval '2 hours','geo') returning id into sh;
  ok := close_shift(sh, now()-interval '10 minutes', 2, '{"date":"2026-12-10","hours":2}');
  ok := reopen_shift(sh, tok); if not ok then raise exception 'reopen refused'; end if;
  select count(*) into n from worker_inbox where payload->>'shift'=sh::text; if n<>0 then raise exception 'hours row not removed'; end if;
  if (select end_at from worker_shifts where id=sh) is not null then raise exception 'shift not open'; end if;
  -- wrong token cannot reopen someone else's shift
  ok := close_shift(sh, now(), 2, '{"date":"2026-12-10","hours":2}');
  if reopen_shift(sh, gen_random_uuid()) then raise exception 'reopen with foreign token'; end if;
  -- owner already applied the hours -> refuse, nothing deleted
  update worker_inbox set applied_at=now() where payload->>'shift'=sh::text;
  if reopen_shift(sh, tok) then raise exception 'reopened applied shift'; end if;
  select count(*) into n from worker_inbox where payload->>'shift'=sh::text; if n<>1 then raise exception 'applied hours deleted'; end if;
  -- another shift already open -> refuse
  update worker_inbox set applied_at=null where payload->>'shift'=sh::text;
  insert into worker_shifts(token,user_id,sid,worker,start_at,source) values (tok,uid,'t','🧪 round3',now(),'geo');
  if reopen_shift(sh, tok) then raise exception 'reopened while another shift open'; end if;
  -- not callable by signed-in users
  perform set_config('request.jwt.claims', json_build_object('sub',uid,'role','authenticated')::text, true);
  set local role authenticated;
  begin perform bind_geo_device(tok,h2); raise exception 'bind callable by user'; exception when insufficient_privilege then null; end;
  begin perform reopen_shift(sh,tok); raise exception 'reopen callable by user'; exception when insufficient_privilege then null; end;
  reset role;
end $$;
select 'ROUND3 SQL OK' as result;
rollback;

-- Owner inbox claim-before-apply (components/PaymentsScreen.tsx): a foreign account cannot claim, the owner claims exactly once.
-- psql -v owner_user=<uuid> -v second_user=<uuid>
begin;
do $$
declare uid uuid := current_setting('qm.owner_user')::uuid; b uuid := current_setting('qm.second_user')::uuid; lk uuid; rid uuid; n int;
begin
  select token into lk from worker_links where user_id=uid limit 1;
  insert into worker_inbox(token,user_id,worker,sid,kind,payload) values (lk,uid,'🧪 claim','x','hours','{"date":"2026-12-10","hours":1}') returning id into rid;
  perform set_config('request.jwt.claims', json_build_object('sub',b,'role','authenticated')::text, true);
  set local role authenticated;
  update worker_inbox set applied_at=now() where id=rid and applied_at is null; get diagnostics n=row_count;
  if n<>0 then raise exception 'foreign account claimed inbox row'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub',uid,'role','authenticated')::text, true);
  set local role authenticated;
  update worker_inbox set applied_at=now() where id=rid and applied_at is null; get diagnostics n=row_count;
  if n<>1 then raise exception 'owner claim failed rows=%', n; end if;
  update worker_inbox set applied_at=now() where id=rid and applied_at is null; get diagnostics n=row_count;
  if n<>0 then raise exception 'second claim succeeded'; end if;
  reset role;
end $$;
select 'OWNER CLAIM OK' as result;
rollback;
-- Results 2026-12-10: dry run before the migration → ROUND3 SQL OK; after applying → ROUND3 SQL OK (applied schema); OWNER CLAIM OK.
