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
for t in p0_cas_and_shift p1_stripe_links tenant_isolation compat_prod_main round3_bind_reopen round5 round6 round7 manual_pin; do
  out=$($P -d $DB $V -f tests/sql/$t.sql 2>&1) || { echo "FAIL $t"; echo "$out" | tail -5; exit 1; }
  echo "pass $t"
done
echo "ALL SQL TESTS PASSED"
