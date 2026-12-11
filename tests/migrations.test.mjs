import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readMigrations, validateMigrations, validateHistory, databaseUrl, redact } from "../scripts/migrations-lib.mjs";
import { main } from "../scripts/migrations.mjs";
const root = new URL("../",import.meta.url).pathname;
const files=readMigrations(root),lock=JSON.parse(readFileSync(new URL("../supabase/migrations.lock.json",import.meta.url)));
test("checked-in migration hashes agree with SQL bytes",()=>validateMigrations(files,lock));
test("editing history and its lock together is still rejected against the base commit",()=>{
  const changed=files.map((f,i)=>i===0?{...f,sha256:"changed"}:f);
  assert.throws(()=>validateMigrations(changed,{...lock,[files[0].file]:"changed"},files),/immutable/);
  assert.throws(()=>validateMigrations(files.slice(1),lock,files),/removed/);
});
test("new migrations need unique, increasing timestamp versions and a checksum",()=>{
  const version=(BigInt(files.at(-1).version)+1n).toString().padStart(14,"0");
  const next={file:`${version}_add_settings.sql`,version,sha256:"new"};
  const newLock={...lock,[next.file]:next.sha256};
  validateMigrations([...files,next],newLock,files);
  assert.throws(()=>validateMigrations([...files,next],lock,files),/checksum/);
  const duplicate={...next,file:`${version}_other.sql`};
  assert.throws(()=>validateMigrations([...files,next,duplicate],{...newLock,[duplicate.file]:"new"}),/Duplicate/);
  const older={...next,file:"20261210090000_earlier.sql",version:"20261210090000"};
  assert.throws(()=>validateMigrations([...files,next,older],{...newLock,[older.file]:"new"},[...files,next]),/follow/);
  const sequential={...next,file:"007_settings.sql",version:"007"};
  assert.throws(()=>validateMigrations([...files,sequential],{...lock,[sequential.file]:"new"}),/timestamp/);
});
test("existing untracked, incomplete or unknown migration history fails closed",()=>{
  assert.throws(()=>validateHistory(files,true,[]),/no migration history/);
  assert.throws(()=>validateHistory(files,true,["001","003"]),/prefix/);
  assert.throws(()=>validateHistory(files,true,["999"]),/prefix/);
  assert.throws(()=>validateHistory(files,false,["001"]),/missing/);
  validateHistory(files,false,[]);
  validateHistory(files,true,files.slice(0,4).map(f=>f.version));
  validateHistory(files,true,files.map(f=>f.version));
});
test("deployment rejects an untracked installation before calling db push",()=>{
  const calls=[];
  const env={SUPABASE_DB_URL:"postgresql://postgres:example@localhost:5432/mom_test"};
  const cliVersion=readFileSync(new URL("../supabase/cli-version",import.meta.url),"utf8").trim();
  const run=(command,args)=>{
    calls.push({command,args});
    if(command==="supabase")return cliVersion;
    return args.at(-1).includes("public.rooms")?"t":"f";
  };
  assert.throws(()=>main(["deploy"],env,run),/no migration history/);
  assert.equal(calls.filter(c=>c.args.includes("push")).length,0);
});
test("remote deployments require encrypted direct or session connections; errors redact credentials",()=>{
  assert.throws(()=>databaseUrl(),/SUPABASE_DB_URL/);
  assert.throws(()=>databaseUrl("https://test.supabase.co"),/PostgreSQL/);
  assert.throws(()=>databaseUrl("postgresql://postgres:example@db.example/test"),/sslmode/);
  assert.throws(()=>databaseUrl("postgresql://postgres:example@db.example:6543/test?sslmode=require"),/transaction/);
  databaseUrl("postgresql://postgres:example@db.example:5432/test?sslmode=require");
  const url="postgresql://postgres:secret%3Avalue@db.example/test?sslmode=require";
  const log=redact(`Failed ${url}: secret:value / secret%3Avalue`,url);
  assert.ok(!log.includes("secret"));
  assert.equal(redact("invalid-connection", "invalid-connection"), "[database connection redacted]");
  assert.equal(redact("bad%ZZ", "postgresql://postgres:bad%ZZ@localhost/test"), "[redacted]");
});
