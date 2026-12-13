// Only the public publishable/anon key belongs here. Game data comes from RPCs.
export class ApiError extends Error {
  constructor(status, body) {
    super(
      body?.message ||
        body?.msg ||
        body?.error_description ||
        `Request failed (${status})`,
    );
    this.status = status;
    this.code = body?.code;
  }
}
export class RequestTimeoutError extends Error {
  constructor() { super("request timed out"); this.name = "RequestTimeoutError"; }
}
export class InvalidResponseError extends Error {
  constructor() { super("invalid server response"); this.name = "InvalidResponseError"; }
}
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const snapshotReads = new WeakMap();
export const snapshotReadOrder = value => snapshotReads.get(value)?.order ?? 0;
export const snapshotStartedAt = value => snapshotReads.get(value)?.startedAt;
const nonempty = value => typeof value === "string" && !!value.trim();
const resultRow = row => object(row) && nonempty(row.playerId) && typeof row.name === "string" &&
  Array.isArray(row.rounds) && row.rounds.length === 4 && row.rounds.every(Number.isFinite) &&
  Number.isFinite(row.score) && Number.isFinite(row.place);
function validateSnapshot(value) {
  if (!object(value)) throw new InvalidResponseError();
  const q = value.question;
  if (q != null) {
    const tile = o => object(o) && (nonempty(o.text) || nonempty(o.image)) &&
      ["text", "image", "label"].every(k => o[k] === undefined || nonempty(o[k]));
    // Player snapshots intentionally omit host-only question content.
    if (!object(q) || (q.prompt !== undefined && !tile(q.prompt)) ||
      (q.options !== undefined && (!Array.isArray(q.options) ||
      q.options.length !== 4 || !q.options.every(tile)))) throw new InvalidResponseError();
  }
  if (value.leaderboard !== undefined && (!Array.isArray(value.leaderboard) || !value.leaderboard.every(resultRow))) throw new InvalidResponseError();
  if (value.myResult != null && !resultRow(value.myResult)) throw new InvalidResponseError();
  return value;
}
export class BrowserStorageError extends Error {
  constructor() { super("browser storage unavailable"); this.name = "BrowserStorageError"; }
}
export class SessionExpiredError extends ApiError {
  constructor(error) { super(error.status, {message:error.message,code:error.code}); this.name = "SessionExpiredError"; }
}

