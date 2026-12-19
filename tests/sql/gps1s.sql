-- GPS-1s: settings switch, change log, owner isolation, nullable domain, old rows untouched. Local test DB only (BEGIN … ROLLBACK).
select set_config('qm.owner_user', :'owner_user', false);
select set_config('qm.second_user', :'second_user', false);
begin;
do $$
declare a uuid := current_setting('qm.owner_user')::uuid; b uuid := current_setting('qm.second_user')::uuid;
  n int; m text; before_md5 text; after_md5 text; tok uuid := gen_random_uuid(); sid text;
begin
  -- existing shifts are not rewritten by the migration: domain stays NULL on every old row
  if exists (select 1 from worker_shifts where domain is not null) then raise exception 'old shifts got a domain value'; end if;
  if exists (select 1 from worker_geo_events where domain is not null) then raise exception 'old events got a domain value'; end if;

  -- domain check: renovation / cleaning / NULL only
  select e->>'id' into sid from user_statements s, jsonb_array_elements(s.statements) e where s.user_id=a and not coalesce((e->>'own')::bool,false) limit 1;
  insert into worker_links(token,user_id,worker,projects) values (tok,a,'🧪 gps1s',array[sid]);
  perform begin_geo_event(tok,'gps1s-event-0001','enter',now());
  update worker_geo_events set domain='cleaning',zone='in',decision_v2='arrival_candidate',fix_at=now(),confirm_v2='arrival_confirmed' where token=tok and eid='gps1s-event-0001';
  begin
    update worker_geo_events set domain='plumbing' where token=tok and eid='gps1s-event-0001';
    raise exception 'unknown domain accepted';
  exception when check_violation then null; end;

  -- one settings row per (user, domain, person); bad mode refused
  insert into geo_settings(user_id,domain,gps_mode) values (a,'renovation','shadow');
  begin insert into geo_settings(user_id,domain,gps_mode) values (a,'renovation','off'); raise exception 'duplicate domain row accepted';
  exception when unique_violation then null; end;
  begin insert into geo_settings(user_id,domain,gps_mode) values (a,'cleaning','turbo'); raise exception 'bad mode accepted';
  exception when check_violation then null; end;
  insert into geo_settings(user_id,domain,person,gps_mode) values (a,'renovation',tok::text,'off');

  -- every change is logged: 2 inserts + 1 mode change; an update that changes nothing is not logged
  update geo_settings set gps_mode='off' where user_id=a and domain='renovation' and person is null;
  update geo_settings set gps_mode='off' where user_id=a and domain='renovation' and person is null;
  update geo_settings set shadow_outer=true where user_id=a and domain='renovation' and person is null;
  select count(*) into n from geo_mode_log where user_id=a;
  if n<>4 then raise exception 'expected 4 log rows, got %', n; end if;
  select old_mode||'>'||new_mode into m from geo_mode_log where user_id=a and person is null and old_mode is not null order by id limit 1;
  if m<>'shadow>off' then raise exception 'log before/after wrong: %', m; end if;

  -- old shift rows keep their coordinates and every other value (nothing rewritten)
  select md5(string_agg(t::text, '|' order by t.id)) into before_md5 from worker_shifts t;
  update geo_settings set gps_mode='shadow' where user_id=a and domain='renovation' and person is null;
  select md5(string_agg(t::text, '|' order by t.id)) into after_md5 from worker_shifts t;
  if before_md5 is distinct from after_md5 then raise exception 'settings change touched shifts'; end if;
end $$;

-- owner isolation (RLS): the second user sees none of the first user's settings or log, and cannot write them
select set_config('request.jwt.claims', json_build_object('sub',current_setting('qm.second_user'),'role','authenticated')::text, true);
set local role authenticated;
do $$ begin
  if (select count(*) from geo_settings)<>0 then raise exception 'second user sees owner settings'; end if;
  if (select count(*) from geo_mode_log)<>0 then raise exception 'second user sees owner log'; end if;
  begin
    insert into geo_settings(user_id,domain,gps_mode) values (current_setting('qm.owner_user')::uuid,'cleaning','live');
    raise exception 'second user wrote owner settings';
  exception when insufficient_privilege or check_violation then null;
  end;
  update geo_settings set gps_mode='live';
  if found then raise exception 'second user updated owner settings'; end if;
end $$;
reset role;
rollback;
select 'gps1s ok';
