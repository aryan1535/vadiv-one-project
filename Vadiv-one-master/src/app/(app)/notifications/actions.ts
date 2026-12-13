"use server";
import { db } from "@/server/db";
import { requirePermission, allowedLocationIds } from "@/server/auth";
import { run, str, type ActionState } from "@/server/action";
import { notificationsFor } from "@/server/services/notifications";

export async function markReadAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("dashboard.view");
    const id = str(fd, "id");
    const visible = await notificationsFor(user, await allowedLocationIds(user), { take: 300, unreadOnly: true });
    const ids = id === "ALL" ? visible.map((n) => n.id) : visible.filter((n) => n.id === id).map((n) => n.id);
    for (const nid of ids) await db.notificationRead.upsert({ where: { notificationId_userId: { notificationId: nid, userId: user.id } }, create: { notificationId: nid, userId: user.id }, update: {} });
    return `${ids.length} marked read`;
  }, "/");
}
