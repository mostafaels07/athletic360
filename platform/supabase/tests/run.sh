#!/usr/bin/env bash
# Runs the database tests on a throwaway local Postgres (never on the real project).
# Usage: PGHOST=/tmp/pg PGPORT=5433 PGUSER=postgres supabase/tests/run.sh   (from platform/)
set -euo pipefail
cd "$(dirname "$0")/.."
DB=a360_test_$$
trap 'psql -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
run() { psql -q -v ON_ERROR_STOP=1 -d $DB -f "$1" >/dev/null; }
# Each file starts from a fresh copy of the sample data.
for t in tests/02_access_rules.sql tests/03_attacks.sql tests/04_who_sees_what.sql tests/05_invite_links.sql; do
  psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
  run tests/00_local_supabase_stub.sql
  for f in migrations/*.sql; do run "$f"; done
  run seed.sql
  run tests/01_helpers.sql
  psql -q -v ON_ERROR_STOP=1 -d $DB -At -f "$t" | grep -E '^(PASS|FAIL|[0-9]+ passed)'
  psql -q -d $DB -At -c "select count(*) from test.results where not ok" | grep -qx 0
done
