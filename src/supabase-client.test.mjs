import { test } from "node:test";
import assert from "node:assert/strict";
import { createGameClient, ApiError } from "./supabase-client.mjs";

function fixture(responses, saved) {
  const calls = [];
  let value = saved ? JSON.stringify(saved) : null;
  const client = createGameClient({
    url: "https://example.supabase.co",
    key: "public-key",
    now: () => 100000,
    storage: {
      getItem: () => value,
      setItem: (_, next) => {
        value = next;
      },
    },
    fetch: async (url, init) => {
      calls.push({ url, ...init, body: JSON.parse(init.body) });
      const [status, body] = responses.shift();
      return {
        ok: status >= 200 && status < 300,
        status,
        text: async () => JSON.stringify(body),
      };
    },
  });
  return { client, calls };
}
const session = {
  access_token: "access",
  refresh_token: "refresh",
  expires_at: 1000,
};
test("concurrent RPCs share anonymous signup; requests use public key and bearer session", async () => {
  const { client, calls } = fixture([
    [200, session],
    [200, {}],
    [200, {}],
  ]);
  await Promise.all([client.snapshot(" abcd "), client.history("abcd")]);
  assert.equal(calls.filter((c) => c.url.endsWith("/signup")).length, 1);
  assert.deepEqual(calls[1].body, { p_code: "ABCD" });
  assert.equal(calls[1].headers.Authorization, "Bearer access");
  assert.equal(calls[1].headers.apikey, "public-key");
});
test("restored expired session refreshes before RPC", async () => {
  const { client, calls } = fixture(
    [
      [200, session],
      [200, null],
    ],
    { ...session, expires_at: 1 },
  );
  await client.advance("room", 7);
  assert.ok(calls[0].url.endsWith("grant_type=refresh_token"));
  assert.deepEqual(calls[0].body, { refresh_token: "refresh" });
  assert.deepEqual(calls[1].body, { p_code: "ROOM", p_expected_version: 7 });
});
test("failed refresh preserves identity and never creates another account", async () => {
  const { client, calls } = fixture([[400, { message: "expired refresh" }]], {
    ...session,
    expires_at: 1,
  });
  await assert.rejects(client.snapshot("room"), /expired refresh/);
  assert.equal(calls.length, 1);
});
test("answer writes are not retried and carry question identity", async () => {
  const { client, calls } = fixture(
    [[409, { message: "stale question", code: "P0001" }]],
    session,
  );
  await assert.rejects(
    client.answer("room", "question", 2),
    (e) => e instanceof ApiError && e.code === "P0001",
  );
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, {
    p_code: "ROOM",
    p_question_id: "question",
    p_slot: 2,
  });
  assert.throws(() => client.answer("room", "question", 4), RangeError);
});
test("watch stops delivery when unsubscribed during a request", async () => {
  const { client } = fixture([[200, {}]], session);
  let delivered = false;
  const stop = client.watch(
    "room",
    () => {
      delivered = true;
    },
    () => {
      delivered = true;
    },
  );
  stop();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(delivered, false);
});
test("create and rematch requests include idempotency identities", async () => {
  const { client, calls } = fixture(
    [
      [200, {}],
      [200, "next-game"],
    ],
    session,
  );
  await client.createRoom("be-ru", "request-id");
  await client.rematch("room", "finished-game");
  assert.deepEqual(calls[0].body, {
    p_language_pack: "be-ru",
    p_request_id: "request-id",
  });
  assert.deepEqual(calls[1].body, {
    p_code: "ROOM",
    p_game_id: "finished-game",
  });
});
test("Realtime subscribes only to safe room signals and refetches snapshots", async () => {
  let socket;
  const sent = [];
  class FakeSocket {
    readyState = 1;
    constructor() {
      socket = this;
    }
    send(data) {
      sent.push(JSON.parse(data));
    }
    close() {
      this.onclose?.();
    }
  }
  let reads = 0;
  const client = createGameClient({
    url: "https://example.supabase.co",
    key: "public",
    WebSocket: FakeSocket,
    storage: {
      getItem: () => JSON.stringify({ ...session, expires_at: 9999999999 }),
    },
    fetch: async () => ({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({ roomId: "room-uuid", version: ++reads }),
    }),
  });
  const snapshots = [];
  const stop = client.watch(
    "ABCD",
    (s) => snapshots.push(s),
    () => {},
  );
  try {
    await new Promise((resolve) => setImmediate(resolve));
    socket.onopen();
    assert.deepEqual(sent[0].payload.config.postgres_changes, [
      {
        event: "*",
        schema: "public",
        table: "room_signals",
        filter: "room_id=eq.room-uuid",
      },
    ]);
    socket.onmessage({
      data: JSON.stringify({
        topic: "realtime:room:ABCD",
        event: "postgres_changes",
        payload: {},
      }),
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(snapshots.length, 2);
  } finally {
    stop();
  }
});
