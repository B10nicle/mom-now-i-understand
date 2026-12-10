import { test, expect } from "@playwright/test";
// Use a disposable Supabase project with preview content explicitly enabled.
// This test creates rooms and durable game history; never point it at production.
test("real Supabase: 44 cards, two clients, history, rematch and recovery", async ({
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
    await host.getByRole("button", { name: "Стварыць пакой" }).click();
    await expect(host).toHaveURL(/#\/host\/[A-F0-9]{8}$/);
    const code = host.url().split("/").pop();
    const guest = await guestContext.newPage();
    await guest.goto(`/#/join/${code}`);
    await guest.getByLabel("Имя", { exact: true }).fill("Игрок E2E");
    await guest.getByRole("button", { name: "Далучыцца", exact: true }).click();
    const secret = await guest.locator(".secret").innerText();
    await guest
      .getByRole("button", { name: "Код сохранён — открыть пульт" })
      .click();
    await expect(guest.getByText("Ты ў гульні!")).toBeVisible();
    const screen = await hostContext.newPage();
    await screen.goto(`/#/screen/${code}`);
    await expect(screen.getByText("Игрок E2E", { exact: true })).toBeVisible();
    await host.getByRole("button", { name: "Пачаць гульню" }).click();
    await expect(
      screen.getByText("Правілы гульні", { exact: true }),
    ).toBeVisible();
    await host.getByRole("button", { name: "Далей", exact: true }).click();
    for (let round = 1; round <= 4; round++) {
      await expect(
        screen.getByText("Сначала «Размінка», затем 10 вопросов.", {
          exact: false,
        }),
      ).toBeVisible();
      await host.getByRole("button", { name: "Далей", exact: true }).click();
      for (let pos = 0; pos <= 10; pos++) {
        const remote = guest.locator(".remote button").first();
        await expect(remote).toBeEnabled();
        await remote.click();
        await expect(
          screen.getByText("Галасаванне завершана", { exact: true }),
        ).toBeVisible();
        await host.getByRole("button", { name: "Далей", exact: true }).click();
      }
      await expect(
        screen.getByText("Вынікі раўнда", { exact: true }),
      ).toBeVisible();
      await host.getByRole("button", { name: "Далей", exact: true }).click();
    }
    await expect(
      screen.getByText("Вынікі гульні", { exact: true }),
    ).toBeVisible();
    await host.getByRole("button", { name: "Завяршыць гульню" }).click();
    await expect(
      host.getByRole("button", { name: "Завяршыць гульню" }),
    ).toHaveCount(0);
    await host.getByRole("button", { name: "Гуляць яшчэ раз" }).click();
    await expect(screen.getByText("Збіраемся разам")).toBeVisible();
    await expect(screen.getByText("Игрок E2E", { exact: true })).toBeVisible();
    const recovered = await recoveredContext.newPage();
    await recovered.goto(`/#/join/${code}`);
    await recovered.getByText("Я уже играю — восстановить профиль").click();
    await recovered
      .getByLabel("Персональный код", { exact: true })
      .fill(secret);
    await recovered.getByRole("button", { name: "Аднавіць" }).click();
    await expect(recovered.locator(".secret")).not.toHaveText(secret);
    await recovered
      .getByRole("button", { name: "Код сохранён — открыть пульт" })
      .click();
    await expect(recovered.getByText("Ты ў гульні!")).toBeVisible();
    await host.goto(`/#/history/${code}`);
    await host.getByRole("button", { name: "Абнавіць гісторыю" }).click();
    await expect(
      host.getByRole("rowheader", { name: "Игрок E2E", exact: true }),
    ).toBeVisible();
  } finally {
    await hostContext.close();
    await guestContext.close();
    await recoveredContext.close();
  }
});
