import {test,expect} from '@playwright/test';
import {connect,gameState,code} from './resilience-helper.mjs';
test('QA-21: the collapsed recovery section is available during a question',async({page})=>{
  await connect(page);await page.goto(`/#/play/${code}`);
  await expect(page.getByText('Восстановление на другом устройстве',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Получить новый код'})).toBeHidden();
  await page.getByText('Восстановление на другом устройстве',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Получить новый код'})).toBeVisible();
});
test('QA-42: lost recovery response reconciles ownership and can issue a fresh code',async({page})=>{
  const state=gameState();let owned=false,attempts=[];
  await connect(page,state,async(route,method)=>{
    if(method==='recover_player'){owned=true;await route.abort('failed');return true;}
    if(method==='get_snapshot'&&!owned){await route.fulfill({status:400,json:{message:'join required'}});return true;}
    if(method==='rotate_recovery_code'){
      attempts.push(route.request().postDataJSON().p_recovery_code);
      if(attempts.length===1)await route.abort('failed');else await route.fulfill({json:{playerId:'player'}});return true;
    }return false;
  });
  await page.goto(`/#/join/${code}`);await page.getByText('Я уже играю — восстановить профиль').click();
  await page.getByLabel('Персональный код').fill('old-code');await page.getByRole('button',{name:'Восстановить',exact:true}).click();
  await expect(page).toHaveURL(new RegExp(`#/play/${code}$`));
  await page.getByText('Восстановление на другом устройстве',{exact:true}).click();
  const issue=page.getByRole('button',{name:'Получить новый код'});await issue.click();
  await expect(page.getByRole('alert')).toBeVisible();await expect(issue).toBeEnabled();await issue.click();
  await expect(page.locator('.secret')).toHaveText(/^[0-9a-f]{48}$/);
  expect(attempts).toHaveLength(2);expect(attempts[0]).toBe(attempts[1]);
});
