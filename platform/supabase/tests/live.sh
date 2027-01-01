#!/usr/bin/env bash
# The built app in live mode in a real browser, against two throwaway local databases served by PostgREST (the API that
# Supabase uses) and the real send-push function. Nothing leaves this computer.
# Usage: PGHOST=/tmp/pg PGPORT=5433 PGUSER=postgres supabase/tests/live.sh   (from platform/, after npm run build in web/;
# postgrest and deno on the PATH, or POSTGREST=... DENO=...)
set -euo pipefail
cd "$(dirname "$0")/.."
A=a360_live_$$ B=a360_growth_$$ OUT=$(mktemp -d)
end() { kill $(jobs -p) 2>/dev/null || true; wait 2>/dev/null || true; psql -q -d postgres -c "drop database if exists $A with (force)" -c "drop database if exists $B with (force)"; rm -rf "$OUT"; }
trap end EXIT
load() { for f in "${@:2}"; do psql -q -v ON_ERROR_STOP=1 -v n=2500 -d "$1" -f "$f" >/dev/null; done; }
rest() { PGRST_DB_URI="postgres://authenticator:local-test-only@/$1?host=$PGHOST&port=$PGPORT" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_DB_MAX_ROWS=1000 \
  PGRST_JWT_SECRET=local-test-secret-local-test-secret-123 PGRST_SERVER_PORT=$2 "${POSTGREST:-postgrest}" >"$OUT/rest-$2" 2>&1 & }
psql -q -d postgres -c "create database $A" -c "create database $B"
export PGOPTIONS='-c client_min_messages=warning'
load $A tests/00_local_supabase_stub.sql migrations/*.sql seed.sql tests/00_dates.sql tests/01_helpers.sql & LOADED=$!
load $B tests/00_local_supabase_stub.sql migrations/*.sql seed.sql tests/00_dates.sql tests/growth-seed.sql; wait $LOADED
rest $A 3001; rest $B 3002
node tests/live-ui.cjs $A 3001 3003 >"$OUT/live" 2>&1 & LIVE=$!
node tests/growth-ui.cjs $B 3002 >"$OUT/growth" 2>&1 & GROWTH=$!
BAD=0; wait $LIVE || BAD=1; wait $GROWTH || BAD=1
cat "$OUT/live" "$OUT/growth"; exit $BAD
