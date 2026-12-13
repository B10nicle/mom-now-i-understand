import {test,expect} from '@playwright/test';
import {connect,gameState,code,auth} from './resilience-helper.mjs';
import {mockGame} from './qa-fixture.mjs';
import {reviewedArt} from '../../src/reviewed-art.mjs';
for(const name of ['Участник '+'😀'.repeat(16)+'X','Я'.repeat(40),'😀'.repeat(40)])test(`QA-58: name ${name.slice(0,2)} with ${Array.from(name).length} code points is sent unchanged`,async({page})=>{
  let received;await connect(page,gameState(),async(route,method)=>{if(method!=='join_room')return false;received=route.request().postDataJSON().p_name;await route.fulfill({json:{}});return true;});
  await page.goto(`/#/join/${code}`);await page.getByLabel('Имя',{exact:true}).fill(name);
  await page.getByRole('button',{name:'Присоединиться',exact:true}).click();
  await expect.poll(()=>received).toBe(name);
});
test('QA-58: 41 characters remain editable with an explicit error and no write',async({page})=>{
  await connect(page);await page.goto(`/#/join/${code}`);
  const name=page.getByLabel('Имя',{exact:true});await name.fill('Я'.repeat(41));
  await expect(name).toHaveValue('Я'.repeat(41));await expect(page.getByRole('alert')).toContainText('40 символов');
  await expect(page.getByRole('button',{name:'Присоединиться',exact:true})).toBeDisabled();
});
test('QA-61: shared session expiry directs the host without exposing private controls',async({page})=>{
  await page.addInitScript(auth=>localStorage.setItem('mom-game-session:https://test.supabase.co',JSON.stringify({...auth,expires_at:1})),auth);
  await connect(page,gameState(),async(route,method)=>{if(method!=='refresh')return false;await route.fulfill({status:400,json:{message:'expired'}});return true;});
  await page.goto(`/#/screen/${code}`);
  await expect(page.getByRole('heading',{name:'Сессия истекла'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Открыть пульт ведущего'})).toHaveAttribute('href',`#/host/${code}`);
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(page.getByText('Восстановить доступ')).toHaveCount(0);
});
for(const width of [360,390,430])test(`QA-64: player score breakdown is hidden between rounds at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:844});
  const state=gameState({status:'ROUND_RESULTS',question:undefined});await mockGame(page,state);
  await page.goto(`/#/play/${code}`);await expect(page.getByText(/По раундам:/)).toBeVisible();
  state.status='ROUND_INTRO';state.round=2;state.version++;
  await expect(page.getByRole('heading',{name:'Смотри на общий экран'})).toBeVisible();
  await expect(page.getByText(/По раундам:|Счёт:|Место:/)).toHaveCount(0);
  state.status='FINAL_RESULTS';state.version++;
  await expect(page.getByText(/По раундам:/)).toBeVisible();
});
test('QA-57: image failure resets for a new question, but reveal keeps its loaded image',async({page})=>{
  const state=gameState({round:2});const ids=Object.keys(reviewedArt).slice(0,4);
  state.question.options=ids.map(image=>({image}));let broken=true,requests=0;
  await mockGame(page,state);
  await page.route('**/art/**',async route=>{requests++;if(broken)return route.fulfill({status:503,body:'missing'});return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>'});});
  await page.goto(`/#/screen/${code}`);await expect(page.getByRole('button',{name:'Загрузить иллюстрацию ещё раз'})).toHaveCount(4);
  const failedRequests=requests;broken=false;state.question.id='next';state.version++;
  await expect(page.getByRole('button',{name:'Загрузить иллюстрацию ещё раз'})).toHaveCount(0);
  await expect.poll(()=>requests).toBeGreaterThan(failedRequests);const loaded=requests;
  state.status='ANSWER_REVEAL';state.version++;state.question.correctSlot=0;
  await expect(page.getByText('Голосование завершено',{exact:true})).toBeVisible();
  expect(requests).toBe(loaded);
});
