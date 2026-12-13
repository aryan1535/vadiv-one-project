import Link from "next/link";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Filters, Badge, Pager, Stat } from "@/components/ui";
import { formatINR, formatDate } from "@/lib/money";
import { pageParams, sp1 } from "@/server/queries";
import { PO_STATUS } from "@/lib/constants";

export default async function PurchaseOrders({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await guard("purchasing.view");
  const sp = await searchParams;
  const { page, take, skip, pageSize } = pageParams(sp);
  const ids = await allowedLocationIds(user);
  const status = sp1(sp.status);
  const where = { ...(ids ? { locationId: { in: ids } } : {}), ...(status ? { status } : {}) };
  const [rows, total, open, overdue] = await Promise.all([
    db.purchaseOrder.findMany({ where, include: { supplier: true, location: true }, orderBy: { createdAt: "desc" }, take, skip }), db.purchaseOrder.count({ where }),
    db.purchaseOrder.aggregate({ where: { status: { in: ["APPROVED", "PARTIALLY_RECEIVED"] } }, _sum: { total: true }, _count: true }),
    db.purchaseOrder.count({ where: { status: { in: ["APPROVED", "PARTIALLY_RECEIVED"] }, expectedDate: { lt: new Date() } } }),
  ]);
  const pending = await db.purchaseOrder.count({ where: { status: "PENDING_APPROVAL" } });
  return (
    <div className="space-y-4">
      <PageHeader title="Purchase orders" subtitle="Drafts act as purchase requisitions until submitted for approval" crumbs={[{ label: "Purchasing" }]} actions={can(user, "purchasing.create") && <Link className="btn-primary" href="/purchasing/orders/new">New requisition / PO</Link>} />
      <div className="grid grid-cols-3 gap-3"><Stat label="Awaiting approval" value={pending} tone={pending ? "warn" : "default"} href="/purchasing?status=PENDING_APPROVAL" /><Stat label="Open (to receive)" value={open._count} hint={formatINR(open._sum.total ?? 0, { compact: true })} /><Stat label="Past expected date" value={overdue} tone={overdue ? "bad" : "good"} /></div>
      <Card bodyClass="p-0">
        <div className="p-4 pb-0"><Filters><select className="input w-56" name="status" defaultValue={status}><option value="">All statuses</option>{PO_STATUS.map((s) => <option key={s}>{s}</option>)}</select></Filters></div>
        <Table head={["PO", "Supplier", "Deliver to", "Created", "Expected", "Total", "Status"]}>
          {rows.map((p) => <tr key={p.id}><td><Link className="link font-mono text-xs" href={`/purchasing/orders/${p.id}`}>{p.number}</Link></td><td>{p.supplier.name}</td><td className="text-xs">{p.location.name}</td><td className="text-xs">{formatDate(p.createdAt)}</td><td className="text-xs">{formatDate(p.expectedDate)}</td><td className="num">{formatINR(p.total)}</td><td><Badge>{p.status}</Badge></td></tr>)}
        </Table>
        <Pager page={page} pageSize={pageSize} total={total} params={{ status }} />
      </Card>
    </div>
  );
}
