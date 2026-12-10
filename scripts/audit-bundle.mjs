import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const catalog = JSON.parse(
  readFileSync(new URL("../content/catalog.json", import.meta.url)),
);
const forbidden = [
  "correct_slot",
  "recovery_hash",
  "reviewed_by",
  ...catalog.questions.map((q) => q.key),
];
function audit(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) audit(path);
    else if (/\.(js|json|map|sql)$/.test(entry.name)) {
      const source = readFileSync(path, "utf8");
      for (const token of forbidden)
        if (source.includes(token))
          throw new Error(`Server catalog marker ${token} in ${path}`);
    }
  }
}
audit("dist");
console.log(
  "Frontend bundle contains no source catalog keys or private database markers.",
);
