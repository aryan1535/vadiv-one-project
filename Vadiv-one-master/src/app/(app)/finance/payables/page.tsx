import Link from "next/link";
import { redirect } from "next/navigation";
import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge, Stat } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR, formatDate, paiseToRupeeString } from "@/lib/money";
import { payBillAction } from "../../purchasing/actions";

const bucket = (days: number) => (days <= 0 ? "Not due" : days <= 30 ? "1–30" : days <= 60 ? "31–60" : days <= 90 ? "61–90" : "90+");

export default async function Payables() {
  const user = await guard("finance.view");
  if (user.scope !== "ALL") redirect("/forbidden"); // supplier bills are corporate-only data
  const bills = await db.supplierBill.findMany({ where: { status: { not: "PAID" } }, include: { supplier: true, po: true }, orderBy: { dueDate: "asc" } });
  const paidRecent = await db.supplierPayment.findMany({ include: { bill: { include: { supplier: true } } }, orderBy: { createdAt: "desc" }, take: 15 });
  const now = Date.now();
  const aging = new Map<string, number>();
  for (const b of bills) { const k = bucket(Math.floor((now - b.dueDate.getTime()) / 86400000)); aging.set(k, (aging.get(k) ?? 0) + b.total - b.paid); }
  return (
    <div className="space-y-4">
      <PageHeader title="Payables" subtitle="Supplier bills (3-way matched to PO and goods receipt)" crumbs={[{ label: "Finance", href: "/finance" }, { label: "Payables" }]} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">{["Not due", "1–30", "31–60", "61–90", "90+"].map((k) => <Stat key={k} label={`Overdue ${k}`.replace("Overdue Not due", "Not yet due")} value={formatINR(aging.get(k) ?? 0, { compact: true })} tone={k === "Not due" ? "default" : "warn"} />)}<Stat label="Total outstanding" value={formatINR(bills.reduce((a, b) => a + b.total - b.paid, 0), { compact: true })} /></div>
      <Card bodyClass="p-0">
        <Table head={["Bill", "Supplier", "Supplier bill no.", "PO", "Bill date", "Due", "Total", "Paid", "Balance", "Status", ""]}>
          {bills.map((b) => <tr key={b.id}><td className="font-mono text-xs">{b.number}</td><td>{b.supplier.name}</td><td className="text-xs">{b.billNo}</td><td>{b.po && <Link className="link font-mono text-xs" href={`/purchasing/orders/${b.po.id}`}>{b.po.number}</Link>}</td><td className="text-xs">{formatDate(b.billDate)}</td>
            <td className={`text-xs ${b.dueDate.getTime() < now ? "font-semibold text-red-700" : ""}`}>{formatDate(b.dueDate)}</td><td className="num">{formatINR(b.total)}</td><td className="num">{formatINR(b.paid)}</td><td className="num">{formatINR(b.total - b.paid)}</td><td><Badge>{b.status}</Badge></td>
            <td>{can(user, "finance.approve") && <ActionForm action={payBillAction} inline submitLabel="Pay" submitClass="btn-secondary btn-sm" confirm="Record this supplier payment?"><input type="hidden" name="billId" value={b.id} /><input className="input w-28 py-1" name="amount" defaultValue={paiseToRupeeString(b.total - b.paid)} /><select className="input w-32 py-1" name="method"><option value="BANK_TRANSFER">Bank transfer</option><option value="UPI">UPI</option><option value="CHEQUE">Cheque</option></select><input className="input w-28 py-1" name="reference" placeholder="UTR / cheque" /></ActionForm>}</td></tr>)}
        </Table>
      </Card>
      <Card title="Recent supplier payments" bodyClass="p-0"><Table head={["Date", "Supplier", "Bill", "Method", "Reference", "Amount"]}>{paidRecent.map((p) => <tr key={p.id}><td className="text-xs">{formatDate(p.createdAt)}</td><td>{p.bill.supplier.name}</td><td className="font-mono text-xs">{p.bill.number}</td><td>{p.method}</td><td className="text-xs">{p.reference}</td><td className="num">{formatINR(p.amount)}</td></tr>)}</Table></Card>
    </div>
  );
}
