import {test,expect} from '@playwright/test';
import {connect,gameState,code} from './resilience-helper.mjs';
const lobby=()=>gameState({status:'LOBBY',question:undefined,players:[{id:'p',name:'Олег'}]});
for(const fail of [false,true]) test(`QA-52: old room reconciliation ${fail?'failure':'success'} cannot change new room`,async({page})=>{
  const state=lobby();let release,hold=false;
  await connect(page,state,async(route,method)=>{
    const room=route.request().postDataJSON()?.p_code;
    if(method==='get_snapshot'&&room==='12345678'){await route.fulfill({json:{...lobby(),code:room,serverTime:new Date().toISOString()}});return true;}
    if(method==='start_game'){state.status='RULES';state.version++;hold=true;await route.fulfill({json:{}});return true;}
    if(method==='get_snapshot'&&hold){hold=false;await new Promise(r=>release=r);await route.fulfill(fail?{status:503,json:{}}:{json:{...state,serverTime:new Date().toISOString()}});return true;}
    return false;
  });
  try{
    await page.goto(`/#/host/${code}`);await page.getByRole('button',{name:'Начать игру'}).click();
    await expect.poll(()=>typeof release).toBe('function');
    await page.evaluate(()=>location.hash='/host/12345678');
    await expect(page.getByRole('button',{name:'Начать игру'})).toBeVisible();
    release();await page.waitForTimeout(300);
    await expect(page.getByRole('button',{name:'Начать игру'})).toBeEnabled();
    await expect(page.getByText('Лобби',{exact:false})).toBeVisible();
    await expect(page.getByText(/Связь потеряна/)).toHaveCount(0);
  }finally{release?.();}
});
test('QA-56: older failed read cannot disconnect a newer successful snapshot',async({page})=>{
  const state=lobby();let release,hold=false;
  await connect(page,state,async(route,method)=>{
    if(method==='start_game'){state.status='RULES';state.version++;hold=true;await route.fulfill({json:{}});return true;}
    if(method==='get_snapshot'&&hold){hold=false;await new Promise(r=>release=r);await route.fulfill({status:503,json:{}});return true;}
    return false;
  });
  try{
    await page.goto(`/#/host/${code}`);await page.getByRole('button',{name:'Начать игру'}).click();
    await expect.poll(()=>typeof release).toBe('function');
    await expect(page.getByRole('button',{name:'Далее',exact:true})).toBeVisible();
    release();await page.waitForTimeout(300);
    await expect(page.getByRole('button',{name:'Далее',exact:true})).toBeEnabled();
    await expect(page.getByText(/Связь потеряна/)).toHaveCount(0);
  }finally{release?.();}
});
for(const committed of [false,true]) test(`QA-59: host error clears only on confirmed transition (${committed})`,async({page})=>{
  const state=lobby();let calls=0;
  await connect(page,state,async(route,method)=>{
    if(method!=='start_game')return false;
    calls++;if(committed){state.status='RULES';state.version++;}
    await route.abort('failed');return true;
  });
  await page.goto(`/#/host/${code}`);await page.getByRole('button',{name:'Начать игру'}).click();
  if(committed){await expect(page.getByRole('button',{name:'Далее',exact:true})).toBeEnabled();await expect(page.getByRole('alert')).toHaveCount(0);}
  else {await expect(page.getByRole('alert')).toBeVisible();await page.waitForTimeout(1800);await expect(page.getByRole('alert')).toBeVisible();}
  expect(calls).toBe(1);
});
for(const committed of [false,true]) test(`QA-62: uncertain join ${committed?'opens confirmed profile':'keeps retry form'}`,async({page})=>{
  const state=gameState({playerId:committed?'player':null});let calls=0;
  await connect(page,state,async(route,method)=>{if(method!=='join_room')return false;calls++;await route.abort('failed');return true;});
  await page.goto(`/#/join/${code}`);await page.getByLabel('Имя',{exact:true}).fill('Олег');
  await page.getByRole('button',{name:'Присоединиться',exact:true}).click();
  if(committed){await expect(page).toHaveURL(new RegExp(`/play/${code}$`));await expect(page.getByRole('alert')).toHaveCount(0);}
  else {await expect(page.getByRole('alert')).toBeVisible();await expect(page.getByLabel('Имя',{exact:true})).toBeVisible();}
  expect(calls).toBe(1);
});
