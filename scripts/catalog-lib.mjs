export function validateCatalog(catalog) {
  if (
    catalog.schemaVersion !== 1 ||
    catalog.languagePack !== "be-ru" ||
    !Array.isArray(catalog.questions)
  )
    throw new Error("Unsupported catalog");
  const ids = new Set();
  for (const q of catalog.questions) {
    const id = `${q.key}:${q.version}`;
    if (
      !/^[a-z0-9-]+$/.test(q.key) ||
      !Number.isInteger(q.version) ||
      q.version < 1 ||
      ids.has(id)
    )
      throw new Error(`Invalid/duplicate key ${id}`);
    ids.add(id);
    if (
      ![1, 2, 3, 4].includes(q.round) ||
      !["EASY", "MEDIUM", "HARD"].includes(q.difficulty)
    )
      throw new Error(`Invalid round/difficulty ${id}`);
    if (
      !Number.isInteger(q.correctSlot) ||
      q.correctSlot < 0 ||
      q.correctSlot > 3 ||
      q.options.length !== 4
    )
      throw new Error(`Invalid options ${id}`);
    if (new Set(q.options.map((o) => o.text || o.image)).size !== 4)
      throw new Error(`Repeated options ${id}`);
    if (
      ![q.prompt, ...q.options].every(
        (o) =>
          (o.text || o.image) && (!o.image || /^[a-z0-9-]+$/.test(o.image)),
      )
    )
      throw new Error(`Invalid content ${id}`);
    if (q.round === 2 && !q.options.every((o) => o.image && !o.text))
      throw new Error(`Round 2 must contain unlabelled images ${id}`);
    if (q.round >= 3 && !q.prompt.image)
      throw new Error(`Missing prompt image ${id}`);
    if (!["DRAFT", "APPROVED", "REJECTED"].includes(q.review?.status))
      throw new Error(`Missing review ${id}`);
    if (
      q.review.status === "APPROVED" &&
      (!q.review.reviewer?.trim() ||
        !q.review.reference?.trim() ||
        !q.options.every((o) => o.label?.trim()) ||
        ((q.prompt.image || q.options.some((o) => o.image)) &&
          q.artReview !== "APPROVED") ||
        ((q.round === 4 || q.illustration) &&
          q.illustration?.status !== "APPROVED"))
    )
      throw new Error(
        `Approval requires reviewer, reference, translations and illustration review ${id}`,
      );
  }
  return catalog;
}
const sqlString = (value) => `'${value.replaceAll("'", "''")}'`;
export function catalogSql(catalog) {
  validateCatalog(catalog);
  const statements = [
    "-- Generated from versioned server-only content. Never copy into public/ or src/.",
    "begin;",
  ];
  for (const q of catalog.questions) {
    const values = [
      catalog.languagePack,
      q.key,
      q.version,
      q.round,
      q.difficulty,
      JSON.stringify(q.prompt),
      JSON.stringify(q.options),
      q.correctSlot,
      q.review.status,
      q.review.reviewer || null,
      q.review.reference || null,
    ];
    const literals = values.map((v) =>
      v == null ? "null" : typeof v === "number" ? v : sqlString(v),
    );
    statements.push(
      `insert into public.questions(language_pack,content_key,content_version,round,difficulty,prompt,options,correct_slot,review_status,reviewed_by,review_reference,reviewed_at) values(${literals.join(",")},${q.review.status === "APPROVED" ? "now()" : "null"}) on conflict(language_pack,content_key,content_version) do nothing;`,
    );
  }
  statements.push("commit;");
  return statements.join("\n") + "\n";
}
