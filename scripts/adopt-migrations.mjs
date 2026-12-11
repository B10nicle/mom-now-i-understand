// Explicit one-time adoption only; never called by the normal db:deploy path.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { databaseUrl, redact, readMigrations, validateMigrations, legacyFiles } from './migrations-lib.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
export function differences(expected,actual,path='schema') {
  if(isDeepStrictEqual(expected,actual))return [];
  if(expected && actual && typeof expected==='object' && typeof actual==='object' && !Array.isArray(expected) && !Array.isArray(actual))
    return [...new Set([...Object.keys(expected),...Object.keys(actual)])].sort()
      .flatMap(key=>differences(expected[key],actual[key],`${path}.${key}`));
  return [path];
}
export function verifyBaseline(reference,remote) {
  const changed=differences(reference.schema,remote.schema);
  if(changed.length)throw new Error(`Schema differs from migrations 001–006 at ${changed.length} paths:\n${changed.slice(0,60).join('\n')}`);
  if(!remote.data006Valid)throw new Error('Migration 006 data corrections are missing or differ. No history was written.');
  return {relations:Object.keys(remote.schema.relations).length,functions:Object.keys(remote.schema.functions).length};
}
export function verifyPreviewTarget(value,expectedRef) {
  const url=databaseUrl(value);
  const direct=url.hostname===`db.${expectedRef}.supabase.co`;
  const pooler=url.hostname.endsWith('.pooler.supabase.com') && decodeURIComponent(url.username)===`postgres.${expectedRef}`;
  if(!direct && !pooler)throw new Error('Database target does not match the configured preview project.');
}
function execute(command,args,env) {
  const r=spawnSync(command,args,{cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:10*1024*1024});
  if(r.error || r.status!==0)throw new Error(redact(`${command} failed: ${r.stderr || r.error?.message || r.status}`,env.SUPABASE_DB_URL));
  return command==='psql' || args.includes('--version') ? r.stdout : r.stdout+r.stderr;
}
export function adopt(args=process.argv.slice(2),env=process.env,run=execute) {
  if(args.some(arg=>arg!=='--record'))throw new Error('Only --record is supported; default mode is read-only audit.');
  const remoteUrl=env.SUPABASE_DB_URL,referenceUrl=env.REFERENCE_DATABASE_URL;
  databaseUrl(remoteUrl);
  const referenceTarget=databaseUrl(referenceUrl);
  if(!['localhost','127.0.0.1','[::1]'].includes(referenceTarget.hostname))
    throw new Error('The reference must be a disposable local database, never another live database.');
  const configured=JSON.parse(readFileSync(new URL('../deploy/supabase-public.json',import.meta.url)));
  verifyPreviewTarget(remoteUrl,new URL(configured.url).hostname.split('.')[0]);
  if(remoteUrl===referenceUrl)throw new Error('Reference and remote databases must be different.');
  const migrations=readMigrations(root);
  if(!isDeepStrictEqual(migrations.map(m=>m.file),legacyFiles))throw new Error('Adoption is restricted to the original six migrations.');
  validateMigrations(migrations,JSON.parse(readFileSync(new URL('../supabase/migrations.lock.json',import.meta.url))));
  const query=(url,sql)=>run('psql',['-XqAt','--set','ON_ERROR_STOP=1','--dbname',url,'--command',sql],env).trim();
  const fingerprintSql=readFileSync(new URL('./migration-fingerprint.sql',import.meta.url),'utf8');
  const reference=JSON.parse(query(referenceUrl,fingerprintSql));
  const remote=JSON.parse(query(remoteUrl,fingerprintSql));
  const verified=verifyBaseline(reference,remote);
  console.log(`Verified baseline: ${verified.relations} relations, ${verified.functions} functions; columns, constraints, indexes, triggers, RLS, browser grants and migration 006 data agree. PostgreSQL reference=${reference.serverMajor}, remote=${remote.serverMajor}.`);
  const exists=query(remoteUrl,"begin read only; select to_regclass('supabase_migrations.schema_migrations') is not null; rollback;")==='t';
  const applied=exists?query(remoteUrl,'begin read only; select version from supabase_migrations.schema_migrations order by version; rollback;').split('\n').filter(Boolean):[];
  const versions=migrations.map(m=>m.version);
  if(applied.some((v,i)=>versions[i]!==v))throw new Error('Unexpected migration history; no repair will be performed.');
  const missing=versions.filter(v=>!applied.includes(v));
  console.log(`Recorded versions: ${applied.join(', ') || 'none'}; verified missing history: ${missing.join(', ') || 'none'}.`);
  if(!args.includes('--record')){console.log('Read-only audit complete. No database changes.');return;}
  if(missing.length){
    const expected=readFileSync(new URL('../supabase/cli-version',import.meta.url),'utf8').trim();
    if(run('supabase',['--version'],env).trim()!==expected)throw new Error(`Supabase CLI ${expected} is required.`);
    console.log(redact(run('supabase',['migration','repair',...missing,'--status','applied',`--remote=${remoteUrl}`,'--yes'],env),remoteUrl));
  }
  const after=query(remoteUrl,'begin read only; select version from supabase_migrations.schema_migrations order by version; rollback;').split('\n').filter(Boolean);
  if(!isDeepStrictEqual(after,versions))throw new Error('Migration history did not match the verified baseline after repair.');
  console.log('Verified native migration history: 001, 002, 003, 004, 005, 006. Application tables and data were not replayed.');
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try{adopt();}catch(e){console.error(redact(e.message,process.env.SUPABASE_DB_URL));process.exitCode=1;}
}
