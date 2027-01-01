#!/usr/bin/env bash
# Runs the database tests on a throwaway local Postgres (never on the real project).
# Usage: PGHOST=/tmp/pg PGPORT=5433 PGUSER=postgres supabase/tests/run.sh   (from platform/)
set -euo pipefail
cd "$(dirname "$0")/.."
DB=a360_test_$$ OUT=$(mktemp -d)
TESTS=(02_access_rules 03_attacks 04_who_sees_what 05_invite_links 06_unicode 07_shared_brand)
end() { for t in "" "${TESTS[@]/#/_}"; do psql -q -d postgres -c "drop database if exists \"$DB$t\" with (force)" >/dev/null 2>&1; done; rm -rf "$OUT"; }
trap end EXIT
# The same language rules as the real project (ICU), because they decide what counts as a letter or a digit.
psql -q -d postgres -c "create database $DB template template0 encoding 'UTF8' locale_provider icu icu_locale 'en-US'" >/dev/null 2>&1
for f in tests/00_local_supabase_stub.sql migrations/*.sql seed.sql tests/00_dates.sql tests/01_helpers.sql; do psql -q -v ON_ERROR_STOP=1 -d $DB -f "$f" >/dev/null; done
# Each file starts from a fresh copy of the sample data; they run side by side.
for t in "${TESTS[@]}"; do psql -q -d postgres -c "create database \"${DB}_$t\" template $DB"; done
for t in "${TESTS[@]}"; do psql -q -v ON_ERROR_STOP=1 -d "${DB}_$t" -At -f "tests/$t.sql" >"$OUT/$t" 2>&1 & done; wait
BAD=0
for t in "${TESTS[@]}"; do
  echo "== $t"; grep -E '^(PASS|FAIL|[0-9]+ passed)|ERROR' "$OUT/$t" || true
  grep -qE '^[0-9]+ passed, 0 failed' "$OUT/$t" || BAD=1
done
exit $BAD
