import Link from "next/link";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge, Stat } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR, formatDate, paiseToRupeeString } from "@/lib/money";
import { franchisePaymentAction } from "../../franchise/actions";

export default async function Receivables() {
  const user = await guard("finance.view");
  const ids = await allowedLocationIds(user);
  const where = { status: { not: "PAID" }, ...(ids ? { franchise: { location: { id: { in: ids } } } } : {}) };
  const invoices = await db.franchiseInvoice.findMany({ where, include: { franchise: true }, orderBy: { dueDate: "asc" } });
  const now = Date.now();
  const byFr = new Map<string, { name: string; id: string; due: number; overdue: number; oldest: number }>();
  for (const i of invoices) { const g = byFr.get(i.franchiseId) ?? { name: i.franchise.name, id: i.franchiseId, due: 0, overdue: 0, oldest: 0 }; const bal = i.total - i.paid; g.due += bal; const late = Math.floor((now - i.dueDate.getTime()) / 86400000); if (late > 0) { g.overdue += bal; g.oldest = Math.max(g.oldest, late); } byFr.set(i.franchiseId, g); }
  const credit = await db.customer.aggregate({ where: { storeCredit: { gt: 0 } }, _sum: { storeCredit: true }, _count: true });
  return (
    <div className="space-y-4">
      <PageHeader title="Receivables" subtitle="Franchise dues: stock invoices, royalty and fees" crumbs={[{ label: "Finance", href: "/finance" }, { label: "Receivables" }]} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Franchise dues" value={formatINR(invoices.reduce((a, i) => a + i.total - i.paid, 0), { compact: true })} />
        <Stat label="Overdue" value={formatINR([...byFr.values()].reduce((a, g) => a + g.overdue, 0), { compact: true })} tone="warn" />
        <Stat label="Open invoices" value={invoices.length} />
        {!ids && <Stat label="Customer store credit (liability)" value={formatINR(credit._sum.storeCredit ?? 0, { compact: true })} hint={`${credit._count} customers`} />}
      </div>
      <Card title="By franchise" bodyClass="p-0"><Table head={["Franchise", "Outstanding", "Overdue", "Oldest overdue"]}>{[...byFr.values()].map((g) => <tr key={g.id}><td><Link className="link" href={`/franchise/${g.id}`}>{g.name}</Link></td><td className="num">{formatINR(g.due)}</td><td className="num">{formatINR(g.overdue)}</td><td className="num">{g.oldest ? `${g.oldest} days` : "—"}</td></tr>)}</Table></Card>
      <Card title="Open invoices" bodyClass="p-0">
        <Table head={["Invoice", "Franchise", "Type", "Date", "Due", "Total", "Paid", "Balance", "Status", ""]}>
          {invoices.map((i) => <tr key={i.id}><td className="font-mono text-xs">{i.number}</td><td>{i.franchise.name}</td><td>{i.type}</td><td className="text-xs">{formatDate(i.createdAt)}</td><td className={`text-xs ${i.dueDate.getTime() < now ? "font-semibold text-red-700" : ""}`}>{formatDate(i.dueDate)}</td><td className="num">{formatINR(i.total)}</td><td className="num">{formatINR(i.paid)}</td><td className="num">{formatINR(i.total - i.paid)}</td><td><Badge>{i.status}</Badge></td>
            <td>{can(user, "finance.create") && <ActionForm action={franchisePaymentAction} inline submitLabel="Receive" submitClass="btn-secondary btn-sm"><input type="hidden" name="invoiceId" value={i.id} /><input className="input w-28 py-1" name="amount" defaultValue={paiseToRupeeString(i.total - i.paid)} /><input className="input w-28 py-1" name="reference" placeholder="UTR" /></ActionForm>}</td></tr>)}
        </Table>
      </Card>
    </div>
  );
}
