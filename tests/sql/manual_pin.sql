-- Test of supabase/manual/pin_legacy_client_link.sql with real psql variables (local test DB).
-- Creates an unpinned legacy portal link, pins it, checks the guards, removes the test link again.
\set ON_ERROR_STOP 1
insert into shared_quotes(token,user_id,data,status,expires_at) values ('00000000-0000-4000-8000-00000000aaa1','00000000-0000-4000-8000-00000000000a','{"v":1,"kind":"client","client":"Test Client"}','sent',null);
\set token 00000000-0000-4000-8000-00000000aaa1
\set client_id 00000000-0000-4000-8000-0000000000c1
\ir ../../supabase/manual/pin_legacy_client_link.sql
do $$ begin
  if (select data->>'clientId' from shared_quotes where token='00000000-0000-4000-8000-00000000aaa1') is distinct from '00000000-0000-4000-8000-0000000000c1'
  then raise exception 'PIN FAILED'; end if; end $$;
-- guard: running it again must fail ("already pinned") and change nothing
\set ON_ERROR_STOP 0
\ir ../../supabase/manual/pin_legacy_client_link.sql
rollback;
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '%already pinned%') as guard1 \gset
\if :guard1
\else
  select 1/0 as "GUARD FAILED: second pin was not refused";
\endif
-- guard: a client of ANOTHER account is refused
\set ON_ERROR_STOP 1
insert into user_clients(id,user_id,data) values ('00000000-0000-4000-8000-0000000000c9','00000000-0000-4000-8000-00000000000b','{"name":"Other"}') on conflict do nothing;
update shared_quotes set data = data - 'clientId' where token='00000000-0000-4000-8000-00000000aaa1';
\set client_id 00000000-0000-4000-8000-0000000000c9
\set ON_ERROR_STOP 0
\ir ../../supabase/manual/pin_legacy_client_link.sql
rollback;
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '%another account%') as guard2 \gset
\if :guard2
\else
  select 1/0 as "GUARD FAILED: client of another account was accepted";
\endif
do $$ begin if (select data ? 'clientId' from shared_quotes where token='00000000-0000-4000-8000-00000000aaa1') then raise exception 'foreign pin stored'; end if; end $$;
delete from shared_quotes where token='00000000-0000-4000-8000-00000000aaa1';
delete from user_clients where id='00000000-0000-4000-8000-0000000000c9';
select 'MANUAL PIN OK' as result;
