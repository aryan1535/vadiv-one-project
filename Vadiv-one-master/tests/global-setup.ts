// Creates a fresh, empty test database (prisma/test.db) from the migrations before the test run.
// The demo database (prisma/vadiv.db) is never touched.
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export default function setup() {
  const file = path.resolve(__dirname, "../prisma/test.db");
  for (const f of [file, `${file}-journal`]) if (fs.existsSync(f)) fs.unlinkSync(f);
  execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: "file:./test.db" }, cwd: path.resolve(__dirname, "..") });
}
