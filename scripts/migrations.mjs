import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { readMigrations, validateMigrations, committedMigrations, validateHistory, databaseUrl, redact } from "./migrations-lib.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const lockPath = join(root, "supabase/migrations.lock.json");
export function main(args = process.argv.slice(2), env = process.env, run = execute) {
  const [command = "check", ...options] = args;
  const migrations = readMigrations(root);
  const lock = JSON.parse(readFileSync(lockPath,"utf8"));
  const baseIndex = options.indexOf("--base");
  if (baseIndex >= 0 && !options[baseIndex+1]) throw new Error("--base requires a Git ref");
  const previous = committedMigrations(root, baseIndex >= 0 ? options[baseIndex+1] : env.MIGRATIONS_BASE_REF);
  if (command === "lock") {
    // Existing entries are never overwritten, even before a commit.
    for (const m of migrations) if (lock[m.file] && lock[m.file] !== m.sha256)
      throw new Error(`Migration is immutable: ${m.file}. Add a new migration instead.`);
    const next = {...lock};
    for (const m of migrations) next[m.file] = m.sha256;
    validateMigrations(migrations,next,previous);
    writeFileSync(lockPath,JSON.stringify(next,null,2)+"\n");
    console.log("Migration checksums updated (new files only).");
    return;
  }
  validateMigrations(migrations,lock,previous);
  if (command === "check") { console.log(`Verified ${migrations.length} immutable migrations.`); return; }
  const expected = readFileSync(join(root,"supabase/cli-version"),"utf8").trim();
  const actual = run("supabase",["--version"],env).trim();
  if (actual !== expected) throw new Error(`Supabase CLI ${expected} is required; found ${actual}`);
  if (command === "new") {
    if (options.length !== 1 || !/^[a-z][a-z0-9_]*$/.test(options[0])) throw new Error("Usage: npm run db:new -- add_game_settings");
    console.log(run("supabase",["migration","new",options[0]],env));
    console.log("Edit the new SQL file, then run npm run db:lock before committing.");
    return;
  }
  if (!["status","plan","deploy"].includes(command)) throw new Error(`Unknown migration command: ${command}`);
  const url = env.SUPABASE_DB_URL;
  databaseUrl(url);
  const query = sql => run("psql",["-XAt","--set","ON_ERROR_STOP=1","--dbname",url,"--command",sql],env).trim();
  const installed = query("select to_regclass('public.rooms') is not null") === "t";
  const historyExists = query("select to_regclass('supabase_migrations.schema_migrations') is not null") === "t";
  const applied = historyExists ? query("select version from supabase_migrations.schema_migrations order by version").split("\n").filter(Boolean) : [];
  if (command !== "status") validateHistory(migrations,installed,applied);
  console.log(`Local migrations: ${migrations.length}; recorded remotely: ${applied.length}.`);
  const target = `--remote=${url}`;
  const cliArgs = command === "status" ? ["migration","list",target] :
    ["db","push",target,"--skip-vault",...(command === "plan" ? ["--dry-run"] : ["--yes"])];
  console.log(redact(run("supabase",cliArgs,env),url));
}
function execute(command,args,env) {
  const result = spawnSync(command,args,{cwd:root,env,encoding:"utf8",stdio:["ignore","pipe","pipe"],maxBuffer:10*1024*1024});
  if (result.error || result.status !== 0)
    throw new Error(redact(`${command} failed: ${result.stderr || result.error?.message || `exit ${result.status}`}`,env.SUPABASE_DB_URL));
  // Supabase reports its migration plan on stderr as well as stdout.
  return command === "psql" || args.includes("--version") ? result.stdout : result.stdout+result.stderr;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch(error) { console.error(redact(error.message,process.env.SUPABASE_DB_URL)); process.exitCode=1; }
}
