import { test, expect } from "@playwright/test";
import { code, gameState, mockGame } from "./qa-fixture.mjs";
import { reviewedArt } from "../../src/reviewed-art.mjs";
for(const image of ["r3-sun",Object.keys(reviewedArt)[0]]) test(`QA-08: failed image ${image} has explicit recovery`,async({page})=>{
  const state=gameState({round:3}); state.question.prompt={image};
  await mockGame(page,state);
  let broken=true;
  await page.route("**/art/**",route=>broken
    ?route.fulfill({status:404,body:"missing"})
    :route.fulfill({contentType:"image/png",body:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=","base64")}));
  await page.goto(`/#/screen/${code}`);
  await expect(page.getByRole("alert")).toContainText("Не удалось загрузить иллюстрацию");
  broken=false;
  const retryResponse=page.waitForResponse(r=>r.url().includes("retry=1"));
  await page.getByRole("button",{name:"Загрузить иллюстрацию ещё раз"}).click();
  expect((await retryResponse).ok()).toBeTruthy();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator(".scene .illustration")).toBeVisible();
});
