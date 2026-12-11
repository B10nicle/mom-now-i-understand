import { test, expect } from "@playwright/test";
import { code, gameState, mockGame } from "./qa-fixture.mjs";
for(const status of ["FINAL_RESULTS","FINISHED"]) test(`QA-06: ${status} promises no next card`,async({page})=>{
  await mockGame(page,gameState({status,question:undefined})); await page.goto(`/#/play/${code}`);
  await expect(page.getByText("Игра завершена. Спасибо за игру!")).toBeVisible();
  await expect(page.getByText("Счёт: 24",{exact:true})).toBeVisible();
  await expect(page.getByText("Место: 1",{exact:true})).toBeVisible();
  await expect(page.getByText("Ведущий откроет следующую карточку.")).toHaveCount(0);
});
