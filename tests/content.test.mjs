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
      ["EASY", 4],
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
test("scene approval cannot bypass illustration review by omitting its record", () => {
  // Synthetic evidence belongs only to this fixture; the source catalog is unchanged.
  const copy = structuredClone(catalog);
  const scene = copy.questions.find(q => q.round === 4);
  scene.review = {
    status: "APPROVED",
    reviewer: "Test reviewer fixture",
    reference: "test:illustration-review",
  };
  scene.artReview = "APPROVED";
  delete scene.illustration;
  assert.throws(() => validateCatalog(copy), /illustration review/);
  scene.illustration = { status: "DRAFT" };
  assert.throws(() => validateCatalog(copy), /illustration review/);
  scene.illustration.status = "APPROVED";
  assert.doesNotThrow(() => validateCatalog(copy));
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

test('all 154 cards match separate editorial meaning references and use complete artwork', async () => {
  const { auditContent } = await import('../scripts/audit-content.mjs');
  const report = auditContent(catalog);
  assert.deepEqual(report.rounds,[44,44,44,22]);
  assert.equal(report.completeImages,66);
  assert.equal(report.formalPending,154);
  assert.equal(report.productionReady,false);
});
test('full-content audit catches a wrong meaning even when option structure is valid', async () => {
  const { auditContent } = await import('../scripts/audit-content.mjs');
  const copy=structuredClone(catalog);
  copy.questions[0].correctSlot=1;
  assert.throws(()=>auditContent(copy));
});

test('QA-54/55: export rejects malformed and visually ambiguous options with field context', () => {
  function reject(round, mutate, field) {
    const copy = structuredClone(catalog);
    const q = copy.questions.find(q => q.round === round);
    mutate(q);
    assert.throws(() => catalogSql(copy), error => error.message.includes(`${q.key}:${q.version}`) && error.message.includes(field));
  }
  for (const round of [1,3,4]) reject(round, q => {
    q.options[0].image = q.options[1].image = 'asset-27756f050e14a1cb';
  }, 'options[0].image');
  reject(1,q=>q.options[0].text=1,'options[0].text');
  reject(1,q=>q.prompt.text='  ','prompt.text');
  reject(1,q=>{delete q.options[0].text;q.options[0].image='r3-sun';},'options[0].text');
  reject(3,q=>delete q.prompt.image,'prompt.image');
  reject(2,q=>q.options[1].image=q.options[0].image,'Repeated options');
  reject(1,q=>q.options[1].text=` ${q.options[0].text.toUpperCase()} `,'Repeated options');
  reject(1,q=>q.options[0].label=123,'options[0].label');
});
