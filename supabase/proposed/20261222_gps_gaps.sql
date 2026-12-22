-- PROPOSED, NOT APPLIED (22.12.2026). Needs the owner's separate approval before it goes to supabase/migrations.
-- PR 2 (breaks + active project) works without it; this only makes two things complete:

-- 1) The owner's setting "count my trips between visits automatically". Until this column exists the setting is OFF
--    (the code reads it fail-safe) and the checkbox is hidden.
alter table geo_settings add column if not exists owner_travel boolean not null default false;

-- 2) One transaction for a break's answer + its hours entry. Today lib/gpsGaps.ts answerGap() does a compare-and-set on
--    worker_gaps.answer and undoes it if the hours insert fails; a crash exactly between the two statements would leave
--    "count" without hours (visible to the owner in Payments → GPS → breaks). This function closes that window.
create unique index if not exists worker_inbox_one_hours_per_gap on worker_inbox ((payload->>'gap')) where kind = 'hours' and payload ? 'gap';
create or replace function public.answer_gap(p_gap uuid, p_token text, p_from text, p_to text, p_inbox jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare g worker_gaps;
begin
  update worker_gaps set answer = p_to
   where id = p_gap and token = p_token and answer is not distinct from p_from
  returning * into g;
  if not found then return false; end if;
  if p_to = 'count' and p_inbox is not null then
    insert into worker_inbox(token, user_id, worker, sid, kind, payload)
    values (g.token::uuid, g.user_id, coalesce(g.worker,''), g.sid, 'hours', p_inbox || jsonb_build_object('gap', g.id::text))
    on conflict do nothing;
  elsif p_to = 'skip' then
    delete from worker_inbox where kind = 'hours' and payload->>'gap' = g.id::text and applied_at is null;
  end if;
  return true;
end $$;
revoke all on function public.answer_gap(uuid, text, text, text, jsonb) from public, anon, authenticated;
