import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createGameClient,BrowserStorageError,SessionExpiredError} from '../src/supabase-client.mjs';
test('unavailable storage is diagnosed before attempting authentication',()=>{
  assert.throws(()=>createGameClient({url:'https://test.supabase.co',key:'public',storage:{getItem(){throw new Error('denied');}}}),BrowserStorageError);
});
test('rejected refresh preserves identity until an explicit reset',async()=>{
  let saved=JSON.stringify({access_token:'old',refresh_token:'old-refresh',expires_at:1});const calls=[];
  const client=createGameClient({url:'https://test.supabase.co',key:'public',storage:{getItem:()=>saved,setItem:(_,s)=>saved=s,removeItem:()=>saved=null},
    fetch:async(url)=>{calls.push(url);return {ok:!url.includes('token?'),status:url.includes('token?')?400:200,
      text:async()=>JSON.stringify(url.includes('token?')?{message:'refresh expired'}:{access_token:'new',refresh_token:'new-refresh',expires_at:9999999999})};}});
  await assert.rejects(client.authenticate(),SessionExpiredError);
  assert.ok(saved.includes('old-refresh'));assert.equal(calls.length,1);
  client.resetSession();await client.authenticate();assert.ok(calls[1].endsWith('/signup'));
});
