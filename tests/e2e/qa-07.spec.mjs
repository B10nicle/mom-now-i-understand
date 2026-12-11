import { test, expect } from "@playwright/test";
import { code, gameState, mockGame } from "./qa-fixture.mjs";
test("QA-07: delayed snapshot cannot add seconds; new question resets clock",async({page})=>{
  const state=gameState(),control={}; await mockGame(page,state,control);
  await page.goto(`/#/play/${code}`);
  const timer=page.getByRole("timer"); await expect(timer).toBeVisible();
  control.delayNext=true;
  await expect.poll(()=>typeof control.release).toBe("function");
  const captured=Number.parseInt(await timer.innerText());
  await expect.poll(async()=>Number.parseInt(await timer.innerText())).toBeLessThanOrEqual(captured-2);
  const before=Number.parseInt(await timer.innerText());
  const response=page.waitForResponse(r=>r.url().endsWith("get_snapshot"));
  control.release();
  // Wait for that response to reach the application, not just the next paint.
  await response;
  await page.waitForTimeout(300);
  expect(Number.parseInt(await timer.innerText())).toBeLessThanOrEqual(before);
  state.question.id="next-question"; state.question.deadlineAt=new Date(Date.now()+45000).toISOString();
  state.version++;
  await expect.poll(async()=>Number.parseInt(await timer.innerText())).toBeGreaterThan(40);
});
