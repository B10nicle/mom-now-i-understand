#!/usr/bin/env bash
set -euo pipefail
: "${TEST_DATABASE_URL:?Set TEST_DATABASE_URL to an EMPTY disposable PostgreSQL 15+ database}"
cd "$(dirname "$0")/.."
if [[ "$(psql "$TEST_DATABASE_URL" -XAtqc "select to_regclass('public.rooms') is not null")" == "t" ]]; then
  echo 'Refusing to apply test migrations: public.rooms already exists. Use an empty disposable database.' >&2
  exit 1
fi
psql "$TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/bootstrap.sql
for file in supabase/migrations/*.sql; do psql "$TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f "$file"; done
for file in supabase/tests/content_revision.sql supabase/tests/game_engine.sql supabase/tests/full_game.sql supabase/tests/security.sql supabase/tests/legacy_flow.sql; do psql "$TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f "$file"; done
node scripts/test-concurrency.mjs
