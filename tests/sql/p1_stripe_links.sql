-- Runs inside BEGIN ... ROLLBACK. Stripe payment recorded once; new shared links get a default expiry.
select set_config('qm.owner_user', :'owner_user', false);  -- psql variables are not substituted inside DO $$ … $$
begin;
do $$
declare uid uuid := current_setting('qm.owner_user')::uuid; sid text; n1 int; n2 int; c int; tok uuid := gen_random_uuid(); ex timestamptz;
begin
  select e->>'id' into sid from user_statements s cross join lateral jsonb_array_elements(s.statements) e where s.user_id=uid limit 1;
  n1 := record_stripe_payment(uid,'cs_test_dryrun',jsonb_build_array(jsonb_build_object('sid',sid,'amount',12.34)),'Card (online)','12/10/2026');
  n2 := record_stripe_payment(uid,'cs_test_dryrun',jsonb_build_array(jsonb_build_object('sid',sid,'amount',12.34)),'Card (online)','12/10/2026');
  select count(*) into c from user_statements s cross join lateral jsonb_array_elements(s.statements) e cross join lateral jsonb_array_elements(coalesce(e->'payments','[]')) p where s.user_id=uid and p->>'id'='stripe_cs_test_dryrun_0';
  if n1<>1 or n2<>0 or c<>1 then raise exception 'stripe idempotency failed: % % %', n1, n2, c; end if;
  insert into shared_quotes(token,user_id,data,status) values (tok,uid,'{}','sent') returning expires_at into ex;
  if ex is null or ex < now()+interval '364 days' then raise exception 'default expiry missing'; end if;
end $$;
select 'OK' as result;
rollback;
