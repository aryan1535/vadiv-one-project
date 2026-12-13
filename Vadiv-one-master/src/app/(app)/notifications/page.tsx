import Link from "next/link";
import { guard, allowedLocationIds } from "@/server/auth";
import { notificationsFor } from "@/server/services/notifications";
import { sp1 } from "@/server/queries";
import { PageHeader, Card, Badge, Empty } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatDate } from "@/lib/money";
import { markReadAction } from "./actions";

export default async function Notifications({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await guard("dashboard.view");
  const sp = await searchParams;
  const unreadOnly = sp1(sp.show) !== "all";
  const list = await notificationsFor(user, await allowedLocationIds(user), { take: 150, unreadOnly });
  return (
    <div className="space-y-4">
      <PageHeader title="Notifications" subtitle="Alerts for your role and locations" crumbs={[{ label: "Notifications" }]}
        actions={<><Link className="btn-secondary" href={unreadOnly ? "?show=all" : "?"}>{unreadOnly ? "Show all" : "Unread only"}</Link>{list.some((n) => !n.read) && <ActionForm action={markReadAction} inline submitLabel="Mark all read"><input type="hidden" name="id" value="ALL" /></ActionForm>}</>} />
      <Card bodyClass="p-0">
        {list.length === 0 ? <Empty title="You're all caught up" /> : (
          <ul className="divide-y dark:divide-stone-800">
            {list.map((n) => (
              <li key={n.id} className={`flex items-start justify-between gap-3 px-4 py-3 ${n.read ? "opacity-60" : ""}`}>
                <div><div className="flex items-center gap-2"><Badge tone={n.severity === "CRITICAL" ? "red" : n.severity === "WARNING" ? "amber" : "gray"}>{n.type.replace(/_/g, " ")}</Badge>{n.link ? <Link className="link font-medium" href={n.link}>{n.title}</Link> : <span className="font-medium">{n.title}</span>}</div>
                  {n.body && <p className="mt-1 text-sm text-ink-500">{n.body}</p>}<p className="mt-1 text-[11px] text-ink-500">{formatDate(n.createdAt, true)}</p></div>
                {!n.read && <ActionForm action={markReadAction} inline submitLabel="Mark read" submitClass="btn-ghost btn-sm" hideMessage><input type="hidden" name="id" value={n.id} /></ActionForm>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
