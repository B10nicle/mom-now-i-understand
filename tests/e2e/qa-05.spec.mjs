import { test, expect } from "@playwright/test";
import { code, gameState, mockGame } from "./qa-fixture.mjs";
test("QA-05: successful empty history is distinct from initial and failed loads",async({page})=>{
  const control={failHistory:true}; await mockGame(page,gameState(),control);
  await page.goto(`/#/history/${code}`);
  const load=page.getByRole("button",{name:"Обновить историю"});
  await load.click(); await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByText("Завершённых игр пока нет.")).toHaveCount(0);
  control.failHistory=false; await load.click();
  await expect(page.getByText("Завершённых игр пока нет.")).toBeVisible();
  await expect(page.getByText(/Нажми «Обновить историю»/)).toHaveCount(0);
});
