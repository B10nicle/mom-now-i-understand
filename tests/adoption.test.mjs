import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyBaseline, differences, verifyPreviewTarget, adopt } from '../scripts/adopt-migrations.mjs';
const reference={schema:{relations:{'public.rooms':{rls:true}},functions:{'public.get_snapshot(text)':{securityDefiner:true,access:{anon:false,authenticated:true}}}},data006Valid:true};
test('baseline adoption rejects changed function authorization, missing objects and unapplied data fixes',()=>{
  const changed=structuredClone(reference);changed.schema.functions['public.get_snapshot(text)'].access.anon=true;
  assert.throws(()=>verifyBaseline(reference,changed),/access.anon/);
  const missing=structuredClone(reference);delete missing.schema.relations['public.rooms'];
  assert.throws(()=>verifyBaseline(reference,missing),/public.rooms/);
  assert.throws(()=>verifyBaseline(reference,{...reference,data006Valid:false}),/006 data/);
  assert.deepEqual(verifyBaseline(reference,structuredClone(reference)),{relations:1,functions:1});
});
test('schema comparison ignores catalog object ordering, reports paths without leaking values',()=>{
  assert.deepEqual(differences({b:2,a:1},{a:1,b:2}),[]);
  assert.deepEqual(differences({body:'expected private body'},{body:'different private body'}),['schema.body']);
});
test('baseline adoption refuses credentials for another Supabase project',()=>{
  verifyPreviewTarget('postgresql://postgres.preview:example@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require','preview');
  verifyPreviewTarget('postgresql://postgres:example@db.preview.supabase.co:5432/postgres?sslmode=require','preview');
  assert.throws(()=>verifyPreviewTarget('postgresql://postgres.other:example@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require','preview'),/target/);
});
test('baseline adoption cannot use a live database as its own reference',()=>{
  assert.throws(()=>adopt([],{
    SUPABASE_DB_URL:'postgresql://postgres.preview:example@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require',
    REFERENCE_DATABASE_URL:'postgresql://postgres.preview:example@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full',
  },()=>assert.fail('Must not connect before validating the reference')),/disposable local/);
});
