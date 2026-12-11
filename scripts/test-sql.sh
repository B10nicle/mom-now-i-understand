#!/usr/bin/env bash
set -euo pipefail
: "${TEST_DATABASE_URL:?Set TEST_DATABASE_URL to an EMPTY disposable PostgreSQL 15+ database}"
cd "$(dirname "$0")/.."
if [[ "$(psql "$TEST_DATABASE_URL" -XAtqc "select to_regclass('public.rooms') is not null")" == "t" ]]; then
  echo 'Refusing to apply test migrations: public.rooms already exists. Use an empty disposable database.' >&2
  exit 1
fi
psql "$TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/bootstrap.sql
if [[ "${MIGRATION_TEST_PATH:-fresh}" == "upgrade" ]]; then
  migration_test_root="$(mktemp -d)"
  trap 'rm -rf "$migration_test_root"' EXIT
  mkdir -p "$migration_test_root/supabase/migrations"
  cp supabase/config.toml "$migration_test_root/supabase/config.toml"
  cp supabase/migrations/00{1,2,3,4}_*.sql "$migration_test_root/supabase/migrations/"
  supabase db push --workdir "$migration_test_root" --remote="$TEST_DATABASE_URL" --skip-vault --yes
  psql "$TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/upgrade_fixture.sql
fi
SUPABASE_DB_URL="$TEST_DATABASE_URL" npm run db:deploy
# A second invocation must be a no-op, not a replay of CREATE TABLE or writes.
SUPABASE_DB_URL="$TEST_DATABASE_URL" npm run db:deploy
psql "$TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/migration_history.sql
if [[ "${MIGRATION_TEST_PATH:-fresh}" == "upgrade" ]]; then
  psql "$TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/upgrade_preserved.sql
fi
for file in supabase/tests/content_revision.sql supabase/tests/game_engine.sql supabase/tests/full_game.sql supabase/tests/security.sql supabase/tests/recovery_rotation.sql supabase/tests/legacy_flow.sql; do psql "$TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f "$file"; done
node scripts/test-concurrency.mjs
