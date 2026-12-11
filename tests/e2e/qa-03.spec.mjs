import { test, expect } from "@playwright/test";
import { code, gameState, mockGame } from "./qa-fixture.mjs";
test("QA-03: successful polling clears a transient read failure",async({page})=>{
  const control={failSnapshot:true}; await mockGame(page,gameState(),control);
  await page.goto(`/#/play/${code}`);
  await expect(page.locator(".notice.error")).toBeVisible();
  control.failSnapshot=false;
  await expect(page.locator(".remote button")).toHaveCount(4);
  await expect(page.locator(".notice.error")).toHaveCount(0);
});
test("QA-03: reconciliation preserves an actual mutation error",async({page})=>{
  const state=gameState(); const control={failWrite:true}; await mockGame(page,state,control);
  await page.goto(`/#/play/${code}`);
  await page.locator(".remote button").first().click();
  await expect(page.getByRole("alert")).toHaveText("Код восстановления неверен или уже использован.");
  await expect(page.getByRole("timer")).toBeVisible();
});
