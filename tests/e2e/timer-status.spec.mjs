import {test,expect} from '@playwright/test';
import {connect,gameState,code} from './resilience-helper.mjs';
test('QA-32/41: wall-clock jumps cannot increase the timer or exceed the initial duration',async({page})=>{
  const state=gameState({round:4});state.question.deadlineAt=new Date(Date.now()+45000).toISOString();
  await connect(page,state);await page.goto(`/#/play/${code}`);const timer=page.getByRole('timer');
  await expect(timer).toBeVisible();const first=parseInt(await timer.innerText());expect(first).toBeLessThanOrEqual(45);
  await page.evaluate(()=>{const original=Date.now;Date.now=()=>original()-10000;});
  await page.waitForTimeout(600);expect(parseInt(await timer.innerText())).toBeLessThanOrEqual(first);
});
test('QA-29/30/38: host shows closed voting, legacy question and finished phases accurately',async({page})=>{
  const state=gameState({status:'ANSWER_REVEAL',position:0});await connect(page,state);
  await page.goto(`/#/host/${code}`);await expect(page.getByText('Незачётный вопрос',{exact:false})).toBeVisible();
  await expect(page.getByText('Голосование завершено',{exact:false})).toBeVisible();
  await expect(page.getByText(/Ответили.*\d+ секунд/)).toHaveCount(0);
  state.status='FINAL_RESULTS';state.question=undefined;state.version++;
  await expect(page.getByText('Что это значит? · Итоги игры')).toBeVisible();
  state.status='FINISHED';state.version++;await expect(page.getByText('Что это значит? · Игра завершена')).toBeVisible();
});
