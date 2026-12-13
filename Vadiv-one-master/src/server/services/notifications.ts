import type { Tx } from "../db";
import { db } from "../db";
import type { CurrentUser } from "../auth";
import { hasPermission } from "@/lib/permissions";

export type NotifyInput = {
  type: string;
  title: string;
  body?: string;
  link?: string;
  severity?: "INFO" | "WARNING" | "CRITICAL";
  userId?: string;
  permission?: string;
  locationId?: string | null;
  dedupeKey?: string;
};

/** Create an in-app notification. A dedupeKey makes repeated triggers (e.g. low stock on every sale) idempotent. */
export async function notify(client: Tx | typeof db, n: NotifyInput) {
  const data = {
    type: n.type,
    title: n.title,
    body: n.body,
    link: n.link,
    severity: n.severity ?? "INFO",
    userId: n.userId,
    permission: n.permission,
    locationId: n.locationId ?? null,
    dedupeKey: n.dedupeKey,
  };
  if (n.dedupeKey) {
    await client.notification.upsert({ where: { dedupeKey: n.dedupeKey }, create: data, update: { body: n.body } });
  } else {
    await client.notification.create({ data });
  }
  // External channels (email / WhatsApp) go through providers in ./channels.ts and are skipped
  // when no provider is configured; in-app delivery always happens.
}

/** Notifications visible to a user: addressed to them, or to a permission they hold within their location scope. */
export async function notificationsFor(user: CurrentUser, allowedLocations: string[] | null, opts: { take?: number; unreadOnly?: boolean } = {}) {
  const rows = await db.notification.findMany({
    where: {
      OR: [
        { userId: user.id },
        {
          userId: null,
          ...(allowedLocations ? { OR: [{ locationId: null }, { locationId: { in: allowedLocations } }] } : {}),
        },
      ],
    },
    include: { reads: { where: { userId: user.id } } },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const visible = rows
    .filter((r) => r.userId === user.id || !r.permission || hasPermission(user.permissions, r.permission))
    .map((r) => ({ ...r, read: r.reads.length > 0 }))
    .filter((r) => !opts.unreadOnly || !r.read);
  return visible.slice(0, opts.take ?? 100);
}
