import { test, expect } from "@playwright/test";
// Use a disposable Supabase project with preview content explicitly enabled.
// This test creates rooms and durable game history; never point it at production.
test("real Supabase: 40 cards, two clients, history, rematch and recovery", async ({
  browser,
}) => {
  test.skip(
    process.env.RUN_SUPABASE_E2E !== "1",
    "Requires a configured disposable Supabase project",
  );
  test.setTimeout(300000);
  const hostContext = await browser.newContext(),
    guestContext = await browser.newContext(),
    recoveredContext = await browser.newContext();
  try {
    const host = await hostContext.newPage();
    await host.goto("/");
    await host.getByRole("button", { name: "Создать комнату" }).click();
    await expect(host).toHaveURL(/#\/host\/[A-F0-9]{8}$/);
    const code = host.url().split("/").pop();
    const guest = await guestContext.newPage();
    await guest.goto(`/#/join/${code}`);
    await expect(guest.getByRole("combobox")).toHaveCount(0);
    await guest.getByLabel("Имя", { exact: true }).fill("Игрок E2E");
    await guest.getByRole("button", { name: "Присоединиться", exact: true }).click();
    await expect(guest).toHaveURL(new RegExp(`#/play/${code}$`));
    await expect(guest.getByText("Ты в игре!")).toBeVisible();
    await expect(guest.locator(".secret")).toBeHidden();
    await guest.getByText("Восстановление на другом устройстве", { exact: true }).click();
    const secret = await guest.locator(".secret").innerText();
    await guest.getByText("Восстановление на другом устройстве", { exact: true }).click();
    const screen = await hostContext.newPage();
    await screen.goto(`/#/screen/${code}`);
    await expect(screen.getByText("Игрок E2E", { exact: true })).toBeVisible();
    await expect(screen.locator(".roster img")).toHaveCount(0);
    await host.getByRole("button", { name: "Начать игру" }).click();
    await expect(
      screen.getByText("Правила игры", { exact: true }),
    ).toBeVisible();
    await host.getByRole("button", { name: "Далее", exact: true }).click();
    for (let round = 1; round <= 4; round++) {
      await expect(
        screen.getByText("В раунде 10 вопросов.", {
          exact: false,
        }),
      ).toBeVisible();
      await host.getByRole("button", { name: "Далее", exact: true }).click();
      for (let pos = 1; pos <= 10; pos++) {
        const remote = guest.locator(".remote button").first();
        await expect(remote).toBeEnabled();
        await remote.click();
        await expect(
          screen.getByText("Голосование завершено", { exact: true }),
        ).toBeVisible();
        await host.getByRole("button", { name: "Далее", exact: true }).click();
      }
      if (round < 4) {
        await expect(screen.getByText("Итоги раунда", { exact: true })).toBeVisible();
        await host.getByRole("button", { name: "Далее", exact: true }).click();
      } else {
        await expect(screen.getByText("Итоги раунда", { exact: true })).toHaveCount(0);
      }
    }
    await expect(
      screen.getByText("Итоги игры", { exact: true }),
    ).toBeVisible();
    await host.getByRole("button", { name: "Завершить игру" }).click();
    await expect(
      host.getByRole("button", { name: "Завершить игру" }),
    ).toHaveCount(0);
    await host.getByRole("button", { name: "Сыграть ещё раз" }).click();
    await expect(screen.getByText("Собираемся вместе")).toBeVisible();
    await expect(screen.getByText("Игрок E2E", { exact: true })).toBeVisible();
    const recovered = await recoveredContext.newPage();
    await recovered.goto(`/#/join/${code}`);
    await recovered.getByText("Я уже играю — восстановить профиль").click();
    await recovered
      .getByLabel("Персональный код", { exact: true })
      .fill(secret);
    await recovered.getByRole("button", { name: "Восстановить" }).click();
    await expect(recovered).toHaveURL(new RegExp(`#/play/${code}$`));
    await expect(recovered.getByText("Ты в игре!")).toBeVisible();
    await recovered.getByText("Восстановление на другом устройстве", { exact: true }).click();
    await expect(recovered.locator(".secret")).toHaveText(/^[0-9a-f]{48}$/);
    await expect(recovered.locator(".secret")).not.toHaveText(secret);
    await host.goto(`/#/history/${code}`);
    await host.getByRole("button", { name: "Обновить историю" }).click();
    await expect(
      host.getByRole("rowheader", { name: "Игрок E2E", exact: true }),
    ).toBeVisible();
  } finally {
    await hostContext.close();
    await guestContext.close();
    await recoveredContext.close();
  }
});
