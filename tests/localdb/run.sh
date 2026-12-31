#!/usr/bin/env bash
# Runs every migration on a fresh local PostgreSQL database (with Supabase stand-ins) and all SQL tests.
# Usage: PGHOST=… PGPORT=… PGUSER=… tests/localdb/run.sh     (CI uses a postgres:16 service container)
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=${QM_TEST_DB:-qm_test}
P="psql -v ON_ERROR_STOP=1 -q -X"
$P -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
$P -d $DB -f tests/localdb/supabase_stubs.sql >/dev/null
for f in supabase/migrations/*.sql; do $P -d $DB -f "$f" >/dev/null 2>&1 || { echo "MIGRATION FAILED: $f"; $P -d $DB -f "$f"; exit 1; }; echo "migration ok: $f"; done
$P -d $DB -f tests/localdb/seed.sql >/dev/null
V="-v owner_user=00000000-0000-4000-8000-00000000000a -v second_user=00000000-0000-4000-8000-00000000000b"
# round4_inbox_push_links.sql targets the round-4 function signatures (superseded by round 5); backup_restore.sql needs the production backup schema.
for t in p0_cas_and_shift p1_stripe_links tenant_isolation compat_prod_main round3_bind_reopen round5 round6 round7 manual_pin gps1s gps7a; do
  out=$($P -d $DB $V -f tests/sql/$t.sql 2>&1) || { echo "FAIL $t"; echo "$out" | tail -5; exit 1; }
  echo "pass $t"
done
# Mac + iPhone: the helper payout from Home on the real save_statements_cas, parallel connections (needs node_modules; skipped without them)
if [ -x node_modules/.bin/tsx ]; then QM_TEST_DB=$DB node_modules/.bin/tsx tests/localdb/payout_two_devices.run.mjs; else echo "skip payout_two_devices (no node_modules)"; fi
# rollback 5–7 → round 4: fresh DB at round 4, apply 5–7, roll back (script self-verifies against production md5), then old production code still works
RB=${DB}_rollback
$P -d postgres -c "drop database if exists $RB" -c "create database $RB" >/dev/null 2>&1
$P -d $RB -f tests/localdb/supabase_stubs.sql >/dev/null
for f in supabase/migrations/*.sql; do case $f in *20261210200000*|*20261210220000*|*20261210230000*) continue;; esac; $P -d $RB -f "$f" >/dev/null 2>&1; done
$P -d $RB -f tests/localdb/seed.sql >/dev/null
for f in supabase/migrations/20261210200000_*.sql supabase/migrations/20261210220000_*.sql supabase/migrations/20261210230000_*.sql; do $P -d $RB -f "$f" >/dev/null; done
out=$($P -d $RB -f supabase/rollback/20261210_rounds5to7_to_round4.sql 2>&1) || { echo "FAIL rollback_5to7"; echo "$out" | tail -5; exit 1; }
echo "$out" | grep -q "ROLLBACK TO ROUND 4 VERIFIED" || { echo "FAIL rollback_5to7 (not verified)"; exit 1; }
$P -d $RB $V -f tests/sql/compat_prod_main.sql >/dev/null 2>&1 || { echo "FAIL compat after rollback"; exit 1; }
echo "pass rollback_5to7 (+ production-main compatibility after rollback)"
$P -d postgres -c "drop database $RB" >/dev/null
# GPS-7a rollback: a fresh DB with every migration and a self link → rollback → the self link is revoked (not deleted), the columns are gone, old production code still works
RB7=${DB}_rb7a
$P -d postgres -c "drop database if exists $RB7" -c "create database $RB7" >/dev/null 2>&1
$P -d $RB7 -f tests/localdb/supabase_stubs.sql >/dev/null
for f in supabase/migrations/*.sql; do $P -d $RB7 -f "$f" >/dev/null 2>&1; done
$P -d $RB7 -f tests/localdb/seed.sql >/dev/null
$P -d $RB7 -c "select owner_self_link('00000000-0000-4000-8000-00000000000a')" >/dev/null
links_before=$($P -d $RB7 -At -c "select count(*) from worker_links")
out=$($P -d $RB7 -f supabase/rollback/20261220_gps7a_owner_self.sql 2>&1) || { echo "FAIL rollback_gps7a"; echo "$out" | tail -5; exit 1; }
echo "$out" | grep -q "GPS-7a ROLLBACK VERIFIED" || { echo "FAIL rollback_gps7a (not verified)"; exit 1; }
[ "$($P -d $RB7 -At -c "select count(*) from worker_links")" = "$links_before" ] || { echo "FAIL rollback_gps7a (rows deleted)"; exit 1; }
[ "$($P -d $RB7 -At -c "select count(*) from worker_links where worker='Я' and not revoked")" = "0" ] || { echo "FAIL rollback_gps7a (self link still active)"; exit 1; }
$P -d $RB7 $V -f tests/sql/compat_prod_main.sql >/dev/null 2>&1 || { echo "FAIL compat after gps7a rollback"; exit 1; }
echo "pass rollback_gps7a (self link revoked, nothing deleted, production-main compatibility)"
$P -d postgres -c "drop database $RB7" >/dev/null
echo "ALL SQL TESTS PASSED"
