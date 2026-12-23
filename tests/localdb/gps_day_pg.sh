#!/usr/bin/env bash
# Divided GPS days on a throw-away database: all migrations + the PROPOSED (not applied) supabase/proposed/20261222_gps_gaps.sql.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=${QM_TEST_DB:-qm_test}_day
P="psql -v ON_ERROR_STOP=1 -q -X"
$P -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
$P -d $DB -f tests/localdb/supabase_stubs.sql >/dev/null
for f in supabase/migrations/*.sql; do $P -d $DB -f "$f" >/dev/null 2>&1; done
$P -d $DB -f tests/localdb/seed.sql >/dev/null
RUN(){ QM_PG_DB=$DB QM_PG_PLAIN=$1 TSX_TSCONFIG_PATH=tests/localdb/tsconfig.json NODE_NO_WARNINGS=1 node --import tsx tests/localdb/gps_day_pg.run.mjs; }
RUN 1   # the schema as it is now
$P -d $DB -f supabase/proposed/20261222_gps_gaps.sql >/dev/null 2>&1
RUN 0   # with the proposal
$P -d postgres -c "drop database $DB" >/dev/null
