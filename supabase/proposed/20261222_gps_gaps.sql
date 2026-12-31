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
  update worker_gaps set answer = p_to
   where id = p_gap and token = p_token and answer is not distinct from p_from
  returning * into g;
  if not found then return false; end if;
  if p_to = 'count' and p_inbox is not null then
    insert into worker_inbox(token, user_id, worker, sid, kind, payload)
    values (g.token::uuid, g.user_id, coalesce(g.worker,''), coalesce(p_sid, g.sid), 'hours',
            -- a break divided between projects (lib/gpsSplit.ts): one row has "gap", the other parts "splitGap" (outside the unique index)
            case when p_inbox->>'splitGap' = g.id::text then p_inbox - 'gap' else p_inbox || jsonb_build_object('gap', g.id::text) end)
    on conflict do nothing;
  elsif p_to = 'skip' then
    -- being divided between projects, or being added to a project by the app (claim_inbox lease), right now → the whole answer is rolled back and can be sent again
    perform 1 from worker_inbox where kind = 'hours' and g.id::text in (payload->>'gap', payload->>'splitGap') and applied_at is null for update;
    if exists (select 1 from worker_inbox where kind = 'hours' and g.id::text in (payload->>'gap', payload->>'splitGap') and applied_at is null
                and (claimed_at > now() - interval '10 minutes'
                     or payload ? 'splitBy' and (payload->>'splitAt')::timestamptz > now() - interval '10 minutes')) then raise exception 'break is in use'; end if;
    delete from worker_inbox where kind = 'hours' and g.id::text in (payload->>'gap', payload->>'splitGap') and applied_at is null
       -- saved in a project but not marked yet (the app lost the connection before finish_inbox) → kept, by the unique inbox id
       and not exists (select 1 from user_statements s, jsonb_array_elements(s.statements) e, jsonb_array_elements(coalesce(e->'workLog', '[]'::jsonb)) x
                        where s.user_id = g.user_id and x->>'inbox' = worker_inbox.id::text);
  end if;
  return true;
end $$;
revoke all on function public.answer_gap(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.answer_gap(uuid, text, text, text, text, jsonb) to service_role;   -- server only

-- Wiring after approval (not in this PR): answerGap() decides {sid,pick} with decideFor() BEFORE the call (a read error
-- throws → nothing is written), then calls supabaseAdmin.rpc("answer_gap", {p_gap, p_token, p_from, p_to, p_sid, p_inbox}).
-- false → someone answered first (409). Error 42883 (function missing) → today's compare-and-set + undo path.
-- Transaction test (on a branch DB): make the insert fail (bad payload) → the answer stays at p_from; two parallel calls
-- with the same p_from → exactly one true, one hours row (the unique index).
