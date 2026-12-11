import { test, expect } from "@playwright/test";
import { code, gameState, mockGame } from "./qa-fixture.mjs";
test("QA-10: every small reveal caption has at least 4.5:1 contrast",async({page})=>{
  const state=gameState({status:"ANSWER_REVEAL"});
  state.question.correctSlot=1;state.question.percentages=[0,100,0,0];
  await mockGame(page,state);await page.goto(`/#/screen/${code}`);
  await expect(page.locator(".answers small")).toHaveCount(4);
  const ratios=await page.locator(".answers small").evaluateAll(nodes=>{
    const luminance=rgb=>rgb.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{
      v/=255;return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4;
    }).reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i],0);
    return nodes.map(node=>{
      const foreground=luminance(getComputedStyle(node).color);
      const background=luminance(getComputedStyle(node.closest("article")).backgroundColor);
      return (Math.max(foreground,background)+0.05)/(Math.min(foreground,background)+0.05);
    });
  });
  for(const ratio of ratios)expect(ratio).toBeGreaterThanOrEqual(4.5);
});
