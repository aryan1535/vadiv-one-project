import { NextResponse, type NextRequest } from "next/server";
import crypto from "node:crypto";
import { runDailyChecks } from "@/server/services/automation";

// Call with header "Authorization: Bearer <JOBS_TOKEN>" (from .env). Disabled when JOBS_TOKEN is not set.
export async function POST(req: NextRequest) {
  const token = process.env.JOBS_TOKEN;
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!token || token.length < 16) return NextResponse.json({ error: "JOBS_TOKEN not configured" }, { status: 503 });
  const ok = given.length === token.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(token));
  if (!ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ ok: true, results: await runDailyChecks() });
}
