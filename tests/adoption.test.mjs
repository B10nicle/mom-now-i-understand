import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyBaseline, differences } from '../scripts/adopt-migrations.mjs';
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
