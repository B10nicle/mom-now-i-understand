import { readFileSync, writeFileSync } from "node:fs";
import { catalogSql } from "./catalog-lib.mjs";
const catalog = JSON.parse(
  readFileSync(
    process.argv[3] || new URL("../content/catalog.json", import.meta.url),
    "utf8",
  ),
);
const sql = catalogSql(catalog);
if (process.argv[2]) writeFileSync(process.argv[2], sql);
else process.stdout.write(sql);
