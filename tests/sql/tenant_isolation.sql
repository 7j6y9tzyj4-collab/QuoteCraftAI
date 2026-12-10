-- Tenant isolation: a second, unrelated account (B) must see and change nothing of account A.
-- Runs inside BEGIN ... ROLLBACK. Raises on any leak.
select set_config('qm.owner_user', :'owner_user', false), set_config('qm.second_user', :'second_user', false);  -- psql variables are not substituted inside DO $$ … $$
begin;
do $$
declare a uuid := current_setting('qm.owner_user')::uuid; b uuid := current_setting('qm.second_user')::uuid; -- any other real account id (FK to auth.users); run: psql -v second_user=<uuid>
  t text; n int; leaks text[] := '{}'; ok boolean;
begin
  perform set_config('request.jwt.claims', json_build_object('sub',b,'role','authenticated')::text, true);
  set local role authenticated;
  foreach t in array array['user_statements','user_clients','user_calc_estimates','user_settings','user_prices','user_note_templates',
    'shared_quotes','shared_quote_versions','worker_links','worker_shifts','worker_inbox','mail_receipts','scan_inbox','site_leads',
    'estimates','stripe_payments','ai_usage','user_calc_prices'] loop
    execute format('select count(*) from public.%I where user_id = %L', t, a) into n;
    if n > 0 then leaks := leaks || (t||':read'); end if;
  end loop;
  -- server-only tables: nothing readable at all
  foreach t in array array['app_secrets','push_subs','worker_gaps','worker_geo_events','rate_hits','scan_devices','geo_cache','feedback','calc_lessons','stripe_events'] loop
    execute format('select count(*) from public.%I', t) into n;
    if n > 0 then leaks := leaks || (t||':read-all'); end if;
  end loop;
  -- writes into A's rows
  update user_statements set statements='[]' where user_id=a; get diagnostics n=row_count; if n>0 then leaks:=leaks||'user_statements:update'; end if;
  update user_clients set data='{}' where user_id=a; get diagnostics n=row_count; if n>0 then leaks:=leaks||'user_clients:update'; end if;
  update user_settings set schedule='[]' where user_id=a; get diagnostics n=row_count; if n>0 then leaks:=leaks||'user_settings:update'; end if;
  delete from shared_quotes where user_id=a; get diagnostics n=row_count; if n>0 then leaks:=leaks||'shared_quotes:delete'; end if;
  begin insert into user_clients(id,user_id,data) values (gen_random_uuid(), a, '{}'); leaks:=leaks||'user_clients:insert-as-A';
  exception when others then null; end;
  begin insert into worker_links(token,user_id,worker,projects) values (gen_random_uuid(), a, 'x', '{}'); leaks:=leaks||'worker_links:insert-as-A';
  exception when others then null; end;
  -- B's own settings row cannot self-grant billing/AI limits
  update user_settings set sub_status='active', ai_limit=9999, trial_ends=now()+interval '10 years', allow_translator=true where user_id=b;
  select count(*) into n from user_settings where user_id=b and (sub_status is not null or ai_limit is not null or trial_ends is not null or allow_translator);
  if n>0 then leaks:=leaks||'user_settings:self-grant'; end if;
  -- storage: A's receipt files
  select count(*) into n from storage.objects where bucket_id='receipts' and name like a::text||'/%';
  if n>0 then leaks:=leaks||'storage:receipts'; end if;
  -- privileged RPCs are not callable
  begin perform add_statement_payment(a,'x','{}'); leaks:=leaks||'rpc:add_statement_payment'; exception when insufficient_privilege then null; end;
  begin perform close_shift(gen_random_uuid(), now(), 1, null); leaks:=leaks||'rpc:close_shift'; exception when insufficient_privilege then null; end;
  begin perform set_receipt_payer(a,'x','y','z'); leaks:=leaks||'rpc:set_receipt_payer'; exception when insufficient_privilege then null; end;
  begin perform record_stripe_payment(a,'x','[]','x','x'); leaks:=leaks||'rpc:record_stripe_payment'; exception when insufficient_privilege then null; end;
  begin perform keep_quote_version(); leaks:=leaks||'rpc:keep_quote_version'; exception when insufficient_privilege then null; when others then null; end;
  reset role;
  if array_length(leaks,1) > 0 then raise exception 'TENANT LEAKS: %', leaks; end if;
  raise notice 'tenant isolation: all checks passed';
end $$;
select 'OK' as result;
rollback;
