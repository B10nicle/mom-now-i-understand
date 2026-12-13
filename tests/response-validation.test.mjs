import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createGameClient,InvalidResponseError} from '../src/supabase-client.mjs';
function client(body){return createGameClient({url:'https://test.supabase.co',key:'public',storage:{getItem:()=>JSON.stringify({access_token:'token',refresh_token:'refresh',expires_at:9999999999})},fetch:async()=>({ok:true,status:200,text:async()=>body})});}
test('QA-53: history accepts arrays and rejects HTML/null/objects and malformed rows',async()=>{
  assert.deepEqual(await client('[]').history('ABCDEF12'),[]);
  for(const body of ['<html>login</html>','null','{}','[null]','[{"gameId":"x","finishedAt":"bad","leaderboard":[]}]']) {
    await assert.rejects(client(body).history('ABCDEF12'),InvalidResponseError);
  }
});
test('QA-55: malformed question fields are rejected before reaching React',async()=>{
  for (const tile of [{text:1},{text:'  '},{image:'ok',label:12}]) {
    await assert.rejects(client(JSON.stringify({question:{prompt:{text:'valid'},options:[tile,...Array(3).fill({text:'ok'})]}})).snapshot('ABCDEF12'),InvalidResponseError);
  }
});

test('player snapshots accept intentionally omitted prompt/options',async()=>{
  const value={isHost:false,question:{id:'question',myAnswer:null}};
  assert.deepEqual(await client(JSON.stringify(value)).snapshot('ABCDEF12'),value);
});
