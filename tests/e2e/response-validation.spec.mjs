import {test,expect} from '@playwright/test';
import {mockGame,gameState,code} from './qa-fixture.mjs';
test('QA-53: malformed history retains loaded games and recovers on retry',async({page})=>{
  await mockGame(page);
  let body=JSON.stringify([{gameId:'game',finishedAt:'2026-12-11T12:00:00Z',leaderboard:[gameState().myResult]}]);
  await page.route('**/rpc/get_game_history',route=>route.fulfill({body,contentType:'application/json'}));
  await page.goto(`/#/history/${code}`);
  const load=page.getByRole('button',{name:'Обновить историю'});
  await load.click();await expect(page.getByRole('table')).toBeVisible();
  for(const bad of ['<html>login</html>','null','{}']){
    body=bad;await load.click();await expect(page.getByRole('alert')).toContainText('некорректные данные');
    await expect(page.getByRole('table')).toBeVisible();
  }
  body='[]';await load.click();await expect(page.getByText('Завершённых игр пока нет.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
test('QA-55: malformed snapshot preserves previous screen, then accepts corrected data',async({page})=>{
  const state=gameState();await mockGame(page,state);
  await page.goto(`/#/screen/${code}`);await expect(page.locator('.answers article')).toHaveCount(4);
  state.question.options[0].text=1;
  await expect(page.getByText(/Связь потеряна/)).toBeVisible();
  await expect(page.locator('.answers article')).toHaveCount(4);
  state.question.options[0].text='исправлено';state.version++;
  await expect(page.getByText('Исправлено',{exact:true})).toBeVisible();
});
