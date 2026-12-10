-- Round 5. Runs inside BEGIN ... ROLLBACK on a database where migration 20261210200000 is applied (local test DB, or production after approval).
-- psql -v owner_user=<uuid> -v second_user=<uuid>
select set_config('qm.owner_user', :'owner_user', false), set_config('qm.second_user', :'second_user', false);  -- psql variables are not substituted inside DO $$ … $$
begin;
do $$
declare a uuid := current_setting('qm.owner_user')::uuid; b uuid := current_setting('qm.second_user')::uuid; lk uuid; r1 uuid; r2 uuid; r3 uuid; c1 uuid; c2 uuid; n int; done uuid[]; st text; r text;
  sid text; hd text := encode(sha256('dev-A-0123456789'::bytea),'hex'); hd2 text := encode(sha256('dev-B-0123456789'::bytea),'hex'); lk2 uuid := gen_random_uuid();
begin
  select token into lk from worker_links where user_id=a limit 1;
  select e->>'id' into sid from user_statements s, jsonb_array_elements(s.statements) e where s.user_id=a and not coalesce((e->>'own')::bool,false) limit 1;
  insert into worker_inbox(token,user_id,worker,sid,kind,payload) values (lk,a,'🧪 r5',sid,'hours','{"hours":1}') returning id into r1;
  insert into worker_inbox(token,user_id,worker,sid,kind,payload) values (lk,a,'🧪 r5',sid,'receipt','{"id":"dup-id","amount":5}') returning id into r2;
  insert into worker_inbox(token,user_id,worker,sid,kind,payload) values (lk,a,'🧪 r5',sid,'receipt','{"id":"dup-id","amount":7}') returning id into r3;  -- same payload.id

  -- (1) claim id: process A claims, lease expires, process B re-claims → A can neither finish nor release
  perform set_config('request.jwt.claims', json_build_object('sub',a,'role','authenticated')::text, true);
  set local role authenticated;
  select max(claim_id::text)::uuid, count(*) into c1, n from claim_inbox(600) where id in (r1,r2,r3); if n<>3 then raise exception 'A claim got %', n; end if;
  reset role;
  update worker_inbox set claimed_at=now()-interval '11 minutes' where id in (r1,r2,r3);  -- A's lease expired
  set local role authenticated;
  select max(claim_id::text)::uuid, count(*) into c2, n from claim_inbox(600) where id in (r1,r2,r3); if n<>3 or c2=c1 then raise exception 'B re-claim failed'; end if;
  if release_inbox(c1, array[r1,r2,r3])<>0 then raise exception 'stale process released B''s reservation'; end if;
  reset role;
  -- B stores r1 and r2 in the account (entries carry "inbox"), A pretends it stored r3
  update user_statements set statements=(select jsonb_agg(case when e->>'id'=sid then
      e || jsonb_build_object('workLog', coalesce(e->'workLog','[]')||jsonb_build_array(jsonb_build_object('id',r1::text,'inbox',r1::text,'hours',1)),
                              'receipts', coalesce(e->'receipts','[]')||jsonb_build_array(jsonb_build_object('id','dup-id','inbox',r2::text,'amount',5)))
      else e end) from jsonb_array_elements(statements) e) where user_id=a;
  set local role authenticated;
  done := finish_inbox(c1, array[r1,r2,r3]); if cardinality(done)<>0 then raise exception 'stale process finished rows: %', done; end if;
  done := finish_inbox(c2, array[r1,r2,r3]);
  if not (r1 = any(done) and r2 = any(done)) then raise exception 'stored rows not finished: %', done; end if;
  if r3 = any(done) then raise exception 'row without stored entry was marked applied (payload.id collision)'; end if;
  if release_inbox(c2, array[r3])<>1 then raise exception 'own release failed'; end if;
  reset role;
  -- other account cannot finish/release
  perform set_config('request.jwt.claims', json_build_object('sub',b,'role','authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from claim_inbox(600) where id=r3; if n<>0 then raise exception 'other account claimed'; end if;
  reset role;

  -- (4) GPS event ids: pending → processed, crash recovery, busy
  insert into worker_links(token,user_id,worker,projects) values (lk2,a,'🧪 r5','{t}');
  st := begin_geo_event(lk2,'evt-1','enter',now()); if st<>'new' then raise exception 'new: %', st; end if;
  st := begin_geo_event(lk2,'evt-1','enter',now()); if st<>'busy' then raise exception 'concurrent duplicate not busy: %', st; end if;
  update worker_geo_events set claimed_at=now()-interval '3 minutes' where token=lk2 and eid='evt-1';  -- server crashed mid-way
  st := begin_geo_event(lk2,'evt-1','enter',now()); if st<>'retry' then raise exception 'crashed event not retried: %', st; end if;
  perform finish_geo_event(lk2,'evt-1',true);
  st := begin_geo_event(lk2,'evt-1','enter',now()); if st<>'duplicate' then raise exception 'processed event not duplicate: %', st; end if;
  st := begin_geo_event(lk2,'evt-2','exit',now()); perform finish_geo_event(lk2,'evt-2',false);   -- handled error
  st := begin_geo_event(lk2,'evt-2','exit',now()); if st<>'new' then raise exception 'failed event not re-processable: %', st; end if;
  if exists (select 1 from worker_geo_events where status is null) then raise exception 'status null'; end if;

  -- (6) push symmetry: one Expo token, one role
  update worker_links set geo_device=hd, expo_token='ExponentPushToken[r5helper001]' where token=lk2;
  r := claim_push_endpoint(a,'expo:ExponentPushToken[r5helper001]','{}',hd2,'t'); if r<>'conflict_helper' then raise exception 'owner (other phone) took own helper token: %', r; end if;
  r := claim_push_endpoint(a,'expo:ExponentPushToken[r5helper001]','{}','','t'); if r<>'conflict_helper' then raise exception 'owner (no device) took helper token: %', r; end if;
  r := claim_push_endpoint(a,'expo:ExponentPushToken[r5helper001]','{}',hd,'t'); if r<>'insert' then raise exception 'same phone role switch: %', r; end if;
  if (select expo_token from worker_links where token=lk2) is not null then raise exception 'token kept by helper after role switch'; end if;
  r := claim_worker_push(lk2,'ExponentPushToken[r5helper001]',hd,false); if r<>'owner_device' then raise exception 'helper took owner token back: %', r; end if;
  select count(*) into n from (select 1 from push_subs where endpoint='expo:ExponentPushToken[r5helper001]' union all select 1 from worker_links where expo_token='ExponentPushToken[r5helper001]') z;
  if n<>1 then raise exception 'token has % owners', n; end if;
end $$;
select 'ROUND5 SQL OK' as result;
rollback;
