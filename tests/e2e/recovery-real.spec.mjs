import {test,expect} from '@playwright/test';
test('real Supabase: recovery-code rotation survives a lost response and invalidates the old code',async({browser})=>{
  test.skip(process.env.RUN_SUPABASE_E2E!=='1','Requires the dedicated preview project');test.setTimeout(120000);
  const hc=await browser.newContext(),pc=await browser.newContext(),rc=await browser.newContext();
  try{
    const host=await hc.newPage();await host.goto('/');await host.getByRole('button',{name:'Создать комнату'}).click();
    await expect(host).toHaveURL(/#\/host\/[A-F0-9]{8}$/);const code=host.url().split('/').pop();
    const player=await pc.newPage();await player.goto(`/#/join/${code}`);await player.getByLabel('Имя',{exact:true}).fill('Recovery E2E');
    await player.getByRole('button',{name:'Присоединиться',exact:true}).click();await expect(player).toHaveURL(new RegExp(`#/play/${code}$`));
    await player.getByText('Восстановление на другом устройстве',{exact:true}).click();const old=await player.locator('.secret').innerText();
    await player.route('**/rest/v1/rpc/rotate_recovery_code',async route=>{
      const response=await route.fetch();expect(response.ok()).toBeTruthy();await route.abort('failed');
    });
    await player.getByRole('button',{name:'Обновить код'}).click();await expect(player.getByRole('alert')).toBeVisible();
    await player.unroute('**/rest/v1/rpc/rotate_recovery_code');await player.getByRole('button',{name:'Обновить код'}).click();
    await expect(player.locator('.secret')).not.toHaveText(old);const fresh=await player.locator('.secret').innerText();
    const recovered=await rc.newPage();await recovered.goto(`/#/join/${code}`);await recovered.getByText('Я уже играю — восстановить профиль').click();
    await recovered.getByLabel('Персональный код').fill(old);await recovered.getByRole('button',{name:'Восстановить',exact:true}).click();
    await expect(recovered.getByRole('alert')).toContainText('Код восстановления неверен');
    await recovered.getByLabel('Персональный код').fill(fresh);await recovered.getByRole('button',{name:'Восстановить',exact:true}).click();
    await expect(recovered).toHaveURL(new RegExp(`#/play/${code}$`));await expect(recovered.getByText('Recovery E2E',{exact:true})).toBeVisible();
  }finally{await hc.close();await pc.close();await rc.close();}
});
