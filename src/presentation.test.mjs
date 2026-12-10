import { test } from "node:test";
import assert from "node:assert/strict";
import {
  participantCount,
  parseRoute,
  secondsLeft,
  imageUrl,
} from "./presentation.mjs";
test("Russian participant pluralization", () => {
  assert.deepEqual(
    [0, 1, 2, 5, 11, 12, 14, 21, 22, 25, 100].map(participantCount),
    [
      "0 участников",
      "1 участник",
      "2 участника",
      "5 участников",
      "11 участников",
      "12 участников",
      "14 участников",
      "21 участник",
      "22 участника",
      "25 участников",
      "100 участников",
    ],
  );
});
test("timer uses server time, ignores client clock offset and stays at zero", () => {
  assert.equal(
    secondsLeft(
      "2026-01-01T00:00:30Z",
      "2026-01-01T00:00:00Z",
      1000000,
      1004000,
    ),
    26,
  );
  assert.equal(
    secondsLeft(
      "2026-01-01T00:00:30Z",
      "2026-01-01T00:00:00Z",
      1000000,
      1100000,
    ),
    0,
  );
});
test("hash routes normalize codes and reject malformed paths", () => {
  assert.deepEqual(parseRoute("#/play/ab12cd34"), {
    view: "play",
    code: "AB12CD34",
  });
  assert.equal(parseRoute("#/screen/<script>").view, "home");
  assert.equal(parseRoute("#/host/").view, "home");
});
test("only local catalog image identifiers are accepted", () => {
  assert.equal(imageUrl("scene-zyuzya-bike"), "./art/scene-zyuzya-bike.svg");
  for (const bad of [
    "https://tracker.test/a.svg",
    "../secret",
    "data:image/svg+xml,bad",
    "<svg>",
  ])
    assert.equal(imageUrl(bad), undefined);
});

test("legacy Russian snail translation is corrected without changing other labels", async () => {
  const { answerLabel } = await import('./presentation.mjs');
  assert.equal(answerLabel('Улитка разлил чай'), 'Улитка разлила чай');
  assert.equal(answerLabel('Медведь разлил чай'), 'Медведь разлил чай');
  assert.equal(answerLabel('Слімак разліў гарбату'), 'Слімак разліў гарбату');
  assert.equal(answerLabel(), '');
});
