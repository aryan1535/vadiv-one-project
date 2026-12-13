import Link from "next/link";
import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge, Filters, Stat } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatDate } from "@/lib/money";
import { sp1 } from "@/server/queries";
import { closeInteractionAction } from "../actions";

export default async function Cases({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await guard("crm.view");
  const sp = await searchParams;
  const status = sp1(sp.status) || "OPEN", type = sp1(sp.type);
  const rows = await db.customerInteraction.findMany({ where: { type: type ? type : { in: ["COMPLAINT", "FOLLOW_UP", "WARRANTY", "CALL"] }, ...(status !== "ALL" ? { status } : {}) }, include: { customer: true }, orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }], take: 200 });
  const ratings = await db.customerInteraction.aggregate({ where: { rating: { not: null } }, _avg: { rating: true }, _count: { rating: true } });
  return (
    <div className="space-y-4">
      <PageHeader title="Support cases, complaints & warranty" crumbs={[{ label: "CRM", href: "/crm" }, { label: "Cases" }]} />
      <div className="grid grid-cols-3 gap-3"><Stat label="Shown" value={rows.length} /><Stat label="Overdue" value={rows.filter((r) => r.status === "OPEN" && r.dueDate && r.dueDate < new Date()).length} tone="warn" /><Stat label="Satisfaction" value={ratings._avg.rating ? `${ratings._avg.rating.toFixed(1)} / 5` : "—"} hint={`${ratings._count.rating} ratings`} /></div>
      <Card bodyClass="p-0">
        <div className="p-4 pb-0"><Filters>
          <select className="input w-36" name="status" defaultValue={status}><option>OPEN</option><option>CLOSED</option><option value="ALL">All</option></select>
          <select className="input w-40" name="type" defaultValue={type}><option value="">All case types</option><option>COMPLAINT</option><option>WARRANTY</option><option>FOLLOW_UP</option><option>CALL</option></select>
        </Filters></div>
        <Table head={["Opened", "Customer", "Type", "Subject", "Due", "Status", ""]}>
          {rows.map((r) => <tr key={r.id}><td className="text-xs">{formatDate(r.createdAt)}</td><td><Link className="link" href={`/crm/customers/${r.customerId}`}>{r.customer.name}</Link></td><td><Badge>{r.type}</Badge></td><td className="text-xs">{r.subject}<div className="text-ink-500">{r.body}</div></td><td className="text-xs">{formatDate(r.dueDate)}</td><td><Badge>{r.status}</Badge></td>
            <td>{r.status === "OPEN" && can(user, "crm.edit") && <ActionForm action={closeInteractionAction} inline submitLabel="Resolve" submitClass="btn-secondary btn-sm"><input type="hidden" name="id" value={r.id} /><input className="input w-40 py-1" name="resolution" placeholder="Resolution" /></ActionForm>}</td></tr>)}
        </Table>
      </Card>
    </div>
  );
}
