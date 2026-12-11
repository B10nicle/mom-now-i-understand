import {test,expect} from '@playwright/test';
import {connect,gameState,code} from './resilience-helper.mjs';
test('QA-20: a stalled first snapshot becomes a retryable load error',async({page})=>{
  let release,reads=0,held=true;
  await connect(page,gameState(),async(route,method)=>{
    if(method!=='get_snapshot')return false;
    reads++;
    if(!held)return false;
    await new Promise(r=>release=r);
    await route.abort().catch(()=>{});return true;
  });
  try{
    await page.goto(`/#/screen/${code}`);
    await expect(page.getByRole('heading',{name:'Не удалось загрузить комнату'})).toBeVisible({timeout:15000});
    held=false;release?.();
    await page.getByRole('button',{name:'Повторить попытку'}).click();
    await expect(page.locator('.answers article')).toHaveCount(4);
    expect(reads).toBeGreaterThan(1);
  }finally{release?.();}
});
test('QA-28: hung start is reconciled and unlocks controls without a blind retry',async({page})=>{
  let release,writes=0;
  const state=gameState({status:'LOBBY',question:undefined,players:[{id:'p',name:'Олег'}]});
  await connect(page,state,async(route,method)=>{
    if(method!=='start_game')return false;
    writes++;await new Promise(r=>release=r);await route.abort().catch(()=>{});return true;
  });
  try{
    await page.goto(`/#/host/${code}`);
    const start=page.getByRole('button',{name:'Начать игру'});await start.click();
    await expect(start).toBeDisabled();
    await expect(page.getByRole('alert')).toContainText('не ответил вовремя',{timeout:15000});
    await expect(start).toBeEnabled();expect(writes).toBe(1);
  }finally{release?.();}
});
