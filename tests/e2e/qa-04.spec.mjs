import { test, expect } from "@playwright/test";
import { code, gameState, mockGame } from "./qa-fixture.mjs";
test("QA-04: shared screen reports failure and can retry",async({page})=>{
  const control={failSnapshot:true}; await mockGame(page,gameState(),control);
  await page.goto(`/#/screen/${code}`);
  await expect(page.getByRole("heading",{name:"Не удалось загрузить комнату"})).toBeVisible();
  await expect(page.getByText("Подключаемся…",{exact:true})).toHaveCount(0);
  await expect(page.getByRole("link",{name:"На главную"})).toHaveAttribute("href","#/");
  control.failSnapshot=false;
  await page.getByRole("button",{name:"Повторить попытку"}).click();
  await expect(page.locator(".answers article")).toHaveCount(4);
  await expect(page.getByRole("button",{name:"Повторить попытку"})).toHaveCount(0);
});
