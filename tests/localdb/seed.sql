-- Synthetic data for the local test database (no real customer data).
insert into auth.users(id,email) values ('00000000-0000-4000-8000-00000000000a','owner@example.com'),('00000000-0000-4000-8000-00000000000b','second@example.com') on conflict do nothing;
insert into user_clients(id,user_id,data,updated_at) values
 ('00000000-0000-4000-8000-0000000000c1','00000000-0000-4000-8000-00000000000a','{"id":"00000000-0000-4000-8000-0000000000c1","name":"Test Client","createdAt":"2026-01-01T00:00:00Z"}',now())
 on conflict do nothing;
insert into user_statements(user_id,statements,updated_at) values ('00000000-0000-4000-8000-00000000000a',
 '[{"id":"p1","client":"Test Client","clientId":"00000000-0000-4000-8000-0000000000c1","project":"Kitchen","labor":[{"id":"l1","description":"Tile","amount":1000}],"payments":[],"receipts":[],"workLog":[],"crew":[],"photos":[]},
   {"id":"own-expenses","own":true,"client":"Own","project":"Tools","labor":[],"payments":[],"receipts":[]}]', now()) on conflict do nothing;
insert into user_settings(user_id,schedule,company,updated_at) values ('00000000-0000-4000-8000-00000000000a','[]','{}',now()),('00000000-0000-4000-8000-00000000000b','[]','{}',now()) on conflict do nothing;
insert into user_calc_estimates(id,user_id,data,updated_at) values ('00000000-0000-4000-8000-0000000000e1','00000000-0000-4000-8000-00000000000a','{"client":"Test Client","total":100}',now()) on conflict do nothing;
insert into worker_links(token,user_id,worker,rate,projects) values ('00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-00000000000a','Helper',35,'{p1}') on conflict do nothing;
insert into shared_quotes(token,user_id,data,status) values ('00000000-0000-4000-8000-0000000000d1','00000000-0000-4000-8000-00000000000a','{"v":1,"kind":"client","client":"Test Client"}','sent') on conflict do nothing;
-- like a link created before the audit (no expiry)
update shared_quotes set expires_at=null where token='00000000-0000-4000-8000-0000000000d1';
