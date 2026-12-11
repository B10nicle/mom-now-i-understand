import {test,expect} from '@playwright/test';
import {connect,gameState,code} from './resilience-helper.mjs';
test('QA-26: malformed invitations explain and preserve the code; pasted edge spaces are normalized',async({page})=>{
  await connect(page);
  await page.goto('/#/join/ABCDEF1');
  await expect(page.getByRole('alert')).toContainText('неверный код');
  await expect(page.getByLabel('Код комнаты',{exact:true})).toHaveValue('ABCDEF1');
  await page.getByLabel('Код комнаты',{exact:true}).fill(` ${code} `);
  await page.getByRole('button',{name:'Присоединиться',exact:true}).click();
  await expect(page).toHaveURL(new RegExp(`#/join/${code}$`));
});
test('QA-27: delayed room creation does not replace a subsequently chosen lobby',async({page})=>{
  let release;
  await connect(page,gameState(),async(route,method)=>{
    if(method!=='create_room')return false;
    await new Promise(r=>release=r);await route.fulfill({json:{code:'12345678'}});return true;
  });
  try{
    await page.goto('/');await page.getByRole('button',{name:'Создать комнату'}).click();
    await expect.poll(()=>typeof release).toBe('function');
    await page.getByLabel('Код комнаты',{exact:true}).fill(code);
    await page.getByRole('button',{name:'Присоединиться',exact:true}).click();
    await page.getByLabel('Имя',{exact:true}).fill('Не терять имя');
    const response=page.waitForResponse(r=>r.url().endsWith('create_room'));release();await response;
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(new RegExp(`#/join/${code}$`));
    await expect(page.getByLabel('Имя',{exact:true})).toHaveValue('Не терять имя');
  }finally{release?.();}
});
test('QA-27: recovery cannot navigate away from another view of the same room',async({page})=>{
  let release;await connect(page,gameState(),async(route,method)=>{
    if(method!=='recover_player')return false;
    await new Promise(r=>release=r);await route.fulfill({json:{recoveryCode:'new-code'}});return true;
  });
  try{
    await page.goto(`/#/join/${code}`);await page.getByText('Я уже играю — восстановить профиль').click();
    await page.getByLabel('Персональный код').fill('secret');await page.getByRole('button',{name:'Восстановить',exact:true}).click();
    await expect.poll(()=>typeof release).toBe('function');
    await page.evaluate(code=>location.hash=`/history/${code}`,code);
    await expect(page.getByRole('heading',{name:'История игр'})).toBeVisible();
    const response=page.waitForResponse(r=>r.url().endsWith('recover_player'));release();await response;await page.waitForTimeout(300);
    await expect(page).toHaveURL(new RegExp(`#/history/${code}$`));
  }finally{release?.();}
});
