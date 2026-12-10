export const colors = ["#BD4343", "#3974BD", "#D5A124", "#38945E"];
export const colorNames = ["Красный", "Синий", "Жёлтый", "Зелёный"];
export const roundNames = [
  "Што гэта значыць?",
  "Знайдзі карцінку!",
  "Як гэта называецца?",
  "Мама, што тут адбываецца?",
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
  return `${n} ${hundred >= 11 && hundred <= 14 ? "удзельнікаў" : last === 1 ? "удзельнік" : last >= 2 && last <= 4 ? "удзельнікі" : "удзельнікаў"}`;
}
export function secondsLeft(
  deadline,
  serverTime,
  receivedAt,
  now = Date.now(),
) {
  return Math.max(
    0,
    Math.ceil(
      (Date.parse(deadline) - Date.parse(serverTime) - (now - receivedAt)) /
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
