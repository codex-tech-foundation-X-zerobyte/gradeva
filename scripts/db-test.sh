#!/usr/bin/env bash
# Runs every migration on a throwaway Postgres (pip install pgserver --break-system-packages), then each scenario in supabase/tests/scenarios.
# Scenarios print what happened (rows, and the ERROR lines that SHOULD appear). Read them: each section says what to expect.
# Usage: bash scripts/db-test.sh [scenario-number-prefix]     e.g.  bash scripts/db-test.sh 50
set -u
OUT=/tmp/dbtest.out; : > "$OUT"   # scenarios can raise "ASSERT FAILED: ..."; any such line fails the whole run
cd "$(dirname "$0")/.."
BIN="$(python3 -c 'import pgserver,os;print(os.path.join(os.path.dirname(pgserver.__file__),"pginstall","bin"))')"
export PATH="$PATH:$BIN" PGHOST=/tmp/pgdata PGUSER=postgres
# keep the server alive for the whole run (it stops when the python process that started it exits)
python3 -c "import pgserver,time;pgserver.get_server('/tmp/pgdata',cleanup_mode=None)" 2>/dev/null
psql postgres -qtc "select 1" >/dev/null || { echo "database did not start"; exit 1; }
fresh() {
  psql postgres -q -f supabase/tests/stub-supabase.sql >/dev/null 2>&1
  for f in supabase/migrations/*.sql; do   # the test Postgres has no pgcrypto; gen_random_uuid() is built in
    sed '/create extension/d' "$f" > /tmp/cur.sql
    psql postgres -q -v ON_ERROR_STOP=1 -f /tmp/cur.sql >/dev/null 2>&1 || { echo "MIGRATION FAILED: $f"; psql postgres -q -v ON_ERROR_STOP=1 -f /tmp/cur.sql 2>&1 | grep ERROR | head -3; exit 1; }
  done
  psql postgres -q -v ON_ERROR_STOP=1 -f supabase/tests/function_privileges.sql 2>&1 | grep -E "ERROR|OK"
  psql postgres -q -v ON_ERROR_STOP=1 -f supabase/tests/tenant_integrity.sql 2>&1 | grep -E "ERROR|OK"
}
echo "== migrations ($(ls supabase/migrations/*.sql | wc -l) files) and function privileges"; fresh
for s in supabase/tests/scenarios/[1-9]*.sql; do
  n=$(basename "$s"); [ -n "${1:-}" ] && [[ "$n" != "$1"* ]] && continue
  echo; echo "== $n"; fresh >/dev/null
  # scenarios 10 to 60 (except 40) start from the shared seed; 40 builds its own demo school
  if [[ "$n" == 40* ]]; then cat "$s" | sed 's/^/ /' >/dev/null; (cat supabase/tests/scenarios/00_seed.sql "$s") | psql postgres 2>&1; else (cat supabase/tests/scenarios/00_seed.sql "$s") | psql postgres 2>&1; fi \
    | grep -v "NOTICE\|^SET\|^RESET\|^INSERT\|set_config\|^(1 row)\|^$\|^-----\|CONTEXT" | tee -a "$OUT"
done
# a syntax error is never an expected refusal: it means a scenario itself is broken and its checks did not run
if grep -q "ASSERT FAILED\|syntax error" "$OUT"; then echo; echo "FAILED:"; grep "ASSERT FAILED\|syntax error" "$OUT"; exit 1; fi
echo; echo "all scenarios ran; no failed assertions"
