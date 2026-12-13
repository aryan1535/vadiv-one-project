import Link from "next/link";
import { guard, allowedLocationIds, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Filters, Pager, Badge } from "@/components/ui";
import { formatDate } from "@/lib/money";
import { pageParams, sp1 } from "@/server/queries";
import { TRANSFER_STATUS } from "@/lib/constants";

export default async function Transfers({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await guard("inventory.view");
  const sp = await searchParams;
  const { page, take, skip, pageSize } = pageParams(sp);
  const ids = await allowedLocationIds(user);
  const status = sp1(sp.status), type = sp1(sp.type);
  const where = { ...(ids ? { OR: [{ toLocationId: { in: ids } }, { fromLocationId: { in: ids } }] } : {}), ...(status ? { status } : {}), ...(type ? { type } : {}) };
  const [rows, total] = await Promise.all([
    db.stockTransfer.findMany({ where, include: { fromLocation: true, toLocation: true, items: true }, orderBy: { createdAt: "desc" }, take, skip }),
    db.stockTransfer.count({ where }),
  ]);
  return (
    <div>
      <PageHeader title="Transfers & replenishment" subtitle="Request → approve (reserves stock) → pick & dispatch → receive" crumbs={[{ label: "Inventory", href: "/inventory" }, { label: "Transfers" }]}
        actions={can(user, "inventory.create") && <Link className="btn-primary" href="/inventory/transfers/new">New request</Link>} />
      <Card bodyClass="p-0">
        <div className="p-4 pb-0"><Filters>
          <select className="input w-44" name="status" defaultValue={status}><option value="">All statuses</option>{TRANSFER_STATUS.map((s) => <option key={s}>{s}</option>)}</select>
          <select className="input w-44" name="type" defaultValue={type}><option value="">All types</option><option>TRANSFER</option><option>REPLENISHMENT</option></select>
        </Filters></div>
        <Table head={["Number", "Type", "From", "To", "Pairs", "Requested", "Status"]}>
          {rows.map((t) => (
            <tr key={t.id}>
              <td><Link className="link" href={`/inventory/transfers/${t.id}`}>{t.number}</Link></td><td className="text-xs">{t.type}</td>
              <td className="text-xs">{t.fromLocation.name}</td><td className="text-xs">{t.toLocation.name}</td>
              <td className="num">{t.items.reduce((a, i) => a + (i.qtyDispatched || i.qtyApproved || i.qtyRequested), 0)}</td>
              <td className="text-xs">{formatDate(t.createdAt)}</td><td><Badge>{t.status}</Badge></td>
            </tr>
          ))}
        </Table>
        <Pager page={page} pageSize={pageSize} total={total} params={{ status, type }} />
      </Card>
    </div>
  );
}
