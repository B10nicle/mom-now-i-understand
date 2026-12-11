import {test,expect} from '@playwright/test';
import {connect,gameState,code} from './resilience-helper.mjs';
for(const accepted of [true,false])test(`QA-22/24: lost or rejected write is reconciled (${accepted})`,async({page})=>{
  const state=gameState();let writes=0;
  await connect(page,state,async(route,method)=>{
    if(method!=='submit_answer')return false;
    writes++;state.version++;
    if(accepted){state.question.myAnswer=0;await route.abort('failed');}
    else {state.status='ANSWER_REVEAL';state.question.correctSlot=1;state.question.percentages=[0,100,0,0];
      await route.fulfill({status:400,json:{message:'voting closed'}});}
    return true;
  });
  await page.goto(`/#/play/${code}`);const buttons=page.locator('.remote button');await buttons.first().click();
  if(accepted){
    await expect(buttons.first()).toHaveAttribute('aria-pressed','true');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByText('Проверить отправку выбранного ответа')).toHaveCount(0);
  }else{
    await expect(page.getByRole('alert')).toContainText('Голосование уже закрыто');
    for(const button of await buttons.all())await expect(button).toHaveAttribute('aria-pressed','false');
    expect(await buttons.nth(1).evaluate(n=>getComputedStyle(n).opacity)).toBe('1');
  }
  expect(writes).toBe(1);
});
