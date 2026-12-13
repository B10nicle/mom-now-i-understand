import {test,expect} from '@playwright/test';
test('real Supabase: committed join and host command recover after lost HTTP responses',async({browser})=>{
  test.skip(process.env.RUN_SUPABASE_E2E!=='1','Requires the dedicated preview project');test.setTimeout(120000);
  const hc=await browser.newContext(),pc=await browser.newContext();
  try{
    const host=await hc.newPage();await host.goto('/');await host.getByRole('button',{name:'Создать комнату'}).click();
    await expect(host).toHaveURL(/#\/host\/[A-F0-9]{8}$/);const code=host.url().split('/').pop();
    const player=await pc.newPage();let joins=0,starts=0;
    await player.route('**/rest/v1/rpc/join_room',async route=>{joins++;const response=await route.fetch();expect(response.ok()).toBeTruthy();await route.abort('failed');});
    await player.goto(`/#/join/${code}`);await player.getByLabel('Имя',{exact:true}).fill('Lost response E2E');
    await player.getByRole('button',{name:'Присоединиться',exact:true}).click();
    await expect(player).toHaveURL(new RegExp(`#/play/${code}$`));await expect(player.getByText('Lost response E2E',{exact:true})).toBeVisible();
    await expect(player.getByRole('alert')).toHaveCount(0);expect(joins).toBe(1);
    await player.getByText('Восстановление на другом устройстве',{exact:true}).click();
    await player.getByRole('button',{name:'Получить новый код'}).click();await expect(player.locator('.secret')).toHaveText(/^[0-9a-f]{48}$/);
    await host.route('**/rest/v1/rpc/start_game',async route=>{starts++;const response=await route.fetch();expect(response.ok()).toBeTruthy();await route.abort('failed');});
    await expect(host.getByRole('button',{name:'Начать игру'})).toBeEnabled();await host.getByRole('button',{name:'Начать игру'}).click();
    await expect(host.getByRole('button',{name:'Далее',exact:true})).toBeEnabled();await expect(host.getByRole('alert')).toHaveCount(0);expect(starts).toBe(1);
  }finally{await hc.close();await pc.close();}
});
