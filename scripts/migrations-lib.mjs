import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

export const legacyFiles = [
  "001_initial.sql", "002_game_engine.sql", "003_content_and_client.sql",
  "004_automatic_history.sql", "005_game_flow.sql", "006_content_review.sql",
];
export const digest = value => createHash("sha256").update(value).digest("hex");
export function readMigrations(root) {
  return readdirSync(join(root, "supabase/migrations")).filter(name => name.endsWith(".sql"))
    .sort().map(file => ({file, version: file.split("_")[0],
      sha256: digest(readFileSync(join(root, "supabase/migrations", file)))}));
}
export function validateMigrations(migrations, lock, previous = []) {
  const versions = new Set();
  for (const migration of migrations) {
    const {file, version, sha256} = migration;
    if (!legacyFiles.includes(file) && !/^\d{14}_[a-z][a-z0-9_]*\.sql$/.test(file))
      throw new Error(`Use a timestamp migration name: ${file}`);
    if (versions.has(version)) throw new Error(`Duplicate migration version: ${version}`);
    versions.add(version);
    if (lock[file] !== sha256) throw new Error(`Migration checksum mismatch or missing lock: ${file}`);
  }
  for (const file of Object.keys(lock)) {
    if (!migrations.some(m => m.file === file)) throw new Error(`Locked migration removed: ${file}`);
  }
  for (const old of previous) {
    if (!migrations.some(m => m.file === old.file && m.sha256 === old.sha256))
      throw new Error(`Committed migration is immutable: ${old.file}`);
  }
  const last = previous.reduce((max, m) => BigInt(m.version) > max ? BigInt(m.version) : max, 0n);
  for (const m of migrations) {
    if (!previous.some(old => old.file === m.file) && BigInt(m.version) <= last)
      throw new Error(`New migration must follow existing versions: ${m.file}`);
  }
}
export function committedMigrations(root, ref) {
  if (!ref || /^0+$/.test(ref)) return [];
  if (!/^[a-zA-Z0-9_./~^+-]+$/.test(ref) || ref.startsWith("-")) throw new Error("Invalid base ref");
  const files = execFileSync("git", ["ls-tree", "-r", "--name-only", ref, "--", "supabase/migrations"], {cwd:root,encoding:"utf8"})
    .trim().split("\n").filter(file => file.endsWith(".sql"));
  return files.map(path => ({file:path.split("/").at(-1),version:path.split("/").at(-1).split("_")[0],
    sha256:digest(execFileSync("git", ["show", `${ref}:${path}`], {cwd:root}))}));
}
export function validateHistory(migrations, installed, applied) {
  const local = migrations.map(m => m.version);
  if (installed && applied.length === 0)
    throw new Error("Existing database has no migration history. Follow docs/MIGRATIONS.md adoption procedure; automatic repair is forbidden.");
  if (applied.some((version, index) => local[index] !== version))
    throw new Error("Remote migration history is not a prefix of this repository. Reconcile history before deploying.");
  if (!installed && applied.length)
    throw new Error("Migration history exists but game tables are missing. Reconcile schema before deploying.");
}
export function databaseUrl(value) {
  if (!value) throw new Error("Set SUPABASE_DB_URL to the database connection string (GitHub Actions secret); a browser API key cannot run migrations.");
  const url = new URL(value);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) throw new Error("SUPABASE_DB_URL must be a PostgreSQL connection string");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!local && !["require","verify-ca","verify-full"].includes(url.searchParams.get("sslmode")))
    throw new Error("Remote database connections require sslmode=require or certificate verification");
  if (url.port === "6543") throw new Error("Use a direct or session pooler connection, not transaction pooler port 6543");
  return url;
}
export function redact(text, value) {
  if (!value) return text;
  let result = String(text).replaceAll(value, "[database connection redacted]");
  let password;
  try { password = new URL(value).password; } catch { return result; }
  let decoded = password;
  try { decoded = decodeURIComponent(password); } catch { /* Invalid percent escapes must not break redaction. */ }
  for (const token of new Set([password, decoded]))
    if (token) result = result.replaceAll(token, "[redacted]");
  return result;
}
