import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { validateCatalog, catalogSql } from "../scripts/catalog-lib.mjs";
const catalog = JSON.parse(
  readFileSync(new URL("../content/catalog.json", import.meta.url)),
);
test("catalog supplies two complete games with unique editable drafts", () => {
  validateCatalog(catalog);
  for (let round = 1; round <= 4; round++)
    for (const [difficulty, minimum] of [
      ["EASY", 6],
      ["MEDIUM", 10],
      ["HARD", 6],
    ])
      assert.ok(
        catalog.questions.filter(
          (q) => q.round === round && q.difficulty === difficulty,
        ).length >= minimum,
      );
  for (const q of catalog.questions) {
    assert.equal(q.review.status, "DRAFT");
    for (const image of [q.prompt, ...q.options]
      .map((o) => o.image)
      .filter(Boolean))
      assert.ok(
        existsSync(new URL(`../public/art/${image}.svg`, import.meta.url)),
        image,
      );
  }
});
test("publication requires real review evidence, translations and scene review", () => {
  const copy = structuredClone(catalog);
  copy.questions[0].review.status = "APPROVED";
  assert.throws(() => validateCatalog(copy), /Approval requires/);
});
test("catalog export is transactional, versioned and does not overwrite snapshots", () => {
  const sql = catalogSql(catalog);
  assert.ok(
    sql.includes(
      "on conflict(language_pack,content_key,content_version) do nothing",
    ),
  );
  assert.ok(sql.includes("begin;") && sql.includes("commit;"));
  assert.equal((sql.match(/insert into public.questions/g) || []).length, 154);
});
test("rejected scenes remain excluded", () => {
  const rejected = JSON.parse(
    readFileSync(new URL("../content/rejected-scenes.json", import.meta.url)),
  );
  for (const item of rejected)
    assert.ok(!catalog.questions.some((q) => q.key.includes(item.id)));
});
