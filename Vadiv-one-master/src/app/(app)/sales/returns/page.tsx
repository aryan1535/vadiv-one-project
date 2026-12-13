import Link from "next/link";
import { guard, allowedLocationIds, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge, Pager, Notice } from "@/components/ui";
import { formatINR, formatDate } from "@/lib/money";
import { pageParams } from "@/server/queries";

export default async function Returns({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await guard("sales.view");
  const sp = await searchParams;
  const { page, take, skip, pageSize } = pageParams(sp);
  const ids = await allowedLocationIds(user);
  const where = ids ? { locationId: { in: ids } } : {};
  const [rows, total] = await Promise.all([db.return.findMany({ where, include: { sale: true, customer: true, items: { include: { variant: true } } }, orderBy: { createdAt: "desc" }, take, skip }), db.return.count({ where })]);
  return (
    <div className="space-y-4">
      <PageHeader title="Returns & exchanges" subtitle="Every return references its original invoice and SKU" crumbs={[{ label: "Sales", href: "/sales" }, { label: "Returns" }]} />
      {sp.done && <Notice>Return recorded. Stock and accounts have been updated.</Notice>}
      {can(user, "sales.create") && <Card title="Start a return"><form action="/sales/returns/new" className="flex gap-2"><input className="input w-80" name="number" placeholder="Invoice number, e.g. INV/JLN/2026-27/00042" required /><button className="btn-primary">Find invoice</button></form></Card>}
      <Card bodyClass="p-0">
        <Table head={["Return", "Date", "Invoice", "Customer", "Items", "Reason", "Resolution", "Amount"]}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="font-mono text-xs">{r.number}</td><td className="text-xs">{formatDate(r.createdAt, true)}</td><td><Link className="link font-mono text-xs" href={`/sales/${r.saleId}`}>{r.sale.number}</Link></td>
              <td className="text-xs">{r.customer?.name ?? "Walk-in"}</td><td className="text-xs">{r.items.map((i) => `${i.variant.sku} ×${i.qty} (${i.condition.toLowerCase()})`).join(", ")}</td>
              <td className="text-xs">{r.reason}</td><td><Badge tone={r.resolution === "REFUND" ? "amber" : "blue"}>{r.resolution}</Badge></td><td className="num">{formatINR(r.amount)}</td>
            </tr>
          ))}
        </Table>
        <Pager page={page} pageSize={pageSize} total={total} params={{}} />
      </Card>
    </div>
  );
}
