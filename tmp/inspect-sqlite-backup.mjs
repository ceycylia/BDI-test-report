import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(":memory:");
const sql = fs
  .readFileSync("backup-production-2026-11-11.sql", "utf8")
  .replace(/^PRAGMA defer_foreign_keys=TRUE;\s*/i, "");
db.exec(`PRAGMA foreign_keys=OFF;\n${sql}`);

const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .all();

for (const { name } of tables) {
  const escapedName = `"${name.replaceAll('"', '""')}"`;
  const { count } = db.prepare(`SELECT COUNT(*) AS count FROM ${escapedName}`).get();
  process.stdout.write(`${name}\t${count}\n`);
}
