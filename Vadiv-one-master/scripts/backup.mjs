// Copies the SQLite database to backups/vadiv-YYYY-MM-DD-HHmm.db and keeps the newest 30.
// Usage: npm run backup   (safe while the app runs: uses SQLite's online VACUUM INTO)
import { PrismaClient } from "@prisma/client";
import fs from "node:fs";
import path from "node:path";

const url = process.env.DATABASE_URL ?? "file:./vadiv.db";
if (!url.startsWith("file:")) {
  console.error("DATABASE_URL is not SQLite. For PostgreSQL use pg_dump (see docs/DEPLOYMENT.md).");
  process.exit(1);
}
const dir = path.resolve("backups");
fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
const target = path.join(dir, `vadiv-${stamp}.db`).replace(/\\/g, "/");
const db = new PrismaClient();
try {
  await db.$executeRawUnsafe(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  console.log(`Backup written: ${target}`);
  const files = fs.readdirSync(dir).filter((f) => /^vadiv-.*\.db$/.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - 30))) fs.unlinkSync(path.join(dir, f));
} finally {
  await db.$disconnect();
}
