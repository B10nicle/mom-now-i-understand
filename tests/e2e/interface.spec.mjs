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
  const phoneTimer = await page.getByRole("timer").boundingBox();
  expect(Math.abs(phoneTimer.x + phoneTimer.width / 2 - 195)).toBeLessThan(2);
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
  const sharedTimer = await page.getByRole("timer").boundingBox();
  const questionCard = await page.locator("section.question-with-timer").boundingBox();
  const answers = await page.locator(".answers").boundingBox();
  expect(sharedTimer.x).toBeGreaterThan(questionCard.x + questionCard.width * 0.75);
  expect(sharedTimer.y + sharedTimer.height).toBeLessThan(answers.y);
  expect(sharedTimer.x + sharedTimer.width).toBeLessThan(questionCard.x + questionCard.width);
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

test('reviewed illustrations load in rounds two, three and four without review captions', async ({ page }) => {
  const state = structuredClone(initial);
  state.isHost = true;
  state.round = 2;
  state.question.prompt = { text: 'Сонца' };
  state.question.options = ['asset-27756f050e14a1cb', 'asset-3a7bd3e2360a3d29', 'asset-54f6d9fbe8ee576f', 'asset-13809668fb436386'].map(image => ({ image }));
  await mock(page, state);
  await page.goto(`/#/screen/${code}`);
  await expect(page.locator('.answers svg.illustration')).toHaveCount(4);
  await expect(page.locator('.answers')).not.toContainText('Яблык');
  await expect(page.locator('.answers svg.illustration').first()).toHaveAttribute('overflow', 'hidden');
  const clips = await page.locator('svg.illustration').evaluateAll(nodes => nodes.map(svg => {
    const rect = svg.querySelector('clipPath rect');
    const clip = svg.querySelector('clipPath');
    return {
      box: svg.getAttribute('viewBox').split(' ').map(Number),
      rect: ['x','y','width','height'].map(key => Number(rect.getAttribute(key))),
      applied: svg.querySelector('image').getAttribute('clip-path') === `url(#${clip.id})`,
      units: clip.getAttribute('clipPathUnits'),
    };
  }));
  for (const clip of clips) {
    expect(clip.rect).toEqual(clip.box);
    expect(clip.applied).toBeTruthy();
    expect(clip.units).toBe('userSpaceOnUse');
  }
  const urls = await page.locator('svg.illustration image').evaluateAll(nodes => nodes.map(n => n.href.baseVal));
  for (const url of new Set(urls)) {
    const response = await page.request.get(url);
    expect(response.ok()).toBeTruthy();
    expect(response.headers()['content-type']).toContain('image/png');
  }
  state.round = 3;
  state.question.prompt = { image: 'asset-27756f050e14a1cb' };
  state.question.options = ['Сонца','Яблык','Шкарпэткі','Аловак'].map(text => ({text}));
  state.version++;
  await expect(page.locator('.scene svg.illustration')).toHaveCount(1);
  await expect(page.locator('.answers article').first()).toContainText('Сонца');
  state.round = 4;
  state.question.prompt = { image: 'asset-79de093da969619a' };
  state.version++;
  await expect(page.locator('.scene svg.illustration image')).toHaveAttribute('href', './art/atlas-scenes-v1.png');
});

test('all 66 catalog illustrations render without an SVG sketch fallback', async ({ page }) => {
  test.setTimeout(180000);
  const { readFileSync } = await import('node:fs');
  const { reviewedArt } = await import('../../src/reviewed-art.mjs');
  const catalog=JSON.parse(readFileSync(new URL('../../content/catalog.json',import.meta.url)));
  const state={...structuredClone(initial),isHost:true,playerId:null};
  await mock(page,state);
  const checkedFiles=new Set();
  for(const [index,q] of catalog.questions.filter(q=>q.round>=3).entries()) {
    state.round=q.round;
    state.position=index%10+1;
    state.version++;
    state.question={...state.question,id:q.key,prompt:q.prompt,options:q.options.map(({text})=>({text}))};
    await page.goto(`/?art-check=${index}#/screen/${code}`);
    const picture=page.locator('.scene svg.illustration');
    await expect(picture,q.key).toHaveCount(1);
    const art=reviewedArt[q.prompt.image];
    await expect(picture.locator('image'),q.key).toHaveAttribute('href',`./art/${art.file}`);
    await expect(picture,q.key).toHaveAttribute('viewBox',art.viewBox.join(' '));
    await expect(page.locator('.scene img'),q.key).toHaveCount(0);
    const clipped=await picture.evaluate(svg=>{
      const image=svg.querySelector('image'),clip=svg.querySelector('clipPath');
      return image.getAttribute('clip-path')===`url(#${clip.id})`;
    });
    expect(clipped,q.key).toBeTruthy();
    if(!checkedFiles.has(art.file)) {
      const response=await page.request.get(`./art/${art.file}`);
      expect(response.ok(),art.file).toBeTruthy();
      expect(response.headers()['content-type']).toContain('image/png');
      checkedFiles.add(art.file);
    }
  }
  expect(checkedFiles.size).toBe(9);
});
