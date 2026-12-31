-- PROPOSED, NOT APPLIED (22.12.2026). Needs the owner's separate approval before it goes to supabase/migrations.
-- PR 2 (breaks + active project) works without it; this only makes two things complete:

-- 1) The owner's setting "count my trips between visits automatically". Until this column exists the setting is OFF
--    (the code reads it fail-safe) and the checkbox is hidden.
alter table geo_settings add column if not exists owner_travel boolean not null default false;

-- 2) One transaction for a break's answer + its hours entry. Today lib/gpsGaps.ts answerGap() does a compare-and-set on
--    worker_gaps.answer and undoes it if the hours insert fails; a crash exactly between the two statements would leave
--    "count" without hours (visible to the owner in Payments → GPS → breaks). This function closes that window.
create unique index if not exists worker_inbox_one_hours_per_gap on worker_inbox ((payload->>'gap')) where kind = 'hours' and payload ? 'gap';
-- p_sid = the project decided by lib/gpsPick.ts (the same rule as the shift's close); p_inbox carries `pick` when it waits.
create or replace function public.answer_gap(p_gap uuid, p_token text, p_from text, p_to text, p_sid text, p_inbox jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare g worker_gaps;
begin
  if p_to is null or p_to not in ('count','skip') then raise exception 'bad answer'; end if;
  update worker_gaps set answer = p_to
   where id = p_gap and token = p_token and answer is not distinct from p_from
  returning * into g;
  if not found then return false; end if;
  if p_to = 'count' and p_inbox is not null then
    insert into worker_inbox(token, user_id, worker, sid, kind, payload)
    values (g.token::uuid, g.user_id, coalesce(g.worker,''), coalesce(p_sid, g.sid), 'hours', p_inbox || jsonb_build_object('gap', g.id::text))
    on conflict do nothing;
  elsif p_to = 'skip' then
    delete from worker_inbox where kind = 'hours' and payload->>'gap' = g.id::text and applied_at is null;
  end if;
  return true;
end $$;
revoke all on function public.answer_gap(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.answer_gap(uuid, text, text, text, text, jsonb) to service_role;   -- server only

-- Wiring: lib/gpsGaps.ts answerGap() reads and decides first, then calls this function; while it is missing (42883 / PGRST202)
-- the compare-and-set + undo path is used, so the code is safe to deploy before OR after this file.
-- Checked by tests/localdb/answer_gap.sh (in CI, on a throw-away database): failed insert → answer rolled back; two parallel
-- calls → one true and one hours row; skip / count again; applied hours kept; rights.
-- Before applying in production: no break may already have two hours rows (the unique index would fail):
--   select payload->>'gap', count(*) from worker_inbox where kind='hours' and payload ? 'gap' group by 1 having count(*) > 1;
-- Rollback: drop function answer_gap(uuid,text,text,text,text,jsonb); drop index worker_inbox_one_hours_per_gap;
--           alter table geo_settings drop column owner_travel;   (no hours are changed)
