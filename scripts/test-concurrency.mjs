// Run only after migrations in a disposable PostgreSQL test database.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const database = process.env.TEST_DATABASE_URL;
if (!database) throw new Error("TEST_DATABASE_URL is required");
function sql(source) {
  return new Promise((resolve, reject) => {
    const child = spawn("psql", [database, "-XAtq", "-v", "ON_ERROR_STOP=1"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let output = "",
      errors = "";
    child.stdout.on("data", (data) => {
      output += data;
    });
    child.stderr.on("data", (data) => {
      errors += data;
    });
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve(output.trim()) : reject(new Error(errors)),
    );
    child.stdin.end(source);
  });
}
const host = randomUUID(),
  a = randomUUID(),
  b = randomUUID();
const identity = (id) =>
  `select set_config('request.jwt.claim.sub','${id}',true);`;
let code;
try {
  const output = await sql(`begin;
update game_private.settings set allow_draft_content=true;
insert into public.questions(language_pack,content_key,round,difficulty,prompt,options,correct_slot)
select 'be-ru','concurrency-'||r||'-'||p,r,case when p<6 then 'EASY' when p<16 then 'MEDIUM' else 'HARD' end,'{"text":"test"}'::jsonb,'[{"text":"a"},{"text":"b"},{"text":"c"},{"text":"d"}]'::jsonb,0
from generate_series(1,4) r,generate_series(0,21) p;
${identity(host)}
select set_config('test.code',public.create_room()->>'code',true);
${identity(a)}
select public.join_room(current_setting('test.code'),'A','fox');
${identity(b)}
select public.join_room(current_setting('test.code'),'B','bear');
${identity(host)}
select public.start_game(current_setting('test.code'));
select public.advance_game(current_setting('test.code'),(public.get_snapshot(current_setting('test.code'))->>'version')::bigint);
select public.advance_game(current_setting('test.code'),(public.get_snapshot(current_setting('test.code'))->>'version')::bigint);
select jsonb_build_object('code',current_setting('test.code'),'question',(public.get_snapshot(current_setting('test.code'))->'question'->>'id'));
commit;`);
  const state = JSON.parse(
    output
      .split("\n")
      .filter((line) => line.startsWith('{"code"'))
      .pop(),
  );
  code = state.code;
  assert.match(code, /^[A-F0-9]{8}$/);
  assert.match(state.question, /^[0-9a-f-]{36}$/);
  const submit = (id, hold = 0) =>
    sql(
      `begin;set local role authenticated;${identity(id)} select public.submit_answer('${code}','${state.question}',0);select pg_sleep(${hold});commit;`,
    );
  const concurrent = await Promise.allSettled([submit(a, 0.3), submit(b)]);
  assert.ok(
    concurrent.every((result) => result.status === "fulfilled"),
    "Concurrent last answers must both commit",
  );
  const closed = JSON.parse(
    (
      await sql(
        `begin;${identity(host)}select public.get_snapshot('${code}');commit;`,
      )
    )
      .split("\n")
      .find((line) => line.startsWith("{")),
  );
  assert.equal(closed.status, "ANSWER_REVEAL");
  assert.equal(closed.question.answeredCount, 2);
  const next = await sql(
    `begin;${identity(host)}select public.advance_game('${code}',${closed.version});select public.get_snapshot('${code}');commit;`,
  );
  const snapshot = JSON.parse(
      next.split("\n").find((line) => line.startsWith("{")),
    ),
    qid = snapshot.question.id;
  assert.match(qid, /^[0-9a-f-]{36}$/);
  const race = await Promise.allSettled([
    sql(
      `begin;set local role authenticated;${identity(host)} select public.close_question('${code}','${qid}');commit;`,
    ),
    sql(
      `begin;set local role authenticated;${identity(a)} select public.submit_answer('${code}','${qid}',0);commit;`,
    ),
  ]);
  assert.equal(race[0].status, "fulfilled");
  if (race[1].status === "rejected")
    assert.match(race[1].reason.message, /voting closed/);
  const result = JSON.parse(
    await sql(
      `select jsonb_build_object('closed',closed_at is not null,'answers',(select count(*) from public.player_answers where game_question_id=q.id)) from public.game_questions q where id='${qid}';`,
    ),
  );
  assert.equal(result.closed, true);
  assert.ok(result.answers === 0 || result.answers === 1);
  assert.equal(result.answers, race[1].status === "fulfilled" ? 1 : 0);
  console.log("Concurrent answers and submit/close serialization passed.");
} finally {
  if (code)
    await sql(`begin;
update public.rooms set current_game_id=null where code='${code}';
delete from public.player_answers where game_id in(select id from public.games where room_id in(select id from public.rooms where code='${code}'));
delete from public.game_questions where game_id in(select id from public.games where room_id in(select id from public.rooms where code='${code}'));
delete from public.game_roster where game_id in(select id from public.games where room_id in(select id from public.rooms where code='${code}'));
delete from public.games where room_id in(select id from public.rooms where code='${code}');
delete from public.players where room_id in(select id from public.rooms where code='${code}');
delete from public.room_signals where room_id in(select id from public.rooms where code='${code}');
delete from game_private.room_requests where room_id in(select id from public.rooms where code='${code}');
delete from public.rooms where code='${code}';
delete from public.questions where content_key like 'concurrency-%';
update game_private.settings set allow_draft_content=false;commit;`);
}
