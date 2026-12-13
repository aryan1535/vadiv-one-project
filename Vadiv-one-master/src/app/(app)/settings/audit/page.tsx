import Link from "next/link";
import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { sp1, pageParams } from "@/server/queries";
import { PageHeader, Card, Table, Filters, Pager } from "@/components/ui";
import { formatDate } from "@/lib/money";

export default async function AuditLog({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await guard("audit.view");
  const sp = await searchParams;
  const entity = sp1(sp.entity), action = sp1(sp.action), userId = sp1(sp.user), q = sp1(sp.q);
  const { page, skip, take } = pageParams(sp, 50);
  const where = { ...(entity ? { entity } : {}), ...(action ? { action } : {}), ...(userId ? { userId } : {}), ...(q ? { OR: [{ summary: { contains: q } }, { entityId: q }] } : {}) };
  const [rows, total, entities, actions, users] = await Promise.all([
    db.auditLog.findMany({ where, include: { user: { select: { name: true } } }, orderBy: { createdAt: "desc" }, skip, take }), db.auditLog.count({ where }),
    db.auditLog.groupBy({ by: ["entity"], _count: true }), db.auditLog.groupBy({ by: ["action"], _count: true }), db.user.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader title="Audit log" subtitle="Append-only record of who changed what. Cannot be edited or switched off from the app." crumbs={[{ label: "Settings", href: "/settings" }, { label: "Audit log" }]} actions={can(me, "audit.export") && <Link className="btn-secondary" href="/api/reports/audit">Export CSV</Link>} />
      <Filters>
        <select className="input w-40" name="entity" defaultValue={entity}><option value="">All entities</option>{entities.map((e) => <option key={e.entity}>{e.entity}</option>)}</select>
        <select className="input w-36" name="action" defaultValue={action}><option value="">All actions</option>{actions.map((a) => <option key={a.action}>{a.action}</option>)}</select>
        <select className="input w-44" name="user" defaultValue={userId}><option value="">All users</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <input className="input w-56" name="q" defaultValue={q} placeholder="Search summary or id" />
      </Filters>
      <Card bodyClass="p-0">
        <Table head={["Time", "User", "Action", "Entity", "Summary"]}>{rows.map((r) => <tr key={r.id}><td className="whitespace-nowrap text-xs">{formatDate(r.createdAt, true)}</td><td className="text-xs">{r.user?.name ?? "system"}</td><td className="text-xs">{r.action}</td><td className="text-xs">{r.entity}</td><td className="text-xs">{r.summary}</td></tr>)}</Table>
        <Pager page={page} pageSize={take} total={total} params={{ entity, action, user: userId, q }} />
      </Card>
    </div>
  );
}
