import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type CSSProperties,
} from "react";
import { createRoot } from "react-dom/client";
import { createGameClient } from "./supabase-client.mjs";
import {
  avatars,
  colors,
  colorNames,
  imageUrl,
  participantCount,
  parseRoute,
  roomLink,
  roundNames,
  roundInstructions,
  secondsLeft,
} from "./presentation.mjs";
import type { Snapshot, History, Result } from "./types";
import { qrDataUrl } from "./qr.mjs";
import "./style.css";

type Client = ReturnType<typeof createGameClient>;
const env = (import.meta as ImportMeta & { env: Record<string, string> }).env;
const configured = !!env.VITE_SUPABASE_URL && !!env.VITE_SUPABASE_ANON_KEY;
let client: Client | undefined;
let configurationError = "";
try {
  if (configured)
    client = createGameClient({
      url: env.VITE_SUPABASE_URL,
      key: env.VITE_SUPABASE_ANON_KEY,
    });
} catch {
  configurationError = "Не удалось прочитать настройки подключения.";
}
const title = "Мама, теперь я понимаю белорусский язык!";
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
};
function message(error: unknown) {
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
  const src = imageUrl(image);
  return src ? (
    <img className="illustration" src={src} alt={alt} />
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
        В каждом раунде одна «Разминка» без баллов и 10 зачётных вопросов.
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
              <th key={n}>Р{n}</th>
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
  onJoin: (name: string, avatar: string) => void;
  disabled: boolean;
}) {
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState("fox");
  function submit(e: FormEvent) {
    e.preventDefault();
    onJoin(name.trim(), avatar);
  }
  return (
    <form onSubmit={submit}>
      <label>
        Имя
        <input
          required
          maxLength={40}
          autoComplete="nickname"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Аватар
        <select value={avatar} onChange={(e) => setAvatar(e.target.value)}>
          {Object.entries(avatars).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <button disabled={disabled || !name.trim()}>Присоединиться</button>
    </form>
  );
}
function App() {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [receivedAt, setReceivedAt] = useState(Date.now());
  const [tick, setTick] = useState(Date.now());
  const [error, setError] = useState("");
  const [online, setOnline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [recovery, setRecovery] = useState("");
  const [history, setHistory] = useState<History>([]);
  const [pendingAnswer, setPendingAnswer] = useState<{
    id: string;
    slot: number;
  }>();
  const inFlight = useRef(false);
  const currentRoute = useRef(route);
  currentRoute.current = route;
  const generation = useRef(0);
  const latestSnapshot = useRef<Snapshot | undefined>(undefined);
  function receive(next: Snapshot) {
    const previous = latestSnapshot.current;
    if (
      previous &&
      (Date.parse(next.serverTime) < Date.parse(previous.serverTime) ||
        (next.gameId === previous.gameId && next.version < previous.version))
    )
      return;
    latestSnapshot.current = next;
    setSnapshot(next);
    setReceivedAt(Date.now());
    setOnline(true);
  }
  const createRequest = useRef(crypto.randomUUID());
  const shared = route.view === "screen";
  const player = route.view === "play";
  const host = route.view === "host";
  useEffect(() => {
    const update = () => setRoute(parseRoute(location.hash));
    addEventListener("hashchange", update);
    const timer = setInterval(() => setTick(Date.now()), 250);
    return () => {
      removeEventListener("hashchange", update);
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    generation.current++;
    latestSnapshot.current = undefined;
    setSnapshot(undefined);
    setOnline(false);
    setError("");
    setPendingAnswer(undefined);
    setHistory([]);
    setRecovery("");
    if (!client || !route.code || route.view === "join") return;
    return client.watch(
      route.code,
      (next: Snapshot) => {
        receive(next);
        if (next.question?.myAnswer != null) setPendingAnswer(undefined);
      },
      () => {
        setOnline(false);
        setError(
          "Не удалось получить состояние. Проверь соединение или восстанови доступ.",
        );
      },
    );
  }, [route.code, route.view]);
  async function act(work: () => Promise<unknown>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    const token = generation.current;
    const requested = currentRoute.current;
    try {
      await work();
    } catch (e) {
      if (generation.current === token) setError(message(e));
    } finally {
      // Always reconcile after a mutation: its response can be lost after commit.
      if (client && requested.code && generation.current === token) {
        try {
          const next = (await client.snapshot(requested.code)) as Snapshot;
          receive(next);
        } catch {
          setOnline(false);
        }
      }
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function join(name: string, avatar: string) {
    await act(async () => {
      const result = await client!.joinRoom(route.code, name, avatar);
      if (result.recoveryCode) setRecovery(result.recoveryCode);
      if (route.view === "join") {
        // Keep the secret in memory only. Explicit acknowledgement navigates to the remote.
        if (!result.recoveryCode) go("play", route.code);
      }
    });
  }
  async function recover() {
    await act(async () => {
      const result = await client!.recoverPlayer(
        route.code,
        recoveryInput.trim(),
      );
      setRecovery(result.recoveryCode);
      setRecoveryInput("");
    });
  }
  const q = snapshot?.question;
  const reveal = snapshot?.status === "ANSWER_REVEAL";
  const seconds =
    q && snapshot
      ? secondsLeft(q.deadlineAt, snapshot.serverTime, receivedAt, tick)
      : 0;
  const active = snapshot?.status === "QUESTION_ACTIVE";
  const pending = pendingAnswer?.id === q?.id ? pendingAnswer : undefined;
  const chosen = q?.myAnswer ?? pending?.slot;
  const canControl = host && snapshot?.isHost && online && !busy;
  const link = route.code ? roomLink("join", route.code) : "";
  return (
    <main className={shared ? "shared" : player ? "player" : ""}>
      <header>
        <a className="brand" href="#/">
          Мама, теперь я понимаю!
        </a>
        {!player && !shared && <h1>{title}</h1>}
        {player && <h1>Твой пульт</h1>}
      </header>
      {!client || configurationError ? (
        <section>
          <h2>Подготовка к игре</h2>
          <p>
            {configurationError ||
              "Подключение к игровому серверу ещё не настроено."}
          </p>
          <p>
            Укажи URL Supabase и публичный ключ в настройках приложения.
            Инструкция находится в README проекта.
          </p>
          <Rules />
        </section>
      ) : (
        <>
          {!shared && error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
          {route.view === "home" ? (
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
                    const result = await client!.createRoom(
                      "be-ru",
                      createRequest.current,
                    );
                    go("host", result.code);
                    createRequest.current = crypto.randomUUID();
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
                    maxLength={8}
                    required
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value)}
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
                  {!recovery && (
                    <ProfileForm
                      disabled={busy}
                      onJoin={(name, avatar) => void join(name, avatar)}
                    />
                  )}
                  {recovery ? (
                    <div className="notice">
                      <h3>Твой персанальны код</h3>
                      <p>
                        Сохрани его приватно: он вернёт твои баллы на другом
                        устройстве. После восстановления код меняется.
                      </p>
                      <code className="secret">{recovery}</code>
                      <button onClick={() => go("play", route.code)}>
                        Код сохранён — открыть пульт
                      </button>
                    </div>
                  ) : (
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
                  )}
                </section>
              ) : !snapshot ? (
                <section>
                  <h2>Подключаемся…</h2>
                  <Waiting label="Подключаемся к комнате" />
                  <p>Получаем состояние комнаты.</p>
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
                  {snapshot.contentPreview && !player && !shared && (
                    <p className="notice">
                      Пробный каталог: вопросы и иллюстрации требуют языковой и
                      редакторской проверки.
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
                          void act(async () =>
                            setHistory(await client!.history(route.code)),
                          )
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
                          Нажми «Обновить историю», чтобы загрузить завершённые
                          партии.
                        </p>
                      )}
                    </section>
                  ) : (
                    <>
                      {host && (
                        <section className="host-controls">
                          <h2>Пульт ведущего</h2>
                          <p>
                            Демонстрируй отдельную вкладку общего экрана. Эта
                            панель остаётся приватной.
                          </p>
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
                                  void act(() => client!.start(route.code))
                                }
                              >
                                Начать игру
                              </button>
                            ) : active ? (
                              <button
                                disabled={!canControl}
                                onClick={() =>
                                  void act(() =>
                                    client!.close(route.code, q!.id),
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
                                    ),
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
                                    ),
                                  )
                                }
                              >
                                Сыграть ещё раз
                              </button>
                            )}
                          </div>
                          <p>
                            {roundNames[snapshot.round - 1]} ·{" "}
                            {snapshot.status === "LOBBY"
                              ? "лобби"
                              : snapshot.position === 0
                                ? "Разминка"
                                : `${snapshot.position}/10`}
                          </p>
                          {q && (
                            <p>
                              Ответили {q.answeredCount} из {q.eligibleCount} ·{" "}
                              {seconds} с
                            </p>
                          )}
                          {snapshot.status === "LOBBY" &&
                            !snapshot.playerId && (
                              <details>
                                <summary>Хочу тоже играть</summary>
                                <ProfileForm
                                  disabled={busy}
                                  onJoin={(name, avatar) =>
                                    void join(name, avatar)
                                  }
                                />
                              </details>
                            )}
                          {recovery && (
                            <div className="notice">
                              <p>Сохрани персональный код игрока:</p>
                              <code className="secret">{recovery}</code>
                              <button
                                onClick={() => {
                                  setRecovery("");
                                  go("play", route.code);
                                }}
                              >
                                Открыть свой пульт
                              </button>
                            </div>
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
                        <section>
                          {player ? (
                            <>
                              <div className="meta">
                                <strong>
                                  {snapshot.myProfile?.name ||
                                    snapshot.myResult?.name ||
                                    "Участник"}
                                </strong>
                                <span>Счёт: {snapshot.myScore ?? 0}</span>
                                {snapshot.myResult && (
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
                                  <h2>
                                    {snapshot.position === 0
                                      ? "Разминка"
                                      : `Вопрос ${snapshot.position}/10`}
                                  </h2>
                                  <div className="timer" role="timer">
                                    {seconds} <small>секунд</small>
                                  </div>
                                  <div className="remote">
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
                                              ? "#208B49"
                                              : "#777"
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
                                            ),
                                          );
                                        }}
                                      />
                                    ))}
                                  </div>
                                  <p role="status">
                                    {q.myAnswer != null
                                      ? "Ответ принят"
                                      : pending
                                        ? "Ответ отправлен. Проверяем подтверждение…"
                                        : reveal
                                          ? "Голосование закрыто"
                                          : "Выбери цвет ответа на общем экране"}
                                  </p>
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
                                          ),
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
                                      : "Ведущий откроет следующую карточку."}
                                  </p>
                                  {snapshot.status === "LOBBY" && <Waiting label="Ожидаем начала игры" />}
                                  {snapshot.myResult && (
                                    <p>
                                      По раундам:{" "}
                                      {snapshot.myResult.rounds.join(" / ")}
                                    </p>
                                  )}
                                </>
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
                              <Qr value={link} code={route.code} />
                              </div>
                              <ul className="roster">
                                {snapshot.players?.map((p) => (
                                  <li key={p.id}>
                                    <img
                                      className="avatar"
                                      src={imageUrl(`avatar-${p.avatar}`)}
                                      alt={
                                        (avatars as Record<string, string>)[
                                          p.avatar
                                        ] || p.avatar
                                      }
                                    />
                                    {p.name}
                                  </li>
                                ))}
                              </ul>
                            </>
                          ) : snapshot.status === "RULES" ? (
                            <Rules />
                          ) : snapshot.status === "ROUND_INTRO" ? (
                            <>
                              <small>РАУНД {snapshot.round}/4</small>
                              <h2>{roundNames[snapshot.round - 1]}</h2>
                              <p>{roundInstructions[snapshot.round - 1]}</p>
                              <p>
                                Сначала «Разминка», затем 10 вопросов.{" "}
                                {snapshot.round}{" "}
                                {snapshot.round === 1 ? "балл" : "балла"} за
                                правильный ответ.
                              </p>
                            </>
                          ) : q ? (
                            <>
                              <div className="meta">
                                <span>РАУНД {snapshot.round}/4</span>
                                <strong>
                                  {snapshot.position === 0
                                    ? "Разминка"
                                    : `Вопрос ${snapshot.position}/10`}
                                </strong>
                                <span>
                                  {reveal
                                    ? "Голосование завершено"
                                    : `${seconds} с · ответили ${q.answeredCount}/${q.eligibleCount}`}
                                </span>
                              </div>
                              <h2>{roundNames[snapshot.round - 1]}</h2>
                              {q.prompt?.text && (
                                <h3 className="prompt">{q.prompt.text}</h3>
                              )}
                              {q.prompt?.image && (
                                <div className="scene">
                                  <Illustration image={q.prompt.image} />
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
                                            ? "#208B49"
                                            : "#777"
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
                                        image={option.image}
                                        alt="Вариант ответа"
                                      />
                                    ) : (
                                      <span>{option.text}</span>
                                    )}
                                    {reveal && (
                                      <>
                                        <p className="answer-label">
                                          {option.label}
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
                              <p>
                                {snapshot.status === "ROUND_RESULTS"
                                  ? "Следующий раунд — по команде ведущего."
                                  : "Спасибо за игру!"}
                              </p>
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
      {!shared && <footer>Без спешки. Без звука. Понимаем вместе.</footer>}
    </main>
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
function Qr({ value, code }: { value: string; code: string }) {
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
          <strong className="qr-room-code" aria-label={`Код комнаты ${code}`}>{code}</strong>
        </figcaption>
      </figure>
    );
  } catch {
    return <p>Для входа открой ссылку выше.</p>;
  }
}
createRoot(document.getElementById("root")!).render(<App />);
