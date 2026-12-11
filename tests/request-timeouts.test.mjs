import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createGameClient,RequestTimeoutError} from '../src/supabase-client.mjs';
const session={access_token:'access',refresh_token:'refresh',expires_at:9999999999};
test('hung reads and writes expire even if a transport ignores cancellation; writes are never retried',async()=>{
  let calls=0;
  const client=createGameClient({url:'https://test.supabase.co',key:'public',requestTimeoutMs:15,
    storage:{getItem:()=>JSON.stringify(session)},fetch:()=>{calls++;return new Promise(()=>{});}});
  await assert.rejects(client.snapshot('ABCDEF12'),RequestTimeoutError);
  await assert.rejects(client.start('ABCDEF12'),RequestTimeoutError);
  assert.equal(calls,2);
});
test('a stalled response body is bounded by the same deadline',async()=>{
  const client=createGameClient({url:'https://test.supabase.co',key:'public',requestTimeoutMs:15,
    storage:{getItem:()=>JSON.stringify(session)},fetch:async()=>({ok:true,text:()=>new Promise(()=>{})})});
  await assert.rejects(client.snapshot('ABCDEF12'),RequestTimeoutError);
});
test('caller cancellation still aborts the request without waiting for the timeout',async()=>{
  const controller=new AbortController();
  const client=createGameClient({url:'https://test.supabase.co',key:'public',requestTimeoutMs:10000,
    storage:{getItem:()=>JSON.stringify(session)},fetch:()=>new Promise(()=>{})});
  const pending=client.snapshot('ABCDEF12',controller.signal);controller.abort();
  await assert.rejects(pending,e=>e.name==='AbortError');
});