export function createGameClient({
  url,
  key,
  storage = undefined,
  fetch: request = globalThis.fetch,
  now = Date.now,
  WebSocket: Socket = globalThis.WebSocket,
  requestTimeoutMs = 10000,
}) {
  if (storage === undefined) {
    try { storage = globalThis.localStorage; } catch { throw new BrowserStorageError(); }
  }
  const base = new URL(url);
  if (!["https:", "http:"].includes(base.protocol))
    throw new Error("Invalid Supabase URL");
  if (!key) throw new Error("Supabase public key is required");
  const root = base.href.replace(/\/$/, "");
  const storageKey = `mom-game-session:${root}`;
  let session;
  let saved;
  try { saved = storage?.getItem(storageKey); } catch { throw new BrowserStorageError(); }
  try {
    session = JSON.parse(saved || "null");
  } catch {
    session = null;
  }
  let authenticating;
  let readOrder = 0;

  async function send(path, body, token, signal) {
    const controller = new AbortController();
    let timedOut = false, rejectAbort;
    const aborted = new Promise((_, reject) => { rejectAbort = reject; });
    const abort = () => rejectAbort(timedOut ? new RequestTimeoutError() : new DOMException("Request aborted", "AbortError"));
    const cancel = () => controller.abort();
    controller.signal.addEventListener("abort", abort, {once:true});
    signal?.addEventListener("abort", cancel, {once:true});
    if (signal?.aborted) cancel();
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, requestTimeoutMs);
    try { return await Promise.race([aborted, (async () => {
    const response = await request(`${root}${path}`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        apikey: key,
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    let data;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      if (response.ok) throw new InvalidResponseError();
      data = null;
    }
    if (!response.ok) throw new ApiError(response.status, data);
    return data;
    })()]); } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", cancel);
      controller.signal.removeEventListener("abort", abort);
    }
  }

  async function authenticate() {
    if (session?.access_token && session.expires_at * 1000 > now() + 60000)
      return session;
    if (authenticating) return authenticating;
    authenticating = (async () => {
      let next;
      if (session?.refresh_token) {
        // Do not silently replace an identity after a failed refresh: room access
        // belongs to that identity and must be restored with the recovery code.
        try { next = await send("/auth/v1/token?grant_type=refresh_token", {
          refresh_token: session.refresh_token,
        }); } catch (error) {
          if (error instanceof ApiError && [400,401,403].includes(error.status)) throw new SessionExpiredError(error);
          throw error;
        }
      } else {
        next = await send("/auth/v1/signup", { data: {} });
      }
      if (!next?.access_token || !next?.refresh_token)
        throw new Error("Anonymous authentication returned no session");
      session = {
        ...next,
        expires_at:
          next.expires_at ?? Math.floor(now() / 1000) + next.expires_in,
      };
      try { storage?.setItem(storageKey, JSON.stringify(session)); } catch { throw new BrowserStorageError(); }
      return session;
    })();
    try {
      return await authenticating;
    } finally {
      authenticating = undefined;
    }
  }

  async function rpc(name, body, signal) {
    const auth = await authenticate();
    // Never retry writes automatically; a lost response may follow a committed write.
    return send(`/rest/v1/rpc/${name}`, body, auth.access_token, signal);
  }
  const codeArgs = (code) => ({ p_code: code.trim().toUpperCase() });
  const client = {
    authenticate,
    resetSession: () => {
      try { storage?.removeItem?.(storageKey); } catch { throw new BrowserStorageError(); }
      session = null;
    },
    createRoom: (
      languagePack = "be-ru",
      requestId = globalThis.crypto.randomUUID(),
    ) =>
      rpc("create_room", {
        p_language_pack: languagePack,
        p_request_id: requestId,
      }),
    joinRoom: (code, name, avatar) =>
      rpc("join_room", { ...codeArgs(code), p_name: name, p_avatar: avatar }),
    recoverPlayer: (code, recoveryCode) =>
      rpc("recover_player", {
        ...codeArgs(code),
        p_recovery_code: recoveryCode,
      }),
    rotateRecoveryCode: (code, recoveryCode) => rpc("rotate_recovery_code", {
      ...codeArgs(code), p_recovery_code: recoveryCode,
    }),
    snapshot: async (code, signal) => {
      const order = ++readOrder;
      const startedAt = performance.now();
      try {
        const value = validateSnapshot(await rpc("get_snapshot", codeArgs(code), signal));
        snapshotReads.set(value, {order, startedAt});
        return value;
      } catch (error) {
        if (object(error)) snapshotReads.set(error, {order, startedAt});
        throw error;
      }
    },
    start: (code) => rpc("start_game", codeArgs(code)),
    advance: (code, version) =>
      rpc("advance_game", { ...codeArgs(code), p_expected_version: version }),
    close: (code, questionId) =>
      rpc("close_question", { ...codeArgs(code), p_question_id: questionId }),
    answer: (code, questionId, slot) => {
      if (!Number.isInteger(slot) || slot < 0 || slot > 3)
        throw new RangeError("Answer slot must be 0–3");
      return rpc("submit_answer", {
        ...codeArgs(code),
        p_question_id: questionId,
        p_slot: slot,
      });
    },
    rematch: (code, gameId) =>
      rpc("rematch", { ...codeArgs(code), p_game_id: gameId }),
    history: async (code) => {
      const games = await rpc("get_game_history", codeArgs(code));
      if (!Array.isArray(games) || !games.every(game => object(game) && nonempty(game.gameId) &&
        nonempty(game.finishedAt) && Number.isFinite(Date.parse(game.finishedAt)) &&
        Array.isArray(game.leaderboard) && game.leaderboard.every(resultRow))) throw new InvalidResponseError();
      return games;
    },
    // Realtime carries revision notifications only; RPC remains authoritative.
    // Polling also reconciles missed events and disconnected sockets.
    watch(code, onSnapshot, onError, interval = 1500) {
      let stopped = false,
        running = false,
        queued = false;
      let timer,
        retry,
        heartbeat,
        socket,
        roomId,
        joined = false,
        ref = 0;
      const controller = new AbortController();
      const topic = `realtime:room:${code}`;
      function push(event, payload) {
        if (socket?.readyState === 1)
          socket.send(
            JSON.stringify({ topic, event, payload, ref: String(++ref) }),
          );
      }
      function connect() {
        if (stopped || !Socket || !roomId) return;
        void authenticate()
          .then((auth) => {
            if (stopped) return;
            const ws = new URL(`${root}/realtime/v1/websocket`);
            ws.protocol = ws.protocol === "https:" ? "wss:" : "ws:";
            ws.searchParams.set("apikey", key);
            ws.searchParams.set("vsn", "1.0.0");
            const current = new Socket(ws.href);
            socket = current;
            current.onopen = () => {
              push("phx_join", {
                config: {
                  broadcast: { self: false },
                  presence: { key: "" },
                  postgres_changes: [
                    {
                      event: "*",
                      schema: "public",
                      table: "room_signals",
                      filter: `room_id=eq.${roomId}`,
                    },
                  ],
                },
                access_token: auth.access_token,
              });
              heartbeat = setInterval(() => {
                if (current.readyState === 1)
                  current.send(
                    JSON.stringify({
                      topic: "phoenix",
                      event: "heartbeat",
                      payload: {},
                      ref: String(++ref),
                    }),
                  );
                void authenticate()
                  .then((next) => {
                    if (!stopped && current === socket)
                      push("access_token", { access_token: next.access_token });
                  })
                  .catch(() => current.close());
              }, 25000);
            };
            current.onmessage = (event) => {
              if (stopped || current !== socket) return;
              let data;
              try {
                data = JSON.parse(event.data);
              } catch {
                return;
              }
              if (data.topic !== topic) return;
              if (
                data.event === "phx_reply" &&
                data.payload?.response?.postgres_changes
              ) {
                joined = data.payload.status === "ok";
                void poll();
              }
              if (data.event === "postgres_changes") void poll();
              if (
                ["phx_error", "phx_close"].includes(data.event) ||
                data.payload?.status === "error"
              )
                current.close();
            };
            current.onerror = () => current.close();
            current.onclose = () => {
              clearInterval(heartbeat);
              joined = false;
              if (!stopped) {
                retry = setTimeout(connect, 5000);
                void poll();
              }
            };
          })
          .catch(() => {
            if (!stopped) retry = setTimeout(connect, 5000);
          });
      }
      async function poll() {
        if (stopped) return;
        if (running) {
          queued = true;
          return;
        }
        clearTimeout(timer);
        running = true;
        try {
          const snapshot = await client.snapshot(code, controller.signal);
          if (!stopped) {
            onSnapshot(snapshot);
            if (!roomId && snapshot.roomId) {
              roomId = snapshot.roomId;
              connect();
            }
          }
        } catch (error) {
          if (!stopped) onError(error);
        } finally {
          running = false;
          if (!stopped) {
            if (queued) {
              queued = false;
              void poll();
            } else timer = setTimeout(poll, joined ? 15000 : interval);
          }
        }
      }
      void poll();
      return () => {
        stopped = true;
        clearTimeout(timer);
        clearTimeout(retry);
        clearInterval(heartbeat);
        controller.abort();
        socket?.close();
      };
    },
  };
  return client;
}
