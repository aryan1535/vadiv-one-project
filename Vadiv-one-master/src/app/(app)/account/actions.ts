"use server";
import { cookies } from "next/headers";
import { db } from "@/server/db";
import { getCurrentUser, verifyPassword, hashPassword, validatePasswordStrength, sha256, SESSION_COOKIE } from "@/server/auth";
import { run, str, type ActionState } from "@/server/action";
import { UserError, AuthzError } from "@/server/errors";
import { audit } from "@/server/audit";

export async function changePasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const u = await getCurrentUser();
    if (!u) throw new AuthzError();
    const row = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    if (!(await verifyPassword(str(fd, "current"), row.passwordHash))) throw new UserError("Current password is incorrect");
    const pw = str(fd, "password");
    if (pw !== str(fd, "confirm")) throw new UserError("Passwords do not match");
    validatePasswordStrength(pw);
    const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
    await db.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(pw) } });
    await db.session.deleteMany({ where: { userId: u.id, NOT: { tokenHash: sha256(token) } } });
    await audit(db, u.id, "UPDATE", "User", u.id, "Changed own password");
    return "Password updated";
  }, "/account");
}
