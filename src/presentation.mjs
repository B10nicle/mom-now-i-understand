export const colors = ["#BD4343", "#3974BD", "#D5A124", "#38945E"];
export const colorNames = ["Красный", "Синий", "Жёлтый", "Зелёный"];
export function capitalizeAnswer(value = "") {
  return value.charAt(0).toLocaleUpperCase("ru-RU") + value.slice(1);
}
export const roundNames = [
  "Что это значит?",
  "Найди картинку!",
  "Как это называется?",
  "Мама, что здесь происходит?",
];
export const roundInstructions = [
  "Выбери русский перевод белорусского слова.",
  "Выбери картинку, которая соответствует слову.",
  "Выбери белорусское название предмета.",
  "Выбери белорусское описание сцены.",
];
export const avatars = {
  hedgehog: "Ёжик",
  fox: "Лиса",
  squirrel: "Белка",
  frog: "Лягушка",
  bear: "Медведь",
  rabbit: "Кролик",
  owl: "Сова",
  duck: "Утка",
  stork: "Аист",
  bison: "Зубр",
};
export function participantCount(n) {
  const last = n % 10,
    hundred = n % 100;
  return `${n} ${hundred >= 11 && hundred <= 14 ? "участников" : last === 1 ? "участник" : last >= 2 && last <= 4 ? "участника" : "участников"}`;
}
export function secondsLeft(
  deadline,
  serverTime,
  receivedAt,
  now = performance.now(),
) {
  return Math.max(
    0,
    Math.ceil(
      (Date.parse(deadline) - Date.parse(serverTime) - Math.max(0, now - receivedAt)) /
        1000,
    ),
  );
}
export function parseRoute(hash) {
  const [path = "", rawCode = ""] = hash.replace(/^#\/?/, "").split("/");
  const code = rawCode.trim().toUpperCase();
  if (
    ["join", "host", "screen", "play", "history"].includes(path) &&
    /^[A-F0-9]{8}$/.test(code)
  )
    return { view: path, code };
  if (["join", "host", "screen", "play", "history"].includes(path))
    return { view: "home", code: "", invalidCode: code };
  return { view: "home", code: "" };
}
export function roomLink(view, code, location = globalThis.location) {
  return `${location.origin}${location.pathname}#/${view}/${code}`;
}
export function imageUrl(image) {
  // Catalog assets are local, versioned SVGs. Never render HTML or remote tracking URLs.
  return typeof image === "string" && /^[a-z0-9-]+$/.test(image)
    ? `./art/${image}.svg`
    : undefined;
}

// Old game snapshots are immutable; normalize the known Russian gender typo at reveal.
export function answerLabel(value = "") {
  return value === "Улитка разлил чай" ? "Улитка разлила чай" : value;
}

export function secondsLabel(n) {
  const last=n%10, hundred=n%100;
  return `${n} ${hundred>=11 && hundred<=14 ? "секунд" : last===1 ? "секунда" : last>=2 && last<=4 ? "секунды" : "секунд"}`;
}
export function hostPhase(snapshot) {
  if(snapshot.question) return snapshot.position>0 ? `${snapshot.position}/10` : "Незачётный вопрос";
  return {LOBBY:"Лобби",RULES:"Правила игры",ROUND_INTRO:"Начало раунда",ROUND_RESULTS:"Итоги раунда",FINAL_RESULTS:"Итоги игры",FINISHED:"Игра завершена"}[snapshot.status] || "Смотри на общий экран";
}
