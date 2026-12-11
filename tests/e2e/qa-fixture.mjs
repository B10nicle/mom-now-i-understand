export const code = "ABCDEF12";
export function gameState(overrides = {}) {
  return {
    code, roomId: "room", gameId: "game", version: 1, round: 1, position: 1,
    status: "QUESTION_ACTIVE", isHost: true, playerId: "player",
    myProfile: { id: "player", name: "Олег", avatar: "fox" }, myScore: 24,
    myResult: { playerId: "player", name: "Олег", place: 1, score: 24, rounds: [4, 8, 12, 0] },
    question: {
      id: "question", deadlineAt: new Date(Date.now() + 30000).toISOString(),
      openedAt: new Date().toISOString(), answeredCount: 0, eligibleCount: 2, myAnswer: null,
      prompt: { text: "Дыван" },
      options: ["диван", "ковёр", "подушка", "одеяло"].map(text => ({text, label: "дыван — ковёр"})),
    },
    ...overrides,
  };
}
export async function mockGame(page, state = gameState(), control = {}) {
  await page.route("https://test.supabase.co/**", async route => {
    const url = route.request().url();
    if (url.includes("/auth/v1/signup")) return route.fulfill({ json: {
      access_token: "test-access", refresh_token: "test-refresh", expires_at: 9999999999,
    }});
    const method = url.split("/").pop();
    if (method === "get_snapshot") {
      if (control.failSnapshot) return route.fulfill({status: 503, json: {message: "Unavailable"}});
      const body = { ...structuredClone(state), serverTime: new Date().toISOString() };
      if (control.delayNext) {
        control.delayNext = false;
        await new Promise(resolve => { control.release = resolve; });
      }
      return route.fulfill({ json: body });
    }
    if (method === "get_game_history") {
      if (control.failHistory) return route.fulfill({status: 503, json: {message: "Unavailable"}});
      return route.fulfill({ json: control.history ?? [] });
    }
    if (control.failWrite) return route.fulfill({ status: 400, json: {message: "invalid recovery code"} });
    if (method === "close_question") {
      state.status = "ANSWER_REVEAL"; state.version++;
      state.question.correctSlot = 1; state.question.percentages = [0, 100, 0, 0];
    }
    if (method === "submit_answer") {
      state.question.myAnswer = route.request().postDataJSON().p_slot; state.version++;
    }
    return route.fulfill({json: {accepted: true}});
  });
  return control;
}
