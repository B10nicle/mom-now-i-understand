import {test,expect} from '@playwright/test';
import {connect,gameState,code} from './resilience-helper.mjs';
for(const view of ['screen','play','host'])test(`QA-63: first delayed ${view} snapshot cannot revive expired countdown`,async({page})=>{
  const state=gameState();let first=true;
  await connect(page,state,async(route,method)=>{
    if(method!=='get_snapshot'||!first)return false;first=false;
    const sampled=Date.now();state.question.deadlineAt=new Date(sampled+2250).toISOString();
    const body={...state,serverTime:new Date(sampled).toISOString()};
    await new Promise(r=>setTimeout(r,2850));await route.fulfill({json:body});return true;
  });
  await page.goto(`/#/${view}/${code}`);
  if(view==='host')await expect(page.locator('.host-controls')).toContainText('0 секунд');
  else await expect(page.getByRole('timer')).toContainText(/^0 /);
  if(view==='play')await expect(page.getByRole('button',{name:'Красный',exact:true})).toBeEnabled();
});
