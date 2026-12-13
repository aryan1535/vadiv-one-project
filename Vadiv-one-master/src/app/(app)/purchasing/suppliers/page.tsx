import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge, Field } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR } from "@/lib/money";
import { saveSupplierAction } from "../actions";

export default async function Suppliers() {
  const user = await guard("purchasing.view");
  const suppliers = await db.supplier.findMany({ orderBy: { name: "asc" }, include: { purchaseOrders: { include: { receipts: { include: { items: true } } } }, bills: true } });
  const score = suppliers.map((s) => {
    const pos = s.purchaseOrders.filter((p) => p.receipts.length);
    const onTime = pos.filter((p) => !p.expectedDate || p.receipts[0].createdAt <= new Date(p.expectedDate.getTime() + 86400000)).length;
    const leads = pos.map((p) => (p.receipts[0].createdAt.getTime() - p.createdAt.getTime()) / 86400000);
    const recv = pos.flatMap((p) => p.receipts.flatMap((r) => r.items));
    const qty = recv.reduce((a, i) => a + i.qtyReceived, 0), rej = recv.reduce((a, i) => a + i.qtyRejected, 0);
    const ordered = s.purchaseOrders.filter((p) => p.status !== "CANCELLED").reduce((a, p) => a + p.total, 0);
    const outstanding = s.bills.reduce((a, b) => a + b.total - b.paid, 0);
    const onTimeRate = pos.length ? onTime / pos.length : null, defect = qty ? rej / qty : null;
    const risk = (onTimeRate !== null && onTimeRate < 0.8) || (defect !== null && defect > 0.05) ? "HIGH" : pos.length < 2 ? "MEDIUM" : "LOW";
    return { s, pos: pos.length, onTimeRate, avgLead: leads.length ? leads.reduce((a, b) => a + b, 0) / leads.length : null, defect, ordered, outstanding, risk };
  });
  return (
    <div className="space-y-4">
      <PageHeader title="Suppliers & scorecard" crumbs={[{ label: "Purchasing", href: "/purchasing" }, { label: "Suppliers" }]} />
      <Card bodyClass="p-0">
        <Table head={["Supplier", "Supplies", "Contact", "Lead time (promised / actual)", "On-time", "Defect rate", "Ordered", "Outstanding", "Risk"]}>
          {score.map(({ s, onTimeRate, avgLead, defect, ordered, outstanding, risk }) => (
            <tr key={s.id}><td className="font-medium">{s.name}<div className="text-[11px] text-ink-500">{s.code} · {s.gstin ?? "no GSTIN"}</div></td><td className="text-xs">{s.category}</td><td className="text-xs">{s.contactName}<br />{s.phone}</td>
              <td className="num">{s.leadTimeDays}d / {avgLead === null ? "—" : `${avgLead.toFixed(1)}d`}</td><td className="num">{onTimeRate === null ? "—" : `${(onTimeRate * 100).toFixed(0)}%`}</td><td className="num">{defect === null ? "—" : `${(defect * 100).toFixed(1)}%`}</td>
              <td className="num">{formatINR(ordered, { compact: true })}</td><td className="num">{formatINR(outstanding, { compact: true })}</td><td><Badge>{risk}</Badge></td></tr>
          ))}
        </Table>
      </Card>
      {can(user, "purchasing.create") && <Card title="Add supplier">
        <ActionForm action={saveSupplierAction} submitLabel="Add supplier" resetOnSuccess>
          <div className="grid gap-3 md:grid-cols-4">
            <Field label="Name *"><input className="input" name="name" required /></Field><Field label="Contact person"><input className="input" name="contactName" /></Field><Field label="Phone"><input className="input" name="phone" /></Field><Field label="Email"><input className="input" name="email" type="email" /></Field>
            <Field label="GSTIN"><input className="input uppercase" name="gstin" /></Field><Field label="City"><input className="input" name="city" /></Field><Field label="State"><input className="input" name="state" /></Field><Field label="Supplies"><input className="input" name="category" placeholder="Leather, soles…" /></Field>
            <Field label="Lead time (days)"><input className="input" type="number" name="leadTimeDays" defaultValue={14} /></Field><Field label="Payment terms"><input className="input" name="paymentTerms" defaultValue="Net 30" /></Field>
          </div>
        </ActionForm>
      </Card>}
    </div>
  );
}
