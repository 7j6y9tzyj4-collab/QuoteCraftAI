-- fixtures for tests/http/security.test.mjs (owner = account under test). Remove with fixtures_cleanup.sql.
-- :'site_sid' = one real project of the owner whose client address is geocoded (used only for a rejected far-away 'enter')
insert into worker_links(token,user_id,worker,rate,projects) values ('a0d17e57-0000-4000-8000-00000000a001',:'owner_user','🧪 audit-test',0,array['__audit_test__',:'site_sid']) on conflict do nothing;
insert into shared_quotes(token,user_id,data,status,revoked_at) values ('a0d17e57-0000-4000-8000-00000000b001',:'owner_user','{"v":1,"kind":"estimate","project":"🧪 audit-test revoked","client":"🧪 audit-test","secret":"LEAK-CANARY-1"}','sent',now()) on conflict do nothing;
insert into shared_quotes(token,user_id,data,status,expires_at) values ('a0d17e57-0000-4000-8000-00000000b002',:'owner_user','{"v":1,"kind":"estimate","project":"🧪 audit-test expired","client":"🧪 audit-test","secret":"LEAK-CANARY-2"}','sent',now()-interval '1 day') on conflict do nothing;
-- reset between runs
-- phone pre-bound (sha256 of the fixed test device id) so the run sends no 'phone linked' notification
update worker_links set geo_device=encode(sha256('dev-audit-fixed-device-0001'::bytea),'hex'), expo_token=null where token='a0d17e57-0000-4000-8000-00000000a001';
delete from worker_geo_events where token='a0d17e57-0000-4000-8000-00000000a001';
delete from rate_hits where key like '%a0d17e57-0000-4000-8000-00000000a001%';
