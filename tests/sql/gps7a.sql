-- GPS-7a: the owner's self link — server-only creation, client can only revoke, existing links untouched. Local test DB only (BEGIN … ROLLBACK).
select set_config('qm.owner_user', :'owner_user', false), set_config('qm.second_user', :'second_user', false);
begin;
do $$
declare a uuid := current_setting('qm.owner_user')::uuid; b uuid := current_setting('qm.second_user')::uuid;
  t1 uuid; t2 uuid; tb uuid; tc uuid; h uuid := gen_random_uuid(); n int; fails text[] := '{}';
begin
  -- existing links: all helpers, nothing rewritten
  if exists (select 1 from worker_links where self or gps_domain is not null or self_live_since is not null) then raise exception 'existing links changed'; end if;
  if exists (select 1 from worker_links where token = owner_self_link(a) and self_live_since is not null) then raise exception 'a new self link must start in test mode'; end if;

  -- server: one self link per owner and domain, idempotent; another account gets its own
  t1 := owner_self_link(a); t2 := owner_self_link(a, 'renovation'); tb := owner_self_link(b); tc := owner_self_link(a, 'cleaning');
  if t1 is null or t1 <> t2 then raise exception 'self link not idempotent'; end if;
  if tb = t1 or tc = t1 then raise exception 'self link shared across accounts / domains'; end if;
  select count(*) into n from worker_links where user_id = a and self and not revoked; if n <> 2 then raise exception 'expected 2 active self links (renovation + cleaning), got %', n; end if;
  if not exists (select 1 from worker_links where token = t1 and self and worker = 'Я' and projects = '{}' and rate = 0 and gps_domain = 'renovation') then raise exception 'self link shape'; end if;
  begin perform owner_self_link(a, 'plumbing'); raise exception 'bad domain accepted'; exception when raise_exception then if sqlerrm = 'bad domain accepted' then raise; end if; end;
  begin perform owner_self_link(gen_random_uuid()); raise exception 'unknown user accepted'; exception when raise_exception then if sqlerrm = 'unknown user accepted' then raise; end if; end;
  begin insert into worker_links(token,user_id,worker,self) values (gen_random_uuid(), a, 'Я', true); raise exception 'second active self link accepted';
  exception when unique_violation then null; end;

  -- the owner's browser (authenticated, RLS): helper links as before; self only revocable
  perform set_config('request.jwt.claims', json_build_object('sub',a,'role','authenticated')::text, true);
  set local role authenticated;
  insert into worker_links(token,user_id,worker,projects) values (h, a, 'Helper', '{}');                    -- helper link: works
  update worker_links set projects = '{x}', rate = 30 where token = h; get diagnostics n = row_count; if n <> 1 then fails := fails || 'helper update'; end if;
  begin insert into worker_links(token,user_id,worker,self) values (gen_random_uuid(), a, 'fake', true); fails := fails || 'client created self';
  exception when insufficient_privilege then null; end;
  begin insert into worker_links(token,user_id,worker,gps_domain) values (gen_random_uuid(), a, 'fake', 'renovation'); fails := fails || 'client set gps_domain';
  exception when insufficient_privilege then null; end;
  begin update worker_links set self = true where token = h; fails := fails || 'client flipped helper to self';
  exception when insufficient_privilege then null; end;
  begin update worker_links set self = false where token = t1; fails := fails || 'client cleared self';
  exception when insufficient_privilege then null; end;
  begin update worker_links set projects = '{x}' where token = t1; fails := fails || 'client edited self link';
  exception when insufficient_privilege then null; end;
  begin update worker_links set geo_device = 'x' where token = t1; fails := fails || 'client rebound self device';
  exception when insufficient_privilege then null; end;
  begin update worker_links set self_live_since = now() where token = t1; fails := fails || 'client switched on owner real hours';
  exception when insufficient_privilege then null; end;
  begin update worker_links set self_live_since = now() where token = h; fails := fails || 'client set self_live_since on a helper link';
  exception when insufficient_privilege then null; end;
  begin insert into worker_links(token,user_id,worker,self_live_since) values (gen_random_uuid(), a, 'fake', now()); fails := fails || 'client inserted self_live_since';
  exception when insufficient_privilege then null; end;
  begin perform owner_self_link(a); fails := fails || 'client called owner_self_link';
  exception when insufficient_privilege then null; end;
  begin delete from worker_links where token = t1; fails := fails || 'client deleted a self link';
  exception when insufficient_privilege then null; end;
  delete from worker_links where token = h; get diagnostics n = row_count; if n <> 1 then fails := fails || 'client cannot delete a helper link'; end if;
  update worker_links set revoked = true where token = tc; get diagnostics n = row_count; if n <> 1 then fails := fails || 'owner cannot revoke own self link'; end if;
  begin update worker_links set revoked = false where token = tc; fails := fails || 'client restored revoked self';
  exception when insufficient_privilege then null; end;
  -- another account sees and changes nothing of the owner's self link
  perform set_config('request.jwt.claims', json_build_object('sub',b,'role','authenticated')::text, true);
  select count(*) into n from worker_links where token = t1; if n > 0 then fails := fails || 'B reads A self link'; end if;
  update worker_links set revoked = true where token = t1; get diagnostics n = row_count; if n > 0 then fails := fails || 'B revoked A self link'; end if;
  reset role;
  if array_length(fails,1) > 0 then raise exception 'GPS-7a FAILS: %', fails; end if;

  -- after a revoke the server issues a new one (the revoked token stays revoked)
  if owner_self_link(a, 'cleaning') = tc then raise exception 'revoked self link handed out again'; end if;
  -- shifts / events / inbox untouched by all of the above
  if exists (select 1 from worker_shifts where token in (t1, tb, tc)) or exists (select 1 from worker_inbox where token in (t1, tb, tc)) then raise exception 'self link created accounting rows'; end if;
end $$;
rollback;
