import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { catalogSql } from "./catalog-lib.mjs";
const catalog = JSON.parse(
  readFileSync(new URL("../content/catalog.json", import.meta.url)),
);
const migrations = new URL("../supabase/migrations/", import.meta.url);
const unwrap = (sql) =>
  sql
    .split("\n")
    .filter((line) => !["begin;", "commit;"].includes(line.trim()))
    .join("\n");
const parts = [
  "-- TEST PROJECT ONLY. Creates game tables and enables explicitly labelled draft content.",
  "-- Refuses existing installations; no DROP or replacement of user tables.",
  "begin;",
  `do $$ begin
    if to_regclass('public.rooms') is not null then raise exception 'Installation already exists. Apply pending migrations separately; do not overwrite existing data.'; end if;
    if to_regprocedure('auth.uid()') is null then raise exception 'This installer requires a Supabase project with Auth enabled.'; end if;
  end $$;`,
  ...readdirSync(migrations)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => unwrap(readFileSync(new URL(file, migrations), "utf8"))),
  unwrap(catalogSql(catalog)),
  "update game_private.settings set allow_draft_content=true where id;",
  "commit;",
];
const destination = process.argv[2];
if (!destination) throw new Error("Provide an output SQL filename");
writeFileSync(destination, parts.join("\n\n") + "\n");
console.log(`Created test-project installer: ${destination}`);
