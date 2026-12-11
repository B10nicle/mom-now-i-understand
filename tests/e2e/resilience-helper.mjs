import {gameState,code} from './qa-fixture.mjs';
export {gameState,code};
export const auth={access_token:'access',refresh_token:'refresh',expires_at:9999999999};
export async function connect(page,state=gameState(),handler=async()=>false) {
  await page.route('https://test.supabase.co/**',async route=>{
    const url=route.request().url(),method=url.includes('/auth/v1/')?url.includes('signup')?'signup':'refresh':url.split('/').pop();
    if(await handler(route,method,state))return;
    if(method==='signup'||method==='refresh')return route.fulfill({json:auth});
    if(method==='get_snapshot')return route.fulfill({json:{...state,serverTime:new Date().toISOString()}});
    if(method==='start_game'){state.status='RULES';state.version++;state.question=undefined;}
    if(method==='submit_answer'){state.question.myAnswer=route.request().postDataJSON().p_slot;state.version++;}
    return route.fulfill({json:{accepted:true}});
  });
}
