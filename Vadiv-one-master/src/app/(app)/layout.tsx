import { guard, allowedLocationIds, logout } from "@/server/auth";
import { redirect } from "next/navigation";
import { NAV } from "@/lib/nav";
import { hasPermission } from "@/lib/permissions";
import { Shell } from "@/components/client/Shell";
import { notificationsFor } from "@/server/services/notifications";
import { db } from "@/server/db";
import { LowStockPopupLoader } from "./low-stock-popup";

export const dynamic = "force-dynamic";

async function logoutAction() {
  "use server";
  await logout();
  redirect("/login");
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await guard();
  const nav = NAV.filter((n) => hasPermission(user.permissions, n.permission)).map((n) => ({
    ...n,
    children: n.children?.filter((c) => !c.permission || hasPermission(user.permissions, c.permission)),
  }));
  const allowed = await allowedLocationIds(user);
  const unread = (await notificationsFor(user, allowed, { unreadOnly: true, take: 100 })).length;
  const demo = !!(await db.systemSetting.findUnique({ where: { key: "demo.seeded" } }));
  return (
    <Shell nav={nav} user={{ name: user.name, roleName: user.roleName, locationName: user.locationName }} unread={unread} demo={demo} logoutAction={logoutAction}>
      <LowStockPopupLoader user={user} />
      {children}
    </Shell>
  );
}
