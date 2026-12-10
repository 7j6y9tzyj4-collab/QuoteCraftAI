-- NOTE: written for migration 20261210180000 (round 4). After migration 20261210200000 the inbox functions take a claim id — see tests/sql/round5.sql.
-- Round 4: lease-based inbox processing, reopen vs claimed rows, atomic push ownership, legacy link pinning.
-- Runs inside BEGIN ... ROLLBACK (after migration 20261210180000). psql -v owner_user=<uuid> -v second_user=<uuid>
select set_config('qm.owner_user', :'owner_user', false), set_config('qm.second_user', :'second_user', false);  -- psql variables are not substituted inside DO $$ … $$
begin;
do $$
declare a uuid := current_setting('qm.owner_user')::uuid; b uuid := current_setting('qm.second_user')::uuid; lk uuid; lk2 uuid := gen_random_uuid(); r1 uuid; r2 uuid; n int; r text; sh uuid; ok boolean;
  hd text := encode(sha256('dev-A-0123456789'::bytea),'hex'); hd2 text := encode(sha256('dev-B-0123456789'::bytea),'hex');
begin
  -- ===== inbox: claim → finish / release, lease, other account
  select token into lk from worker_links where user_id=a limit 1;
  insert into worker_inbox(token,user_id,worker,sid,kind,payload) values (lk,a,'🧪 r4','x','hours','{"hours":1}') returning id into r1;
  insert into worker_inbox(token,user_id,worker,sid,kind,payload) values (lk,a,'🧪 r4','x','receipt','{"amount":5}') returning id into r2;
  perform set_config('request.jwt.claims', json_build_object('sub',b,'role','authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from claim_inbox(600) c where c.id in (r1,r2); if n<>0 then raise exception 'other account claimed rows'; end if;
  if finish_inbox(array[r1,r2])<>0 then raise exception 'other account finished rows'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub',a,'role','authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from claim_inbox(600) c where c.id in (r1,r2); if n<>2 then raise exception 'owner claim got %', n; end if;
  select count(*) into n from claim_inbox(600) c where c.id in (r1,r2); if n<>0 then raise exception 'lease not respected (second device got rows)'; end if;
  if release_inbox(array[r2])<>1 then raise exception 'release failed'; end if;
  select count(*) into n from claim_inbox(600) c where c.id=r2; if n<>1 then raise exception 'released row not re-claimable'; end if;
  if finish_inbox(array[r1])<>1 then raise exception 'finish failed'; end if;
  if finish_inbox(array[r1])<>0 then raise exception 'finish not idempotent'; end if;
  if release_inbox(array[r1])<>0 then raise exception 'release touched an applied row'; end if;
  reset role;
  -- expired lease (app closed mid-way) → claimable again
  update worker_inbox set claimed_at = now()-interval '11 minutes' where id=r2;
  set local role authenticated;
  select count(*) into n from claim_inbox(600) c where c.id=r2; if n<>1 then raise exception 'expired lease not reclaimed'; end if;
  reset role;

  -- ===== reopen_shift refuses while the owner is processing the hours row
  insert into worker_links(token,user_id,worker,projects) values (lk2,a,'🧪 r4','{t}');
  insert into worker_shifts(token,user_id,sid,worker,start_at,source) values (lk2,a,'t','🧪 r4',now()-interval '2 hours','geo') returning id into sh;
  ok := close_shift(sh, now()-interval '5 minutes', 2, '{"hours":2}');
  update worker_inbox set claimed_at=now() where payload->>'shift'=sh::text;
  if reopen_shift(sh, lk2) then raise exception 'reopen deleted a claimed row'; end if;
  update worker_inbox set claimed_at=now()-interval '20 minutes' where payload->>'shift'=sh::text;
  if not reopen_shift(sh, lk2) then raise exception 'reopen refused after lease expired'; end if;

  -- ===== push ownership (owner path)
  r := claim_push_endpoint(a,'expo:ExponentPushToken[r4testtoken01]','{"expo":"ExponentPushToken[r4testtoken01]"}',hd,'t'); if r<>'insert' then raise exception 'insert %', r; end if;
  r := claim_push_endpoint(a,'expo:ExponentPushToken[r4testtoken01]','{"expo":"ExponentPushToken[r4testtoken01]"}','','t'); if r<>'refresh' then raise exception 'refresh %', r; end if;
  if (select sub->>'device' from push_subs where endpoint='expo:ExponentPushToken[r4testtoken01]')<>hd then raise exception 'device lost on refresh'; end if;
  r := claim_push_endpoint(b,'expo:ExponentPushToken[r4testtoken01]','{"expo":"ExponentPushToken[r4testtoken01]"}',hd2,'t'); if r<>'conflict' then raise exception 'takeover by other phone: %', r; end if;
  r := claim_push_endpoint(b,'expo:ExponentPushToken[r4testtoken01]','{"expo":"ExponentPushToken[r4testtoken01]"}','','t'); if r<>'conflict' then raise exception 'takeover without device: %', r; end if;
  r := claim_push_endpoint(b,'expo:ExponentPushToken[r4testtoken01]','{"expo":"ExponentPushToken[r4testtoken01]"}',hd,'t'); if r<>'rebind' then raise exception 'same phone rebind: %', r; end if;
  if (select user_id from push_subs where endpoint='expo:ExponentPushToken[r4testtoken01]')<>b then raise exception 'rebind not stored'; end if;
  r := claim_push_endpoint(a,'https://push.example/web1','{"endpoint":"https://push.example/web1","keys":{"p256dh":"K1","auth":"A1"}}','','t'); if r<>'insert' then raise exception 'web insert %', r; end if;
  r := claim_push_endpoint(b,'https://push.example/web1','{"endpoint":"https://push.example/web1","keys":{"p256dh":"K2","auth":"A2"}}','','t'); if r<>'conflict' then raise exception 'web takeover: %', r; end if;
  r := claim_push_endpoint(b,'https://push.example/web1','{"endpoint":"https://push.example/web1","keys":{"p256dh":"K1","auth":"A1"}}','','t'); if r<>'rebind' then raise exception 'web same browser: %', r; end if;
  update worker_links set expo_token='ExponentPushToken[r4helpertok1]' where token=lk2;
  r := claim_push_endpoint(b,'expo:ExponentPushToken[r4helpertok1]','{}',hd2,'t'); if r<>'conflict_helper' then raise exception 'owner took helper token: %', r; end if;

  -- ===== push ownership (helper path)
  update worker_links set expo_token=null, geo_device=null where token=lk2;
  r := claim_worker_push(lk2,'ExponentPushToken[r4testtoken01]',hd,false); if r<>'conflict' then raise exception 'helper took other owner phone: %', r; end if;
  insert into push_subs(endpoint,user_id,sub) values ('expo:ExponentPushToken[r4ownerphone]',a,'{}');
  r := claim_worker_push(lk2,'ExponentPushToken[r4ownerphone]',hd,false); if r<>'owner_device' then raise exception 'owner device: %', r; end if;
  r := claim_worker_push(lk2,'ExponentPushToken[r4helperA]',hd,false); if r<>'ok' then raise exception 'helper bind: %', r; end if;
  if (select geo_device from worker_links where token=lk2)<>hd then raise exception 'device not bound'; end if;
  r := claim_worker_push(lk2,'ExponentPushToken[r4helperB]',hd2,false); if r<>'device_mismatch' then raise exception 'other phone changed token: %', r; end if;
  r := claim_worker_push(lk2,'ExponentPushToken[r4helperA]','',false); if r<>'ok' then raise exception 'same token re-register: %', r; end if;
  -- not callable by users
  set local role authenticated;
  begin perform claim_push_endpoint(a,'x','{}','','t'); raise exception 'claim_push_endpoint callable'; exception when insufficient_privilege then null; end;
  begin perform claim_worker_push(lk2,'x','',false); raise exception 'claim_worker_push callable'; exception when insufficient_privilege then null; end;
  reset role;
end $$;
select 'ROUND4 SQL OK' as result;
rollback;
