"use server";
import { redirect } from "next/navigation";
import crypto from "node:crypto";
import { db } from "@/server/db";
import { login, sha256, hashPassword, validatePasswordStrength } from "@/server/auth";
import { safeMessage, UserError } from "@/server/errors";
import { audit } from "@/server/audit";
import { emailChannel } from "@/server/services/channels";

type S = { ok?: boolean; error?: string; message?: string } | null;

export async function loginAction(_: S, fd: FormData): Promise<S> {
  try {
    await login(String(fd.get("email") ?? ""), String(fd.get("password") ?? ""));
  } catch (e) {
    return { error: safeMessage(e) };
  }
  const next = String(fd.get("next") ?? "/");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function forgotPasswordAction(_: S, fd: FormData): Promise<S> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const user = await db.user.findUnique({ where: { email } });
  if (user && user.active) {
    const token = crypto.randomBytes(32).toString("base64url");
    await db.passwordReset.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 30 * 60000) } });
    const link = `/reset-password?token=${token}`;
    const sent = await emailChannel.send({ to: user.email, subject: "Reset your VADIV ONE password", text: `Open this link within 30 minutes: ${link}` });
    if (!sent.delivered) console.warn(`[VADIV] Email provider not configured. Password reset link for ${user.email}: ${link}`);
  }
  // Same answer whether or not the account exists (no user enumeration).
  return { ok: true, message: "If the account exists, a reset link has been sent. (Without an email provider, an administrator can find the link in the server log.)" };
}

export async function resetPasswordAction(_: S, fd: FormData): Promise<S> {
  try {
    const token = String(fd.get("token") ?? "");
    const pw = String(fd.get("password") ?? "");
    if (pw !== String(fd.get("confirm") ?? "")) throw new UserError("Passwords do not match");
    validatePasswordStrength(pw);
    const row = await db.passwordReset.findUnique({ where: { tokenHash: sha256(token) } });
    if (!row || row.usedAt || row.expiresAt < new Date()) throw new UserError("This reset link is invalid or has expired");
    await db.$transaction([
      db.user.update({ where: { id: row.userId }, data: { passwordHash: await hashPassword(pw), failedLogins: 0, lockedUntil: null } }),
      db.passwordReset.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
      db.session.deleteMany({ where: { userId: row.userId } }),
    ]);
    await audit(db, row.userId, "UPDATE", "User", row.userId, "Password reset via link");
    return { ok: true, message: "Password updated. You can now sign in." };
  } catch (e) {
    return { error: safeMessage(e) };
  }
}
