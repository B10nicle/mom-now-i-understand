import { test, expect } from "@playwright/test";
import { code, gameState, mockGame } from "./qa-fixture.mjs";
for (const width of [320,390]) for (const status of ["QUESTION_ACTIVE","FINAL_RESULTS"]) {
  test(`QA-02: 40-letter name fits ${width}px in ${status}`, async ({page}) => {
    const state=gameState({status}); state.myProfile.name="Щ".repeat(40);
    if (status === "FINAL_RESULTS") state.question=undefined;
    await mockGame(page,state); await page.setViewportSize({width,height:844});
    await page.goto(`/#/play/${code}`);
    await expect(page.getByText(state.myProfile.name,{exact:true})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const bounds=await page.locator(".meta strong").boundingBox();
    expect(bounds.x+bounds.width).toBeLessThanOrEqual(width);
  });
}
