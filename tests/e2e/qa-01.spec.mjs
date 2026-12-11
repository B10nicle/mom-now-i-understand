import { test, expect } from "@playwright/test";
import { code, gameState, mockGame } from "./qa-fixture.mjs";
test("QA-01: host closes voting and the player's countdown disappears", async ({ browser }) => {
  const hostContext = await browser.newContext(), playerContext = await browser.newContext();
  try {
    const host = await hostContext.newPage(), player = await playerContext.newPage();
    const state = gameState();
    await mockGame(host, state); await mockGame(player, state);
    await host.goto(`/#/host/${code}`); await player.goto(`/#/play/${code}`);
    await expect(player.getByRole("timer")).toBeVisible();
    await host.getByRole("button", {name: "Завершить голосование"}).click();
    await expect(player.getByText("Голосование завершено", {exact:true})).toBeVisible();
    await expect(player.getByRole("timer")).toHaveCount(0);
    for (const button of await player.locator(".remote button").all()) await expect(button).toBeDisabled();
  } finally { await hostContext.close(); await playerContext.close(); }
});
test("QA-01: zero is still a soft deadline while voting is open", async ({page}) => {
  const state = gameState(); state.question.deadlineAt = new Date(Date.now() - 60000).toISOString();
  await mockGame(page, state); await page.goto(`/#/play/${code}`);
  await expect(page.getByRole("timer")).toHaveText("0 секунд");
  await expect(page.locator(".remote button").first()).toBeEnabled();
});
