import { test, expect } from "@playwright/test";
const code = "ABCDEF12";
const initial = {
  code,
  roomId: "room",
  gameId: "game",
  version: 1,
  round: 1,
  position: 1,
  status: "QUESTION_ACTIVE",
  isHost: false,
  playerId: "player",
  myProfile: { id: "player", name: "Олег", avatar: "fox" },
  myScore: 0,
  myResult: { playerId: "player", name: "Олег", place: 1, score: 0, rounds: [0, 0, 0, 0] },
  contentPreview: true,
  serverTime: new Date().toISOString(),
  question: {
    id: "question",
    deadlineAt: new Date(Date.now() - 60000).toISOString(),
    openedAt: new Date().toISOString(),
    answeredCount: 0,
    eligibleCount: 2,
    myAnswer: null,
  },
};
async function mock(page, state, actions = []) {
  await page.route("https://test.supabase.co/**", async (route) => {
    const url = route.request().url();
    const method = url.split("/").pop();
    if (url.includes("/auth/v1/signup"))
      return route.fulfill({
        json: {
          access_token: "test-access",
          refresh_token: "test-refresh",
          expires_at: 9999999999,
        },
      });
    if (method === "get_snapshot")
      return route.fulfill({
        json: { ...state, serverTime: new Date().toISOString() },
      });
    actions.push({ method, body: route.request().postDataJSON() });
    if (method === "submit_answer") {
      state.question.myAnswer = route.request().postDataJSON().p_slot;
      state.version++;
    }
    return route.fulfill({ json: { accepted: true } });
  });
}
test("phone shows four empty colors, accepts overtime and locks one answer", async ({
  page,
}) => {
  const state = structuredClone(initial),
    actions = [];
  await mock(page, state, actions);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/#/play/${code}`);
  await expect(page.getByRole("heading", { name: "Мама, теперь я понимаю белорусский язык!" })).toHaveCount(0);
  await expect(page.getByText(/Пробный каталог:/)).toHaveCount(0);
  await expect(page.getByText(/^Счёт:/)).toHaveCount(0);
  await expect(page.getByText(/^Место:/)).toHaveCount(0);
  await expect(page.getByText("Выбери цвет ответа на общем экране")).toHaveCount(0);
  await expect(page.getByRole("timer")).toHaveText("0 секунд");
  await expect(page.getByText("Время вышло — отвечать ещё можно.")).toHaveCount(0);
  const buttons = page.locator(".remote button");
  await expect(buttons).toHaveCount(4);
  for (const button of await buttons.all()) await expect(button).toHaveText("");
  await buttons.nth(1).click();
  await expect(page.getByText("Ответ принят", { exact: true })).toHaveCount(0);
  await expect(buttons.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(buttons.nth(0)).toHaveAttribute("aria-pressed", "false");
  await expect(buttons.nth(0)).toBeDisabled();
  expect(actions.filter((a) => a.method === "submit_answer")).toEqual([
    {
      method: "submit_answer",
      body: { p_code: code, p_question_id: "question", p_slot: 1 },
    },
  ]);
  await expect(page.locator(".prompt")).toHaveCount(0);
});
test("shared screen has content without private controls or early answers", async ({
  page,
}) => {
  const state = { ...structuredClone(initial), isHost: true, playerId: null };
  state.question.prompt = { text: "Дыван" };
  state.question.options = [
    { text: "диван" },
    { text: "ковёр" },
    { text: "воздушный шар" },
    { text: "одеяло" },
  ];
  await mock(page, state);
  await page.goto(`/#/screen/${code}`);
  await expect(page.getByRole("heading", { name: "Мама, теперь я понимаю белорусский язык!" })).toHaveCount(0);
  await expect(page.getByText(/Пробный каталог:/)).toHaveCount(0);
  await expect(page.getByText("Время вышло — отвечать ещё можно.")).toHaveCount(0);
  await expect(page.getByText("Дыван", { exact: true })).toBeVisible();
  await expect(page.getByText("Воздушный шар", { exact: true })).toBeVisible();
  await expect(page.getByText("Ковёр", { exact: true })).toBeVisible();
  await expect(page.getByRole("timer")).toHaveText("0 секунд");
  await expect(page.getByText("Ответили 0/2", { exact: true })).toBeVisible();
  await expect(page.locator(".answers article")).toHaveCount(4);
  await expect(
    page.getByRole("button", { name: "Завершить голосование" }),
  ).toHaveCount(0);
  await expect(page.getByText("Правильный ответ")).toHaveCount(0);
  await expect(page.locator(".secret")).toHaveCount(0);
});
test("reveal shows correct answer and Belarusian captions without repeating Russian", async ({
  page,
}) => {
  const state = {
    ...structuredClone(initial),
    isHost: true,
    status: "ANSWER_REVEAL",
  };
  state.question = {
    ...state.question,
    prompt: { text: "Дыван" },
    correctSlot: 1,
    percentages: [0, 100, 0, 0],
    options: [
      { text: "Диван", label: "канапа — диван" },
      { text: "Ковёр", label: "дыван — ковёр" },
      { text: "Подушка", label: "падушка — подушка" },
      { text: "Одеяло", label: "коўдра — одеяло" },
    ],
  };
  await mock(page, state);
  await page.goto(`/#/screen/${code}`);
  await expect(page.getByText("100% · Правильный ответ")).toBeVisible();
  await expect(page.locator(".answer-label")).toHaveCount(4);
  await expect(page.locator(".answer-label")).toHaveText(["Канапа", "Дыван", "Падушка", "Коўдра"]);
});
test("player cannot render private host screen", async ({ page }) => {
  await mock(page, structuredClone(initial));
  await page.goto(`/#/host/${code}`);
  await expect(page.getByText("Нет доступа")).toBeVisible();
  await expect(page.locator(".host-controls")).toHaveCount(0);
});
