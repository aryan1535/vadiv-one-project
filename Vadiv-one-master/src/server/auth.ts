import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { db } from "./db";
import { AuthzError, UserError } from "./errors";
import { hasPermission } from "@/lib/permissions";
import { audit } from "./audit";

export const SESSION_COOKIE = "vadiv_session";
const SESSION_HOURS = 12;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  roleName: string;
  permissions: string[];
  scope: "ALL" | "REGION" | "LOCATION";
  locationId: string | null;
  locationName: string | null;
  locationType: string | null;
  regionId: string | null;
};

export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const hashPassword = (pw: string) => bcrypt.hash(pw, 12);
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

export function validatePasswordStrength(pw: string) {
  if (pw.length < 10) throw new UserError("Password must be at least 10 characters");
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) throw new UserError("Password must contain letters and numbers");
}

// Simple in-memory per-IP limiter (single server process, no Redis needed).
const ipHits = new Map<string, number[]>();
function rateLimit(ip: string, limit = 20, windowMs = 10 * 60 * 1000) {
  const now = Date.now();
  const hits = (ipHits.get(ip) ?? []).filter((t) => now - t < windowMs);
  hits.push(now);
  ipHits.set(ip, hits);
  if (hits.length > limit) throw new UserError("Too many login attempts. Please wait a few minutes.");
}

async function clientInfo() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0].trim() || "local", ua: h.get("user-agent") ?? undefined };
}

export async function login(email: string, password: string): Promise<void> {
  const { ip, ua } = await clientInfo();
  rateLimit(ip);
  const normalized = email.trim().toLowerCase();
  const user = await db.user.findUnique({ where: { email: normalized } });
  const fail = async (reason: string) => {
    await db.loginEvent.create({ data: { email: normalized, userId: user?.id, success: false, reason, ip } });
    throw new UserError("Invalid email or password");
  };
  if (!user || !user.active) return fail("unknown or inactive");
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await db.loginEvent.create({ data: { email: normalized, userId: user.id, success: false, reason: "locked", ip } });
    throw new UserError(`Account locked after repeated failures. Try again after ${user.lockedUntil.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })}.`);
  }
  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    const failed = user.failedLogins + 1;
    await db.user.update({
      where: { id: user.id },
      data: { failedLogins: failed, lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60000) : null },
    });
    return fail("bad password");
  }
  await db.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
  await db.loginEvent.create({ data: { email: normalized, userId: user.id, success: true, ip } });
  await createSession(user.id, ip, ua);
  await audit(db, user.id, "LOGIN", "User", user.id, `${user.email} signed in`);
}

export async function createSession(userId: string, ip?: string, ua?: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 3600 * 1000);
  await db.session.create({ data: { tokenHash: sha256(token), userId, expiresAt, ip, userAgent: ua } });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    expires: expiresAt,
  });
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: sha256(token) } });
  jar.delete(SESSION_COOKIE);
}

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: { include: { role: true, location: true } } },
  });
  if (!session || session.expiresAt < new Date() || !session.user.active) return null;
  const u = session.user;
  let permissions: string[] = [];
  try {
    permissions = JSON.parse(u.role.permissions);
  } catch {
    permissions = [];
  }
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    roleName: u.role.name,
    permissions,
    scope: (u.role.scope as CurrentUser["scope"]) ?? "LOCATION",
    locationId: u.locationId,
    locationName: u.location?.name ?? null,
    locationType: u.location?.type ?? null,
    regionId: u.regionId,
  };
});

/** For pages: redirect to login when signed out, to /forbidden when lacking permission. */
export async function guard(permission?: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (permission && !hasPermission(user.permissions, permission)) redirect(`/forbidden?p=${encodeURIComponent(permission)}`);
  return user;
}

/** For server actions and API routes: throw instead of redirecting. */
export async function requirePermission(permission: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new AuthzError("Your session has expired. Please sign in again.");
  if (!hasPermission(user.permissions, permission)) throw new AuthzError();
  return user;
}

export function can(user: CurrentUser, permission: string) {
  return hasPermission(user.permissions, permission);
}

/** Location ids the user may see; null means unrestricted. */
export async function allowedLocationIds(user: CurrentUser): Promise<string[] | null> {
  if (user.scope === "ALL") return null;
  if (user.scope === "REGION") {
    if (!user.regionId) return user.locationId ? [user.locationId] : [];
    const locs = await db.location.findMany({ where: { regionId: user.regionId }, select: { id: true } });
    return locs.map((l) => l.id);
  }
  return user.locationId ? [user.locationId] : [];
}

export async function assertLocationAccess(user: CurrentUser, locationId: string) {
  const allowed = await allowedLocationIds(user);
  if (allowed && !allowed.includes(locationId)) throw new AuthzError("You do not have access to this location");
}

/** Prisma `where` fragment restricting a locationId column to the user's scope. */
export async function locationFilter(user: CurrentUser, field = "locationId"): Promise<Record<string, unknown>> {
  const allowed = await allowedLocationIds(user);
  return allowed ? { [field]: { in: allowed } } : {};
}
