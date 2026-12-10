#!/usr/bin/env bash
set -euo pipefail
: "${TEST_DATABASE_URL:?Set TEST_DATABASE_URL to your disposable local database}"
: "${ALLOW_PREVIEW_CONTENT:?Set ALLOW_PREVIEW_CONTENT=1 to enable unreviewed content locally}"
[[ "$ALLOW_PREVIEW_CONTENT" == "1" ]] || exit 1
node --input-type=module -e 'const u=new URL(process.env.TEST_DATABASE_URL);if(!["localhost","127.0.0.1","[::1]"].includes(u.hostname))throw Error("Preview seeding is restricted to a local disposable database");'
cd "$(dirname "$0")/.."
sql_file="$(mktemp "${TMPDIR:-/tmp}/mom-catalog.XXXXXX")"
trap 'rm -f "$sql_file"' EXIT
node scripts/catalog.mjs "$sql_file"
psql "$TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f "$sql_file"
psql "$TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -c 'update game_private.settings set allow_draft_content=true where id;'
