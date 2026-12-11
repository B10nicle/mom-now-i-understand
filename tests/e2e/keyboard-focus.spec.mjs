import {test,expect} from '@playwright/test';
import {connect,gameState,code} from './resilience-helper.mjs';
test('QA-33: keyboard start restores focus to the next host action',async({page})=>{
  await connect(page,gameState({status:'LOBBY',question:undefined,players:[{id:'p',name:'Олег'}]}));
  await page.goto(`/#/host/${code}`);const start=page.getByRole('button',{name:'Начать игру'});
  await start.focus();await start.press('Enter');
  await expect(page.getByRole('button',{name:'Далее',exact:true})).toBeFocused();
});
test('QA-33: keyboard answer restores visible focus to the question context',async({page})=>{
  await connect(page);await page.goto(`/#/play/${code}`);const first=page.locator('.remote button').first();
  await first.focus();await first.press('Enter');
  await expect(first).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('heading',{name:'Вопрос 1/10',exact:true})).toBeFocused();
  await expect(page.getByText('Ответ принят',{exact:true})).toHaveCount(0);
});
