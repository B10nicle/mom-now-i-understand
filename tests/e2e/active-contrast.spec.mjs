import {test,expect} from '@playwright/test';
import {connect,code} from './resilience-helper.mjs';
test('QA-23: active text meets 4.5:1 and green matches the empty phone button',async({browser})=>{
  const screen=await browser.newPage({viewport:{width:390,height:844}}),phone=await browser.newPage();
  try{
    await connect(screen);await connect(phone);await screen.goto(`/#/screen/${code}`);await phone.goto(`/#/play/${code}`);
    const answer=screen.locator('.answers article').nth(3),button=phone.locator('.remote button').nth(3);
    await expect(answer).toBeVisible();await expect(button).toBeVisible();
    const colors=await answer.evaluate(n=>({fg:getComputedStyle(n).color,bg:getComputedStyle(n).backgroundColor}));
    expect(await button.evaluate(n=>getComputedStyle(n).backgroundColor)).toBe(colors.bg);
    const luminance=rgb=>rgb.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
    const f=luminance(colors.fg),b=luminance(colors.bg);expect((Math.max(f,b)+.05)/(Math.min(f,b)+.05)).toBeGreaterThanOrEqual(4.5);
    await expect(button).toHaveText('');
  }finally{await screen.close();await phone.close();}
});
