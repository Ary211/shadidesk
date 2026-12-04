#!/usr/bin/env bash
# Runs every Supabase migration + the RLS tests on a throwaway local Postgres (no Supabase account needed).
# Needs PostgreSQL 15+ binaries. Usage: bash scripts/db-test.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
DIR="$(mktemp -d)"; PORT="${PGPORT_TEST:-54329}"
RUN=""; [ "$(id -u)" = 0 ] && RUN="runuser -u postgres --" && chown postgres "$DIR"
cleanup() { $RUN "$PGBIN/pg_ctl" -D "$DIR" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT
$RUN "$PGBIN/initdb" -D "$DIR" -U postgres -A trust >/dev/null
$RUN "$PGBIN/pg_ctl" -D "$DIR" -o "-p $PORT -k $DIR -c listen_addresses='' -c wal_level=logical" -l "$DIR/log" start -w >/dev/null
PSQL=(psql -h "$DIR" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -f "$ROOT/supabase/tests/local_stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "migrate: $(basename "$f")"
  "${PSQL[@]}" -f "$f"
done
for t in "$ROOT"/supabase/tests/*_test.sql; do
  echo "test: $(basename "$t")"
  if OUT=$("${PSQL[@]}" -f "$t" 2>&1) && grep -q "PASSED" <<<"$OUT"; then
    echo "  $(grep -c "NOTICE:  ok" <<<"$OUT") checks passed"
  else
    grep -E "FAIL|ERROR" <<<"$OUT" | head -5; echo "TESTS FAILED: $(basename "$t")"; exit 1
  fi
done
echo "DB TESTS OK"
