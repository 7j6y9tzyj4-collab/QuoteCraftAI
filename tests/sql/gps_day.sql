-- Dividing a day's GPS hours between projects (lib/gpsSplit.ts): the bulk write as PostgREST sends it, on the real constraints.
begin;
do $$
declare o uuid := '00000000-0000-4000-8000-00000000000a'; tk uuid; sh uuid; r worker_inbox; n int; h numeric; j jsonb; part uuid := gen_random_uuid(); bad boolean := false;
begin
  insert into worker_links(token, user_id, worker, rate, projects) values (gen_random_uuid(), o, 'Split test', 35, '{a,b}') returning token into tk;
  insert into worker_shifts(token, user_id, sid, worker, start_at, source) values (tk, o, 'a', 'Split test', now() - interval '9 hours', 'geo') returning id into sh;
  perform close_shift(sh, now() - interval '5 minutes', 9, '{"date":"2026-12-22","hours":9,"pick":["a","b"],"byDay":true}');
  select * into r from worker_inbox where payload->>'shift' = sh::text;
  -- two records carrying the same shift are refused as a whole: nothing changes
  j := jsonb_build_array(to_jsonb(r) || jsonb_build_object('sid','a','payload', jsonb_build_object('hours',5,'shift',sh)),
                         to_jsonb(r) || jsonb_build_object('id',part,'sid','b','payload', jsonb_build_object('hours',4,'shift',sh)));
  begin
    insert into worker_inbox select * from jsonb_populate_recordset(null::worker_inbox, j) on conflict (id) do update set sid = excluded.sid, payload = excluded.payload;
  exception when unique_violation then bad := true; end;
  select count(*), sum((payload->>'hours')::numeric) into n, h from worker_inbox where token = tk;
  if not bad or n <> 1 or h <> 9 then raise exception 'failed split must change nothing: % % %', bad, n, h; end if;
  -- the real write: the first piece keeps the shift, the other only points to it
  j := jsonb_build_array(to_jsonb(r) || jsonb_build_object('sid','a','payload', jsonb_build_object('hours',5,'shift',sh)),
                         to_jsonb(r) || jsonb_build_object('id',part,'sid','b','payload', jsonb_build_object('hours',4,'splitShift',sh)));
  for i in 1..2 loop
    insert into worker_inbox select * from jsonb_populate_recordset(null::worker_inbox, j) on conflict (id) do update set sid = excluded.sid, payload = excluded.payload, claimed_at = excluded.claimed_at, claim_id = excluded.claim_id;
  end loop;
  select count(*), sum((payload->>'hours')::numeric) into n, h from worker_inbox where token = tk;
  if n <> 2 or h <> 9 then raise exception 'split: % records, % h', n, h; end if;
end $$;
rollback;
