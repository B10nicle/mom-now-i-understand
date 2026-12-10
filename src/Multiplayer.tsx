import { useEffect, useState } from 'react';
import { game, watchRoom, type Snapshot, type Result } from './multiplayer';

const colors = ['#BD4343', '#3974BD', '#D5A124', '#38945E'];
const rounds = ['Што гэта значыць?', 'Знайдзі карцінку!', 'Як гэта называецца?', 'Мама, што тут адбываецца?'];
const avatars = { hedgehog:'🦔', fox:'🦊', squirrel:'🐿️', frog:'🐸', bear:'🐻', rabbit:'🐰', owl:'🦉', duck:'🦆', stork:'🐦', bison:'🦬' };
const avatarIcon = (id: string) => avatars[id as keyof typeof avatars] ?? '👤';
const participantLabel = (n: number) => n % 100 >= 11 && n % 100 <= 14 ? 'удзельнікаў' : n % 10 === 1 ? 'удзельнік' : n % 10 >= 2 && n % 10 <= 4 ? 'удзельнікі' : 'удзельнікаў';
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);

export function Multiplayer() {
  const [route, setRoute] = useState(location.hash.slice(1));
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState('fox');
  const [secret, setSecret] = useState('');
  const [recovery, setRecovery] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [history, setHistory] = useState<{gameId: string; finishedAt: string; leaderboard: Result[]}[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const [offset, setOffset] = useState(0);
  const [, mode, room] = route.split('/');
  const active = ['host','screen','play'].includes(mode) && !!room;
  useEffect(() => {
    const change = () => setRoute(location.hash.slice(1));
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  useEffect(() => {
    setSnapshot(undefined);
    setHistory(undefined);
    setError('');
    if (!active) return;
    return watchRoom(room, s => {
      setSnapshot(s);
      setOffset(Date.parse(s.serverTime) - Date.now());
      setError('');
    }, e => setError(errorText(e)));
  }, [room, active]);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true); setError('');
    try { await action(); } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }
  const go = (path: string) => { location.hash = path; };
  const enter = (value: string) => go('/play/' + encodeURIComponent(value.trim().toUpperCase()));
  const s = snapshot, q = s?.question;
  const seconds = q ? Math.max(0, Math.ceil((Date.parse(q.deadlineAt) - clock - offset) / 1000)) : 0;
  const revealed = s?.status === 'ANSWER_REVEAL';
  const screen = mode === 'screen' && s?.isHost;
  const host = mode === 'host' && s?.isHost;
  const player = mode === 'play';
  const invite = room ? location.href.split('#')[0] + '#/join/' + room : '';
  return <main>
    <header><small>Mom, Now I Understand!</small><h1>Мама, цяпер я разумею беларускую мову!</h1></header>
    {error && <p role="alert">{error}</p>}
    {recovery && <section><strong>Персональный код восстановления</strong><p>{recovery}</p><p>Сохраните его. Не показывайте другим игрокам.</p><button onClick={() => setRecovery('')}>Закрыть</button></section>}
    {!active ? <section>
      {mode !== 'join' && <button disabled={busy} onClick={() => void run(async () => { const r = await game.create(); go('/host/' + r.code); })}>Стварыць гульню</button>}
      <h2>Далучыцца да гульні</h2>
      <form onSubmit={e => { e.preventDefault(); void run(async () => {
        const c = (room || code).trim().toUpperCase();
        const r = secret ? await game.recover(c, secret.trim()) : await game.join(c, name.trim(), avatar);
        setRecovery(r.recoveryCode || ''); setSecret(''); enter(c);
      }); }}>
        <label>Код комнаты <input required value={room || code} readOnly={!!room} onChange={e => setCode(e.target.value)} /></label>
        <label>Имя <input required={!secret} maxLength={40} value={name} onChange={e => setName(e.target.value)} /></label>
        <label>Аватар <select value={avatar} onChange={e => setAvatar(e.target.value)}>{Object.entries(avatars).map(([id, emoji]) => <option key={id} value={id}>{emoji}</option>)}</select></label>
        <label>Код восстановления (если есть) <input type="password" autoComplete="off" value={secret} onChange={e => setSecret(e.target.value)} /></label>
        <button disabled={busy}>Далучыцца</button>
      </form>
    </section> : !s ? <section><p>Подключение к комнате {room}…</p><a href={'#/join/' + room}>Регистрация или восстановление</a></section> : <section>
      <p>Пакой {s.code} · {s.status}</p>
      {host && <nav><a target="_blank" rel="noopener" href={'#/screen/' + room}>Открыть общий экран</a> · <a target="_blank" rel="noopener" href={invite}>Войти как игрок</a></nav>}
      {s.status === 'LOBBY' && <><h2>Лобі</h2>{!player && <p>Ссылка для игроков: <a href={invite}>{invite}</a></p>}<p>{s.players?.length ?? 0} {participantLabel(s.players?.length ?? 0)}</p>{s.players?.map(p => <p key={p.id}>{avatarIcon(p.avatar)} {p.name}</p>)}</>}
      {s.status === 'RULES' && <><h2>Правілы гульні</h2><p>Смотри на общий экран. Четыре раунда, в каждом разминка и десять зачётных вопросов. Ответ после нуля принимается до закрытия голосования.</p></>}
      {s.status === 'ROUND_INTRO' && <h2>{rounds[s.round - 1]}</h2>}
      {q && <>
        <div className="meta"><span>РАЎНД {s.round}/4</span><span>{s.position === 0 ? 'Размінка' : s.position + '/10'}</span><strong>{String(Math.floor(seconds / 60)).padStart(2,'0')}:{String(seconds % 60).padStart(2,'0')}</strong></div>
        {seconds === 0 && !revealed && <p>Время истекло — отвечать ещё можно.</p>}
        {screen && <><h2>{q.prompt?.text}</h2>{q.prompt?.image && <img src={q.prompt.image} alt="" />}<div className="answers">{q.options?.map((o,i) => <div key={i} style={{background: revealed ? (i === q.correctSlot ? '#208B49' : '#777') : colors[i]}}>{o.image ? <img src={o.image} alt="" /> : o.text}{revealed && <><p>{o.label}</p><small>{q.percentages?.[i] ?? 0}%</small></>}</div>)}</div></>}
        {player && <><p>Баллы: {s.myScore ?? 0}</p><div className="remote">{colors.map((c,i) => <button key={c} aria-label={['Красный','Синий','Жёлтый','Зелёный'][i]} disabled={busy || revealed || q.myAnswer !== null || !s.playerId} style={{background: revealed ? (i === q.correctSlot ? '#208B49' : '#777') : c, opacity: q.myAnswer !== null && q.myAnswer !== i && !revealed ? .35 : 1}} onClick={() => void run(async () => { await game.answer(room,q.id,i); setSnapshot(await game.snapshot(room)); })}/>)}</div>{q.myAnswer !== null && <p>Ответ принят</p>}{!s.playerId && <a href={'#/join/' + room}>Зарегистрироваться как игрок</a>}</>}
        {!player && <p>Ответили: {q.answeredCount}/{q.eligibleCount}</p>}
      </>}
      {['ROUND_RESULTS','FINAL_RESULTS','FINISHED'].includes(s.status) && <><h2>Вынікі</h2>{(s.myResult || s.leaderboard?.find(p => p.playerId === s.playerId)) && player && <p>Место: {(s.myResult || s.leaderboard?.find(p => p.playerId === s.playerId))?.place}; баллы: {s.myScore ?? 0}</p>}{screen && s.leaderboard?.map(p => <p key={p.playerId}>{p.place}. {avatarIcon(p.avatar)} {p.name} — {p.score}</p>)}</>}
      {host && <div>
        <button disabled={busy} onClick={() => void run(async () => setHistory(await game.history(room)))}>История игр</button>
        {history && <section><h2>История игр</h2><button onClick={() => setHistory(undefined)}>Закрыть</button>{history.length === 0 && <p>Завершённых игр пока нет.</p>}{history.map(h => <article key={h.gameId}><h3>{new Date(h.finishedAt).toLocaleString('ru-RU')}</h3>{h.leaderboard.map(p => <p key={p.playerId}>{p.place}. {avatarIcon(p.avatar)} {p.name} — {p.score}</p>)}</article>)}</section>}
        {s.status === 'LOBBY' ? <button disabled={busy} onClick={() => void run(() => game.start(room))}>Пачаць гульню</button> : s.status === 'QUESTION_ACTIVE' && q ? <button disabled={busy} onClick={() => void run(() => game.close(room,q.id))}>Завершить голосование</button> : s.status === 'FINISHED' ? <button disabled={busy} onClick={() => void run(() => game.rematch(room))}>Гуляць яшчэ раз</button> : <button disabled={busy} onClick={() => void run(() => game.advance(room,s.version))}>Далее</button>}
      </div>}
      <p><a href="#/">На главную</a></p>
    </section>}
  </main>;
}
