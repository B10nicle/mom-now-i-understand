import { reviewedArt } from "./reviewed-art.mjs";
import {
  useId,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type CSSProperties,
} from "react";
import { createRoot } from "react-dom/client";
import { createGameClient, ApiError, BrowserStorageError, SessionExpiredError, snapshotReadOrder, snapshotStartedAt } from "./supabase-client.mjs";
import {
  colors,
  colorNames,
  imageUrl,
  participantCount,
  parseRoute,
  roomLink,
  roundNames,
  roundInstructions,
  secondsLeft,
  capitalizeAnswer,
  answerLabel,
  secondsLabel,
  hostPhase,
} from "./presentation.mjs";
import type { Snapshot, History, Result } from "./types";
import { qrDataUrl } from "./qr.mjs";
import "./style.css";

type Client = ReturnType<typeof createGameClient>;
type Command = "start" | "advance" | "close" | "rematch";
function confirmsCommand(before: Snapshot, next: Snapshot, kind: Command) {
  if (before.code !== next.code) return false;
  if (kind === "rematch") return before.gameId !== next.gameId;
  if (before.gameId !== next.gameId || next.version <= before.version) return false;
  if (kind === "start") return next.status !== "LOBBY";
  if (kind === "close") return next.question?.id === before.question?.id && next.status === "ANSWER_REVEAL";
  return next.status !== before.status || next.round !== before.round || next.position !== before.position;
}
const uncertain = (error: unknown) => !(error instanceof ApiError) || error.status >= 500;
const env = (import.meta as ImportMeta & { env: Record<string, string> }).env;
const configured = !!env.VITE_SUPABASE_URL && !!env.VITE_SUPABASE_ANON_KEY;
let client: Client | undefined;
let configurationError = "";
let storageUnavailable = false;
try {
  if (configured)
    client = createGameClient({
      url: env.VITE_SUPABASE_URL,
      key: env.VITE_SUPABASE_ANON_KEY,
    });
} catch (error) {
  storageUnavailable = error instanceof BrowserStorageError;
  configurationError = storageUnavailable ? "Разреши хранение данных в этом браузере и перезагрузи страницу." : "Не удалось прочитать настройки подключения.";
}
const errors: Record<string, string> = {
  "join required":
    "Сначала войди в комнату или восстанови профиль по персональному коду.",
  "host required": "Управление доступно только ведущему в исходном браузере.",
  "game already started":
    "Игра уже началась. Можно только восстановить существующий профиль.",
  "room unavailable": "Комната не найдена. Проверь код.",
  "invalid recovery code": "Код восстановления неверен или уже использован.",
  "identity already registered":
    "В этом браузере уже зарегистрирован другой участник комнаты.",
  "stale state":
    "Состояние уже изменилось. Экран обновлён — проверь его перед следующим действием.",
  "voting closed": "Голосование уже закрыто.",
  "answer already submitted": "Ответ уже принят, изменить его нельзя.",
  "no players": "Сначала пригласи хотя бы одного игрока.",
  "room full": "В комнате уже 100 участников.",
  "request timed out": "Сервер не ответил вовремя. Проверяем состояние перед повторной попыткой.",
  "invalid server response": "Сервер вернул некорректные данные. Повтори загрузку; предыдущие данные сохранены.",
};
function message(error: unknown) {
  if (error instanceof SessionExpiredError) return "Сессия истекла. Восстанови профиль по персональному коду или начни новую сессию.";
  if (error instanceof BrowserStorageError) return "Разреши хранение данных в этом браузере, чтобы сохранить доступ к игре.";
  const raw = error instanceof Error ? error.message : "";
  if (errors[raw]) return errors[raw];
  if (raw.startsWith("insufficient questions"))
    return "Недостаточно вычитанных вопросов. Проверь серверный каталог.";
  return "Не удалось выполнить запрос. Проверь соединение и актуальное состояние комнаты.";
}
function go(view: string, code: string) {
  location.hash = `/${view}/${code}`;
}
function Illustration({
  image,
  alt = "Иллюстрация к заданию",
}: {
  image: string;
  alt?: string;
}) {
  const clipId = useId();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { setFailed(false); setAttempt(0); }, [image]);
  const art = reviewedArt[image];
  const retryUrl = (src: string) => attempt ? `${src}?retry=${attempt}` : src;
  if (failed) return (
    <div role="alert" className="illustration-error">
      <p>Не удалось загрузить иллюстрацию. Повтори загрузку, чтобы увидеть задание.</p>
      <button onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}>
        Загрузить иллюстрацию ещё раз
      </button>
      <p>После нуля на таймере можно ответить, пока голосование открыто.</p>
    </div>
  );
  if (art) return (
    <svg className="illustration" role="img" aria-label={alt}
      viewBox={art.viewBox.join(" ")} overflow="hidden">
      <defs>
        <clipPath id={clipId} clipPathUnits="userSpaceOnUse">
          <rect x={art.viewBox[0]} y={art.viewBox[1]}
            width={art.viewBox[2]} height={art.viewBox[3]} />
        </clipPath>
      </defs>
      <image key={`${image}:${attempt}`} href={retryUrl(`./art/${art.file}`)} width={art.width} height={art.height}
        onError={() => setFailed(true)} clipPath={`url(#${clipId})`} />
    </svg>
  );
  const src = imageUrl(image);
  return src ? (
    <img key={`${image}:${attempt}`} className="illustration" src={retryUrl(src)} alt={alt}
      onError={() => setFailed(true)} />
  ) : (
    <p>Иллюстрация недоступна</p>
  );
}
function Rules() {
  return (
    <>
      <h2>Правила игры</h2>
      <p>
        Смотри на общий экран ведущего. На своём устройстве выбирай цвет
        правильного ответа.
      </p>
      <div className="rules-grid">
        {roundNames.map((name, i) => (
          <article key={name}>
            <small>РАУНД {i + 1}</small>
            <h3>{name}</h3>
            <p>{roundInstructions[i]}</p>
            <strong>
              {i === 3 ? 45 : 30} секунд · {i + 1} {i === 0 ? "балл" : "балла"}
            </strong>
          </article>
        ))}
      </div>
      <p>
        В каждом раунде 10 зачётных вопросов. Всего 40 вопросов.
        Максимум — 100 баллов.
      </p>
      <p>
        После нуля ещё можно ответить, пока голосование открыто. Один ответ, без
        изменений и бонусов за скорость. Следующую карточку открывает ведущий.
      </p>
    </>
  );
}
function Ranking({ rows }: { rows: Result[] }) {
  return (
    <div className="table-wrap">
      <table>
        <caption className="sr-only">Рейтинг участников</caption>
        <thead>
          <tr>
            <th>Место</th>
            <th>Участник</th>
            {[1, 2, 3, 4].map((n) => (
              <th key={n}>Раунд {n}</th>
            ))}
            <th>Всего</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.playerId}>
              <td>{row.place}</td>
              <th scope="row">{row.name}</th>
              {row.rounds.map((n, i) => (
                <td key={i}>{n}</td>
              ))}
              <td>
                <strong>{row.score}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function ProfileForm({
  onJoin,
  disabled,
}: {
  onJoin: (name: string) => void;
  disabled: boolean;
}) {
  const [name, setName] = useState("");
  const validationId = useId();
  const tooLong = Array.from(name.trim()).length > 40;
  function submit(e: FormEvent) {
    e.preventDefault();
    if (tooLong || !name.trim()) return;
    onJoin(name.trim());
  }
  return (
    <form onSubmit={submit}>
      <label>
        Имя
        <input
          required
          aria-invalid={tooLong || undefined}
          aria-describedby={tooLong ? validationId : undefined}
          autoComplete="nickname"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {tooLong && <p id={validationId} role="alert">Имя должно содержать не больше 40 символов.</p>}
      <button disabled={disabled || !name.trim() || tooLong}>Присоединиться</button>
    </form>
  );
}
function App() {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [receivedAt, setReceivedAt] = useState(performance.now());
  const [tick, setTick] = useState(performance.now());
  const [error, setError] = useState("");
  const [sessionExpired, setSessionExpired] = useState(false);
  const [connectionError, setConnectionError] = useState("");
  const [online, setOnline] = useState(false);
  const [loadingFailure, setLoadingFailure] = useState(false);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [codeInput, setCodeInput] = useState(() => route.invalidCode ?? "");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [recovery, setRecovery] = useState("");
  const recoveryRoom = useRef("");
  const recoveryAttempt = useRef<{code: string; secret: string} | undefined>(undefined);
  const [history, setHistory] = useState<History>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [pendingAnswer, setPendingAnswer] = useState<{
    id: string;
    slot: number;
  }>();
  const answerFailure = useRef<{ id: string; slot: number } | undefined>(undefined);
  const commandFailure = useRef<{ before: Snapshot; kind: Command } | undefined>(undefined);
  const joinFailure = useRef<typeof route | undefined>(undefined);
  const keyboardAction = useRef(false);
  const hostControls = useRef<HTMLElement | null>(null);
  const playerQuestionFocus = useRef<HTMLHeadingElement | null>(null);
  function rememberKeyboard(event: {key: string; target: EventTarget}) {
    if (["Enter", " "].includes(event.key) && event.target instanceof HTMLButtonElement) keyboardAction.current = true;
  }
  const inFlight = useRef(false);
  const currentRoute = useRef(route);
  currentRoute.current = route;
  const generation = useRef(0);
  const latestSnapshot = useRef<Snapshot | undefined>(undefined);
  const clockReceivedAt = useRef(performance.now());
  const settledRead = useRef(0);
  function receive(next: Snapshot, requested = currentRoute.current) {
    if (currentRoute.current !== requested || snapshotReadOrder(next) < settledRead.current) return;
    setLoadingFailure(false);
    const previous = latestSnapshot.current;
    if (
      previous &&
      (Date.parse(next.serverTime) < Date.parse(previous.serverTime) ||
        (next.gameId === previous.gameId && next.version < previous.version))
    )
      return;
    const now = performance.now();
    const sameDeadline = previous?.gameId === next.gameId &&
      previous?.question?.id === next.question?.id &&
      previous?.question?.deadlineAt === next.question?.deadlineAt;
    // The first snapshot may already have expired in transit. Use the earliest
    // possible server sampling time, including on reload, without trusting the wall clock.
    let received = snapshotStartedAt(next) ?? now;
    if (sameDeadline && previous?.question && next.question) {
      const previousExpiry = clockReceivedAt.current +
        Date.parse(previous.question.deadlineAt) - Date.parse(previous.serverTime);
      const nextDuration = Date.parse(next.question.deadlineAt) - Date.parse(next.serverTime);
      received = Math.min(received, previousExpiry - nextDuration);
    }
    clockReceivedAt.current = received;
    latestSnapshot.current = next;
    settledRead.current = snapshotReadOrder(next);
    setSnapshot(next);
    setReceivedAt(received);
    setTick(now);
    setOnline(true);
    setConnectionError("");
    setPendingAnswer(previous => previous && previous.id === next.question?.id &&
      next.status === "QUESTION_ACTIVE" && next.question.myAnswer == null ? previous : undefined);
    const failed = answerFailure.current;
    if (failed && (next.question?.id !== failed.id || next.question.myAnswer === failed.slot)) {
      answerFailure.current = undefined;
      setError("");
    }
    const command = commandFailure.current;
    if (command && confirmsCommand(command.before, next, command.kind)) {
      commandFailure.current = undefined;
      setError("");
    }
    if (joinFailure.current === requested && next.playerId) {
      joinFailure.current = undefined;
      setError("");
      if (requested.view === "join") go("play", requested.code);
    }
  }
  function rejectRead(error: unknown, requested: typeof route, token: number) {
    if (currentRoute.current !== requested || generation.current !== token || snapshotReadOrder(error) < settledRead.current) return;
    settledRead.current = snapshotReadOrder(error);
    setLoadingFailure(true);
    setOnline(false);
    if (error instanceof SessionExpiredError) setSessionExpired(true);
    setConnectionError("Не удалось получить состояние. Проверь соединение или восстанови доступ.");
  }
  const createRequest = useRef(crypto.randomUUID());
  const shared = route.view === "screen";
  const player = route.view === "play";
  const host = route.view === "host";
  useEffect(() => {
    const update = () => setRoute(parseRoute(location.hash));
    addEventListener("hashchange", update);
    const timer = setInterval(() => setTick(performance.now()), 250);
    return () => {
      removeEventListener("hashchange", update);
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    generation.current++;
    settledRead.current = 0;
    answerFailure.current = undefined;
    commandFailure.current = undefined;
    joinFailure.current = undefined;
    keyboardAction.current = false;
    latestSnapshot.current = undefined;
    setSnapshot(undefined);
    setOnline(false);
    setLoadingFailure(false);
    setError(route.invalidCode != null ? "В ссылке неверный код комнаты. Проверь и исправь его." : "");
    if (route.invalidCode != null) setCodeInput(route.invalidCode);
    setConnectionError("");
    setPendingAnswer(undefined);
    setHistory([]);
    setHistoryLoaded(false);
    if (recoveryRoom.current !== route.code) setRecovery("");
    if (!client || !route.code || route.view === "join") return;
    const requested = route, token = generation.current;
    return client.watch(
      route.code,
      (next: Snapshot) => {
        receive(next, requested);
      },
      (error: unknown) => {
        rejectRead(error, requested, token);
      },
    );
  }, [route.code, route.view, retry]);
  async function act(work: () => Promise<unknown>, answer?: { id: string; slot: number }, command?: Command) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    answerFailure.current = undefined;
    commandFailure.current = undefined;
    const token = generation.current;
    const requested = currentRoute.current;
    const before = latestSnapshot.current;
    try {
      await work();
    } catch (e) {
      if (e instanceof SessionExpiredError && generation.current === token && currentRoute.current === requested) setSessionExpired(true);
      if (generation.current === token && currentRoute.current === requested) {
        const confirmed = answer && latestSnapshot.current?.question?.id === answer.id &&
          latestSnapshot.current.question.myAnswer === answer.slot;
        const commandConfirmed = command && before && latestSnapshot.current && confirmsCommand(before, latestSnapshot.current, command);
        if (!confirmed && !commandConfirmed) {
          if (answer) answerFailure.current = answer;
          if (command && before && uncertain(e)) commandFailure.current = { before, kind: command };
          setError(message(e));
        }
      }
    } finally {
      // Always reconcile after a mutation: its response can be lost after commit.
      if (client && requested.code && generation.current === token) {
        try {
          const next = (await client.snapshot(requested.code)) as Snapshot;
          if (generation.current === token) receive(next, requested);
        } catch (error) {
          rejectRead(error, requested, token);
        }
      }
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function join(name: string) {
    const requested = currentRoute.current;
    const code = route.code;
    await act(async () => {
      // Migration 002 still requires an internal avatar value; the UI uses names only.
      let result;
      try { result = await client!.joinRoom(code, name, "fox"); }
      catch (error) {
        if (uncertain(error)) {
          if (currentRoute.current === requested) joinFailure.current = requested;
          try {
            const next = await client!.snapshot(code) as Snapshot;
            if (next.playerId && currentRoute.current === requested) {
              receive(next, requested);
              if (requested.view === "join") go("play", code);
              return;
            }
          } catch { /* Keep the uncertain registration error until a profile is confirmed. */ }
        }
        throw error;
      }
      if (currentRoute.current !== requested) return;
      if (result.recoveryCode) {
        recoveryRoom.current = code;
        setRecovery(result.recoveryCode);
      }
      if (route.view === "join") go("play", code);
    });
  }
  async function recover() {
    const requested = currentRoute.current;
    const code = route.code;
    await act(async () => {
      let result;
      try { result = await client!.recoverPlayer(code, recoveryInput.trim()); }
      catch (error) {
        if (!(error instanceof ApiError) || error.status >= 500) {
          try {
            const next = await client!.snapshot(code) as Snapshot;
            if (next.playerId && currentRoute.current === requested) {
              receive(next); go("play", code); return;
            }
          } catch { /* Preserve the original uncertain write error. */ }
        }
        throw error;
      }
      if (currentRoute.current !== requested) return;
      recoveryRoom.current = code;
      setRecovery(result.recoveryCode);
      setRecoveryInput("");
      go("play", code);
    });
  }
  async function rotateRecovery() {
    const requested = currentRoute.current, code = route.code;
    if (!recoveryAttempt.current || recoveryAttempt.current.code !== code) {
      const bytes = crypto.getRandomValues(new Uint8Array(24));
      recoveryAttempt.current = { code, secret: Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("") };
    }
    const attempt = recoveryAttempt.current;
    await act(async () => {
      await client!.rotateRecoveryCode(code, attempt.secret);
      if (currentRoute.current !== requested) return;
      recoveryRoom.current = code; setRecovery(attempt.secret); recoveryAttempt.current = undefined;
    });
  }
  const q = snapshot?.question;
  const reveal = snapshot?.status === "ANSWER_REVEAL";
  const seconds =
    q && snapshot
      ? secondsLeft(q.deadlineAt, snapshot.serverTime, receivedAt, tick)
      : 0;
  const active = snapshot?.status === "QUESTION_ACTIVE";
  const showingResults = ["ROUND_RESULTS", "FINAL_RESULTS", "FINISHED"].includes(snapshot?.status ?? "");
  const pending = pendingAnswer?.id === q?.id ? pendingAnswer : undefined;
  const chosen = q?.myAnswer ?? pending?.slot;
  const canControl = host && snapshot?.isHost && online && !busy;
  useEffect(() => {
    if (busy || !keyboardAction.current) return;
    const target = host ? hostControls.current?.querySelector<HTMLButtonElement>(".actions button:not(:disabled)") : playerQuestionFocus.current;
    if (target) { target.focus(); keyboardAction.current = false; }
  }, [busy, snapshot?.status, chosen, host]);
  const link = route.code ? roomLink("join", route.code) : "";
  return (
    <main className={shared ? "shared" : player ? "player" : ""}>
      {!client || configurationError ? (
        <section>
          <h2>{storageUnavailable ? "Разреши хранение данных" : "Подготовка к игре"}</h2>
          <p>
            {configurationError ||
              "Подключение к игровому серверу ещё не настроено."}
          </p>
          <p>
            {storageUnavailable ? "Браузер должен сохранять сессию, чтобы не потерять твой профиль и доступ к комнате." : "Укажи URL Supabase и публичный ключ в настройках приложения. Инструкция находится в README проекта."}
          </p>
          <Rules />
        </section>
      ) : (
        <>
          {!shared && (error || connectionError) && (
            <p className="notice error" role="alert">
              {error || connectionError}
            </p>
          )}
          {!shared && sessionExpired && (
            <section>
              <h2>Сессия истекла</h2>
              <p>Для входа в прежний профиль игрока понадобится персональный код. Доступ ведущего привязан к прежней сессии.</p>
              <button onClick={() => {
                try { client!.resetSession(); location.hash = ""; location.reload(); }
                catch (error) { setError(message(error)); }
              }}>Начать новую сессию</button>
            </section>
          )}
          {shared && sessionExpired ? (
            <section>
              <h2>Сессия истекла</h2>
              <p role="alert">Сессия этого браузера истекла. Открой пульт ведущего в исходном браузере и проверь доступ.</p>
              <a href={`#/host/${route.code}`} target="_blank" rel="noopener">Открыть пульт ведущего</a>
            </section>
          ) : route.view === "home" ? (
            <section className="welcome">
              <small>ЧЕТЫРЕ РАУНДА · ОДИН ОБЩИЙ ЭКРАН</small>
              <h2>Поймём вместе!</h2>
              <p>
                Белорусские слова, неожиданные картинки и одна большая компания.
              </p>
              <button
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const requested = currentRoute.current;
                    const result = await client!.createRoom(
                      "be-ru",
                      createRequest.current,
                    );
                    createRequest.current = crypto.randomUUID();
                    if (currentRoute.current !== requested) return;
                    go("host", result.code);
                  })
                }
              >
                Создать комнату
              </button>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  go("join", codeInput.trim().toUpperCase());
                }}
              >
                <label>
                  Код комнаты
                  <input
                    pattern="[A-Fa-f0-9]{8}"
                    maxLength={32}
                    required
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value.trim().toUpperCase())}
                    placeholder="Например, A1B2C3D4"
                  />
                </label>
                <button className="secondary">Присоединиться</button>
              </form>
              <details>
                <summary>Как играть</summary>
                <Rules />
              </details>
            </section>
          ) : (
            <>
              {!shared && (
                <nav>
                  <span>
                    Комната <strong>{route.code}</strong>
                  </span>
                  <a href={`#/join/${route.code}`}>Вход и восстановление</a>
                  {snapshot?.isHost && (
                    <a href={`#/host/${route.code}`}>Пульт ведущего</a>
                  )}
                </nav>
              )}
              {route.view === "join" ? (
                <section>
                  <h2>Присоединяйся к нам!</h2>
                    <ProfileForm
                      disabled={busy}
                      onJoin={(name) => void join(name)}
                    />
                    <details>
                      <summary>Я уже играю — восстановить профиль</summary>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void recover();
                        }}
                      >
                        <label>
                          Персональный код
                          <input
                            required
                            value={recoveryInput}
                            autoComplete="off"
                            onChange={(e) => setRecoveryInput(e.target.value)}
                          />
                        </label>
                        <button disabled={busy}>Восстановить</button>
                      </form>
                      <a href={`#/play/${route.code}`}>
                        Продолжить в этом браузере
                      </a>
                    </details>
                </section>
              ) : !snapshot ? (
                <section>
                  {loadingFailure ? (
                    <>
                      <h2>Не удалось загрузить комнату</h2>
                      <p role="alert">Проверь соединение и код комнаты.</p>
                      <button onClick={() => setRetry((value) => value + 1)}>
                        Повторить попытку
                      </button>
                      <p><a href="#/">На главную</a></p>
                    </>
                  ) : (
                    <>
                      <h2>Подключаемся…</h2>
                      <Waiting label="Подключаемся к комнате" />
                      <p>Получаем состояние комнаты.</p>
                    </>
                  )}
                  {!online && (
                    <a href={`#/join/${route.code}`}>Восстановить доступ</a>
                  )}
                </section>
              ) : (
                <>
                  {!online && (
                    <p className="notice" role="status">
                      Связь потеряна. Экран обновится после подключения.
                    </p>
                  )}
                  {(host || shared || route.view === "history") &&
                  !snapshot.isHost ? (
                    <section>
                      <h2>Нет доступа</h2>
                      <p>Этот экран доступен только ведущему в его браузере.</p>
                      <a href={`#/play/${route.code}`}>Открыть пульт игрока</a>
                    </section>
                  ) : route.view === "history" ? (
                    <section>
                      <h2>История игр</h2>
                      <button
                        disabled={busy}
                        onClick={() =>
                          void act(async () => {
                            const requested = currentRoute.current;
                            const token = generation.current;
                            const games = await client!.history(requested.code);
                            if (generation.current !== token) return;
                            setHistory(games);
                            setHistoryLoaded(true);
                          })
                        }
                      >
                        Обновить историю
                      </button>
                      {history.map((game) => (
                        <article key={game.gameId}>
                          <h3>
                            {new Date(game.finishedAt).toLocaleString("ru-RU")}
                          </h3>
                          <Ranking rows={game.leaderboard} />
                        </article>
                      ))}
                      {history.length === 0 && (
                        <p>
                          {historyLoaded
                            ? "Завершённых игр пока нет."
                            : "Нажми «Обновить историю», чтобы загрузить завершённые партии."}
                        </p>
                      )}
                    </section>
                  ) : (
                    <>
                      {host && (
                        <section className="host-controls" ref={hostControls} onKeyDownCapture={rememberKeyboard}>
                          <h2>Пульт ведущего</h2>
                          <div className="actions">
                            <a
                              className="button"
                              href={`#/screen/${route.code}`}
                              target="_blank"
                              rel="noopener"
                            >
                              Открыть общий экран
                            </a>
                            <a href={`#/history/${route.code}`}>История</a>
                          </div>
                          <div className="actions">
                            {snapshot.status === "LOBBY" ? (
                              <button
                                disabled={
                                  !canControl || !snapshot.players?.length
                                }
                                onClick={() =>
                                  void act(() => client!.start(route.code), undefined, "start")
                                }
                              >
                                Начать игру
                              </button>
                            ) : active ? (
                              <button
                                disabled={!canControl}
                                onClick={() =>
                                  void act(() =>
                                    client!.close(route.code, q!.id), undefined, "close",
                                  )
                                }
                              >
                                Завершить голосование
                              </button>
                            ) : snapshot.status === "FINISHED" ? null : (
                              <button
                                disabled={!canControl}
                                onClick={() =>
                                  void act(() =>
                                    client!.advance(
                                      route.code,
                                      snapshot.version,
                                    ), undefined, "advance",
                                  )
                                }
                              >
                                {snapshot.status === "FINAL_RESULTS"
                                  ? "Завершить игру"
                                  : "Далее"}
                              </button>
                            )}
                            {["FINAL_RESULTS", "FINISHED"].includes(
                              snapshot.status,
                            ) && (
                              <button
                                disabled={!canControl}
                                onClick={() =>
                                  void act(() =>
                                    client!.rematch(
                                      route.code,
                                      snapshot.gameId,
                                    ), undefined, "rematch",
                                  )
                                }
                              >
                                Сыграть ещё раз
                              </button>
                            )}
                          </div>
                          <p>
                            {roundNames[snapshot.round - 1]} ·{" "}
                            {hostPhase(snapshot)}
                          </p>
                          {q && (
                            <p>
                              Ответили {q.answeredCount} из {q.eligibleCount} ·{" "}
                              {active ? secondsLabel(seconds) : "Голосование завершено"}
                            </p>
                          )}
                          {snapshot.status === "LOBBY" &&
                            !snapshot.playerId && (
                              <details>
                                <summary>Хочу тоже играть</summary>
                                <ProfileForm
                                  disabled={busy}
                                  onJoin={(name) => void join(name)}
                                />
                              </details>
                            )}
                          {snapshot.playerId && (
                            <RecoveryDetails secret={recoveryRoom.current === route.code ? recovery : ""} disabled={busy || !online} onRotate={() => void rotateRecovery()} />
                          )}
                          {snapshot.playerId && (
                            <a
                              href={`#/play/${route.code}`}
                              target="_blank"
                              rel="noopener"
                            >
                              Открыть свой пульт игрока
                            </a>
                          )}
                        </section>
                      )}
                      {!host && (
                        <section className={snapshot.status === "LOBBY" ? "lobby" : shared && snapshot.status === "ROUND_INTRO" ? "round-intro" : shared && active && q ? "question-with-timer" : undefined}>
                          {player ? (
                            <>
                              <div className="meta">
                                <strong>
                                  {snapshot.myProfile?.name ||
                                    snapshot.myResult?.name ||
                                    "Участник"}
                                </strong>
                                {showingResults && <span>Счёт: {snapshot.myScore ?? 0}</span>}
                                {showingResults && snapshot.myResult && (
                                  <span>Место: {snapshot.myResult.place}</span>
                                )}
                              </div>
                              {!snapshot.playerId ? (
                                <>
                                  <h2>Профиль не найден</h2>
                                  <a href={`#/join/${route.code}`}>
                                    Войти в игру
                                  </a>
                                </>
                              ) : q ? (
                                <>
                                  <h2 ref={playerQuestionFocus} tabIndex={-1}>
                                    {snapshot.position > 0 ? `Вопрос ${snapshot.position}/10` : "Вопрос"}
                                  </h2>
                                  {active ? (
                                    <div className="timer" role="timer">
                                      {seconds} <small>{secondsLabel(seconds).split(" ")[1]}</small>
                                    </div>
                                  ) : (
                                    <p role="status">Голосование завершено</p>
                                  )}
                                  <div className="remote" onKeyDownCapture={rememberKeyboard}>
                                    {colors.map((color, i) => (
                                      <button
                                        key={color}
                                        aria-label={colorNames[i]}
                                        aria-pressed={chosen === i}
                                        disabled={
                                          !online ||
                                          busy ||
                                          !active ||
                                          chosen != null
                                        }
                                        style={{
                                          background: reveal
                                            ? q.correctSlot === i
                                              ? "#1D8043"
                                              : "#707070"
                                            : color,
                                          opacity:
                                            chosen != null && chosen !== i
                                              ? 0.3
                                              : 1,
                                        }}
                                        onClick={() => {
                                          const answer = { id: q.id, slot: i };
                                          setPendingAnswer(answer);
                                          void act(() =>
                                            client!.answer(
                                              route.code,
                                              answer.id,
                                              answer.slot,
                                            ), answer,
                                          );
                                        }}
                                      />
                                    ))}
                                  </div>
                                  {pending && q.myAnswer == null && active && (
                                    <button
                                      disabled={busy || !online}
                                      className="secondary"
                                      onClick={() =>
                                        void act(() =>
                                          client!.answer(
                                            route.code,
                                            pending.id,
                                            pending.slot,
                                          ), pending,
                                        )
                                      }
                                    >
                                      Проверить отправку выбранного ответа
                                    </button>
                                  )}
                                </>
                              ) : (
                                <>
                                  <h2>
                                    {snapshot.status === "LOBBY"
                                      ? "Ты в игре!"
                                      : [
                                            "ROUND_RESULTS",
                                            "FINAL_RESULTS",
                                            "FINISHED",
                                          ].includes(snapshot.status)
                                        ? "Твои результаты"
                                        : "Смотри на общий экран"}
                                  </h2>
                                  <p>
                                    {snapshot.status === "LOBBY"
                                      ? "Ждём остальных участников и ведущего."
                                      : ["FINAL_RESULTS", "FINISHED"].includes(snapshot.status)
                                        ? "Игра завершена. Спасибо за игру!"
                                        : "Ведущий откроет следующую карточку."}
                                  </p>
                                  {snapshot.status === "LOBBY" && <Waiting label="Ожидаем начала игры" />}
                                  {showingResults && snapshot.myResult && (
                                    <p>
                                      По раундам:{" "}
                                      {snapshot.myResult.rounds.join(" / ")}
                                    </p>
                                  )}
                                </>
                              )}
                              {snapshot.playerId && (
                                <RecoveryDetails secret={recoveryRoom.current === route.code ? recovery : ""} disabled={busy || !online} onRotate={() => void rotateRecovery()} />
                              )}
                            </>
                          ) : snapshot.status === "LOBBY" ? (
                            <>
                              <small>КОМНАТА {route.code}</small>
                              <h2>Собираемся вместе</h2>
                              <div className="lobby-invite">
                              <div className="lobby-details">
                              <p className="count">
                                {participantCount(
                                  snapshot.players?.length ?? 0,
                                )}
                              </p>
                              <Waiting label="Ожидаем участников и начала игры" />
                              <p>
                                Открой ссылку на своём устройстве и выбери имя.
                              </p>
                              <a className="join-link" href={link}>
                                {link}
                              </a>
                              </div>
                              <Qr value={link} />
                              </div>
                              <ul className="roster">
                                {snapshot.players?.map((p) => (
                                  <li key={p.id}>
                                    {p.name}
                                  </li>
                                ))}
                              </ul>
                            </>
                          ) : snapshot.status === "RULES" ? (
                            <Rules />
                          ) : snapshot.status === "ROUND_INTRO" ? (
                            <>
                              <small>РАУНД {snapshot.round}</small>
                              <h2>{roundNames[snapshot.round - 1]}</h2>
                              <p>{roundInstructions[snapshot.round - 1]}</p>
                              <p>
                                В раунде 10 вопросов.
                              </p>
                              <p>
                                {snapshot.round}{" "}
                                {snapshot.round === 1 ? "балл" : "балла"} за
                                правильный ответ.
                              </p>
                            </>
                          ) : q ? (
                            <>
                              <div className="meta">
                                <span>РАУНД {snapshot.round}</span>
                                <strong>
                                  {snapshot.position > 0 ? `Вопрос ${snapshot.position}/10` : "Вопрос"}
                                </strong>
                                <span>
                                  {reveal
                                    ? "Голосование завершено"
                                    : `Ответили ${q.answeredCount}/${q.eligibleCount}`}
                                </span>
                              </div>
                              <h2>{roundNames[snapshot.round - 1]}</h2>
                              {q.prompt?.text && (
                                <h3 className="prompt">{q.prompt.text}</h3>
                              )}
                              {q.prompt?.image && (
                                <div className="scene">
                                  <Illustration key={`${snapshot.gameId}:${q.id}`} image={q.prompt.image} />
                                </div>
                              )}
                              {active && (
                                <div className="timer" role="timer">
                                  {seconds} <small>{secondsLabel(seconds).split(" ")[1]}</small>
                                </div>
                              )}
                              <div className="answers">
                                {q.options?.map((option, i) => (
                                  <article
                                    key={i}
                                    style={
                                      {
                                        background: reveal
                                          ? q.correctSlot === i
                                            ? "#1D8043"
                                            : "#707070"
                                          : colors[i],
                                        color:
                                          !reveal && i === 2
                                            ? "#202020"
                                            : "white",
                                      } as CSSProperties
                                    }
                                  >
                                    {option.image ? (
                                      <Illustration
                                        key={`${snapshot.gameId}:${q.id}`}
                                        image={option.image}
                                        alt="Вариант ответа"
                                      />
                                    ) : (
                                      <span>{capitalizeAnswer(option.text)}</span>
                                    )}
                                    {reveal && (
                                      <>
                                        <p className="answer-label">
                                          {snapshot.round === 1
                                            ? capitalizeAnswer(option.label?.split(" — ")[0])
                                            : answerLabel(option.label)}
                                        </p>
                                        <small>
                                          {q.percentages?.[i] ?? 0}%
                                          {q.correctSlot === i
                                            ? " · Правильный ответ"
                                            : ""}
                                        </small>
                                      </>
                                    )}
                                  </article>
                                ))}
                              </div>
                            </>
                          ) : (
                            <>
                              <h2>
                                {snapshot.status === "ROUND_RESULTS"
                                  ? "Итоги раунда"
                                  : "Итоги игры"}
                              </h2>
                              {snapshot.leaderboard && (
                                <Ranking rows={snapshot.leaderboard} />
                              )}
                              {snapshot.status !== "ROUND_RESULTS" && <p>Спасибо за игру!</p>}
                            </>
                          )}
                        </section>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}
function RecoveryDetails({ secret, disabled, onRotate }: { secret: string; disabled: boolean; onRotate: () => void }) {
  return (
    <details className="recovery-details">
      <summary>Восстановление на другом устройстве</summary>
      <p>Сохрани код для входа с другого устройства. После использования или обновления кода прежний код недействителен.</p>
      {secret && <code className="secret">{secret}</code>}
      <button disabled={disabled} onClick={onRotate}>{secret ? "Обновить код" : "Получить новый код"}</button>
    </details>
  );
}
function Waiting({ label }: { label: string }) {
  return (
    <div className="waiting" role="status" aria-label={label}>
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
function Qr({ value }: { value: string }) {
  try {
    return (
      <figure className="qr-card">
        <div className="qr-frame">
          {colors.map((color, i) => (
            <span
              key={color}
              className={`qr-corner qr-corner-${i}`}
              style={{ "--corner-color": color } as CSSProperties}
              aria-hidden="true"
            />
          ))}
          <img
            className="qr"
            src={qrDataUrl(value)}
            alt="QR-код ссылки входа в комнату"
          />
        </div>
        <figcaption>
          Сканируй, чтобы присоединиться
        </figcaption>
      </figure>
    );
  } catch {
    return <p>Для входа открой ссылку выше.</p>;
  }
}
createRoot(document.getElementById("root")!).render(<App />);
