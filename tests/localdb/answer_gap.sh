#!/usr/bin/env bash
# The PROPOSED supabase/proposed/20261222_gps_gaps.sql on a throw-away copy of the schema: one transaction for a break's answer
# and its hours. Never touches production. Called by run.sh; uses the same PG* variables.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=${QM_TEST_DB:-qm_test}_gap
P="psql -v ON_ERROR_STOP=1 -q -X"
$P -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
$P -d $DB -f tests/localdb/supabase_stubs.sql >/dev/null
for f in supabase/migrations/*.sql; do $P -d $DB -f "$f" >/dev/null 2>&1; done
$P -d $DB -f tests/localdb/seed.sql >/dev/null
$P -d $DB -f supabase/proposed/20261222_gps_gaps.sql >/dev/null 2>&1
$P -d $DB -f supabase/proposed/20261222_gps_gaps.sql >/dev/null 2>&1   # repeatable
U=00000000-0000-4000-8000-00000000000a; T=77777777-7777-4777-8777-777777777777
q(){ $P -d $DB -At -c "$1"; }
fail(){ echo "FAIL answer_gap: $1"; exit 1; }
is(){ [ "$1" = "$2" ] || fail "$3 (got '$1', expected '$2')"; }
gap(){ q "insert into worker_gaps(token,user_id,sid,worker,from_at,to_at) values ('$T','$U','s1','W','2026-12-21 16:00Z'::timestamptz + interval '$1 hours','2026-12-21 17:00Z'::timestamptz + interval '$1 hours') returning id"; }
call(){ echo "select answer_gap('$1','$T',$2,'$3','s2','{\"date\":\"2026-12-21\",\"hours\":1}'::jsonb)"; }
state(){ q "select coalesce((select answer from worker_gaps where id='$1'),'-')||' '||(select count(*) from worker_inbox where payload->>'gap'='$1')"; }

# 1) answer + hours together; the same answer again changes nothing
G=$(gap 0); is "$(q "$(call $G null count)")" t "first answer"; is "$(state $G)" "count 1" "answer and one hours row"
is "$(q "select sid||' '||(payload->>'hours') from worker_inbox where payload->>'gap'='$G'")" "s2 1" "decided project and hours"
is "$(q "$(call $G null count)")" f "repeated answer"; is "$(state $G)" "count 1" "still one row"
# 2) skip removes hours not yet added; count again writes one row
is "$(q "$(call $G "'count'" skip)")" t "owner switches off"; is "$(state $G)" "skip 0" "row removed"
is "$(q "$(call $G "'skip'" count)")" t "owner switches on"; is "$(state $G)" "count 1" "one row again"
# 3) hours already added to the project are never deleted or doubled
q "update worker_inbox set applied_at=now() where payload->>'gap'='$G'" >/dev/null
is "$(q "$(call $G "'count'" skip)")" t "skip after applied"; is "$(state $G)" "skip 1" "applied row kept"
is "$(q "$(call $G "'skip'" count)")" t "count after applied"; is "$(state $G)" "count 1" "not doubled"
# 4) TRANSACTION: the hours insert fails → the answer is rolled back too, and the answer can be sent again
G=$(gap 2)
$P -d $DB >/dev/null <<SQL
create function t_boom() returns trigger language plpgsql as \$\$ begin raise exception 'boom'; end \$\$;
create trigger t_boom before insert on worker_inbox for each row execute function t_boom();
SQL
if q "$(call $G null count)" >/dev/null 2>&1; then fail "failed insert reported as success"; fi
is "$(state $G)" "- 0" "failed insert leaves no answer and no hours"
$P -d $DB -c "drop trigger t_boom on worker_inbox" -c "drop function t_boom()" >/dev/null
is "$(q "$(call $G null count)")" t "sent again"; is "$(state $G)" "count 1" "answer and hours after the retry"
# 5) PARALLEL: two calls at once — the second waits for the first transaction and then loses
for i in 1 2 3 4 5; do
  G=$(gap $((i*3+3))); D=$(mktemp -d)
  $P -d $DB -At -c "begin; $(call $G null count); select pg_sleep(0.4); commit" >"$D/a" & A=$!
  sleep 0.1; $P -d $DB -At -c "$(call $G null count)" >"$D/b" & B=$!
  wait $A; wait $B
  is "$(cat "$D/a" "$D/b" | grep -c '^t$')" 1 "parallel: exactly one wins"; is "$(cat "$D/a" "$D/b" | grep -c '^f$')" 1 "parallel: the other is refused"
  is "$(state $G)" "count 1" "parallel: one hours row"; rm -r "$D"
done
# 6) wrong token / bad answer; rights: the server only
G=$(gap 40)
is "$(q "select answer_gap('$G','other',null,'count','s2','{}'::jsonb)")" f "another link's token"
if q "$(call $G null maybe)" >/dev/null 2>&1; then fail "bad answer accepted"; fi
is "$(state $G)" "- 0" "nothing written"
S='public.answer_gap(uuid,text,text,text,text,jsonb)'
is "$(q "select has_function_privilege('anon','$S','execute')::text||has_function_privilege('authenticated','$S','execute')::text||has_function_privilege('service_role','$S','execute')::text")" "falsefalsetrue" "only service_role may call it"
$P -d postgres -c "drop database $DB" >/dev/null
echo "pass answer_gap (proposed, not applied: transaction, parallel calls, rights)"
