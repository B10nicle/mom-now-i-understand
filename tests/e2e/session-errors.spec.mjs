import {test,expect} from '@playwright/test';
import {connect,auth} from './resilience-helper.mjs';
test('QA-35: blocked localStorage is explained as a browser storage problem',async({page})=>{
  await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Denied','SecurityError');}}));
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Разреши хранение данных'})).toBeVisible();
  await expect(page.getByText('Не удалось прочитать настройки подключения.')).toHaveCount(0);
});
test('QA-34: expired refresh is explained and new identity requires explicit action',async({page})=>{
  let signups=0;
  await page.addInitScript(auth=>{if(!sessionStorage.getItem('seeded')){localStorage.setItem('mom-game-session:https://test.supabase.co',JSON.stringify({...auth,expires_at:1}));sessionStorage.setItem('seeded','yes');}},auth);
  await connect(page,undefined,async(route,method)=>{
    if(method==='signup'){signups++;return false;}
    if(method==='refresh'){await route.fulfill({status:400,json:{message:'expired refresh'}});return true;}return false;
  });
  await page.goto('/');await page.getByRole('button',{name:'Создать комнату'}).click();
  await expect(page.getByRole('heading',{name:'Сессия истекла'})).toBeVisible();expect(signups).toBe(0);
  await page.getByRole('button',{name:'Начать новую сессию'}).click();
  await expect(page.getByRole('heading',{name:'Сессия истекла'})).toHaveCount(0);
  await page.getByRole('button',{name:'Создать комнату'}).click();await expect.poll(()=>signups).toBe(1);
});
