import Link from "next/link";
import { guard, allowedLocationIds, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Filters, Pager, Badge } from "@/components/ui";
import { formatINR, formatDate } from "@/lib/money";
import { pageParams, sp1, userLocations } from "@/server/queries";
import { rangeFromParams } from "@/server/analytics";
import { SELLING_TYPES } from "@/lib/constants";

export default async function SalesHistory({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await guard("sales.view");
  const sp = await searchParams;
  const { page, take, skip, pageSize } = pageParams(sp);
  const ids = await allowedLocationIds(user);
  const r = rangeFromParams(sp, 30);
  const locationId = sp1(sp.location), q = sp1(sp.q);
  const where = {
    createdAt: { gte: r.from, lt: r.to },
    ...(locationId && (!ids || ids.includes(locationId)) ? { locationId } : ids ? { locationId: { in: ids } } : {}),
    ...(q ? { OR: [{ number: { contains: q } }, { customer: { OR: [{ name: { contains: q } }, { phone: { contains: q } }] } }] } : {}),
  };
  const [sales, total, agg, stores] = await Promise.all([
    db.sale.findMany({ where, include: { customer: true, location: true, payments: true, _count: { select: { items: true } } }, orderBy: { createdAt: "desc" }, take, skip }),
    db.sale.count({ where }), db.sale.aggregate({ where, _sum: { total: true, taxTotal: true, discountTotal: true } }), userLocations(user, SELLING_TYPES),
  ]);
  return (
    <div>
      <PageHeader title="Sales history" subtitle={`${total} invoices · ${formatINR(agg._sum.total ?? 0)} incl. GST ${formatINR(agg._sum.taxTotal ?? 0)} · discounts ${formatINR(agg._sum.discountTotal ?? 0)}`} crumbs={[{ label: "Sales" }]}
        actions={<>{can(user, "sales.create") && <Link className="btn-primary" href="/pos">New sale</Link>}<Link className="btn-secondary" href={`/api/reports/sales?from=${r.fromKey}&to=${r.toKey}${locationId ? `&location=${locationId}` : ""}`}>Export CSV</Link></>} />
      <Card bodyClass="p-0">
        <div className="p-4 pb-0"><Filters>
          <input className="input w-40" type="date" name="from" defaultValue={r.fromKey} /><input className="input w-40" type="date" name="to" defaultValue={r.toKey} />
          <select className="input w-56" name="location" defaultValue={locationId}><option value="">All my stores</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <input className="input w-56" name="q" placeholder="Invoice, customer name or phone" defaultValue={q} />
        </Filters></div>
        <Table head={["Invoice", "Date", "Store", "Customer", "Items", "Payment", "Total", "Status"]}>
          {sales.map((s) => (
            <tr key={s.id}>
              <td><Link className="link font-mono text-xs" href={`/sales/${s.id}`}>{s.number}</Link></td><td className="whitespace-nowrap text-xs">{formatDate(s.createdAt, true)}</td>
              <td className="text-xs">{s.location.name}</td><td className="text-xs">{s.customer ? <Link className="link" href={`/crm/customers/${s.customer.id}`}>{s.customer.name}</Link> : "Walk-in"}</td>
              <td className="num">{s._count.items}</td><td className="text-xs">{[...new Set(s.payments.map((p) => p.method))].join(" + ")}</td>
              <td className="num font-medium">{formatINR(s.total)}</td><td><Badge>{s.status}</Badge></td>
            </tr>
          ))}
        </Table>
        <Pager page={page} pageSize={pageSize} total={total} params={{ from: r.fromKey, to: r.toKey, location: locationId, q }} />
      </Card>
    </div>
  );
}
