import {test,expect} from '@playwright/test';
import {connect,gameState,code} from './resilience-helper.mjs';
test('QA-31: lobby names do not expand a 320px shared screen',async({page})=>{
  const name='Щ'.repeat(40);await connect(page,gameState({status:'LOBBY',question:undefined,players:[{id:'p',name}]}));
  await page.setViewportSize({width:320,height:820});await page.goto(`/#/screen/${code}`);
  await expect(page.getByText(name,{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
test('QA-36: landscape phone fits the timer and all four buttons without scrolling',async({page})=>{
  await connect(page);await page.setViewportSize({width:667,height:375});await page.goto(`/#/play/${code}`);
  await expect(page.locator('.remote button')).toHaveCount(4);
  for(const node of [page.getByRole('timer'),...await page.locator('.remote button').all()]){
    const b=await node.boundingBox();expect(b.y).toBeGreaterThanOrEqual(0);expect(b.y+b.height).toBeLessThanOrEqual(375);
  }
});
test('QA-39/40: narrow shared screen has separate title/timer and contained image retry',async({page})=>{
  const state=gameState({round:2});state.question.options=[{image:'missing'},...state.question.options.slice(1)];
  await connect(page,state);await page.route('**/art/missing.svg',r=>r.fulfill({status:404,body:'missing'}));
  await page.setViewportSize({width:320,height:820});await page.goto(`/#/screen/${code}`);
  const title=page.getByRole('heading',{name:'Найди картинку!'}),timer=page.getByRole('timer');
  await expect(title).toBeVisible();const h=await title.boundingBox(),t=await timer.boundingBox();
  expect(t.y+t.height).toBeLessThanOrEqual(h.y);
  const button=page.getByRole('button',{name:'Загрузить иллюстрацию ещё раз'});await expect(button).toBeVisible();
  const b=await button.boundingBox(),tile=await page.locator('.answers article').first().boundingBox();
  expect(b.x).toBeGreaterThanOrEqual(tile.x);expect(b.x+b.width).toBeLessThanOrEqual(tile.x+tile.width);
});
