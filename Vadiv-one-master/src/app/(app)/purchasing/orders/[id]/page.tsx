import { notFound } from "next/navigation";
import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge, Notice, Field } from "@/components/ui";
import { ActionForm, ActionButton } from "@/components/client/ActionForm";
import { PrintButton } from "@/components/client/Barcode";
import { formatINR, formatDate, paiseToRupeeString } from "@/lib/money";
import { poStatusAction, receiveAction, billAction, payBillAction } from "../../actions";

export default async function PODetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await guard("purchasing.view");
  const { id } = await params;
  const po = await db.purchaseOrder.findUnique({ where: { id }, include: { supplier: true, location: true, items: { include: { variant: true, material: true } }, receipts: { include: { items: true } }, bills: { include: { payments: true } } } });
  if (!po) notFound();
  const canReceive = ["APPROVED", "PARTIALLY_RECEIVED"].includes(po.status) && can(user, "purchasing.edit");
  const received = po.items.reduce((a, i) => a + i.qtyReceived, 0);
  return (
    <div className="space-y-4">
      <PageHeader title={`Purchase order ${po.number}`} subtitle={`${po.supplier.name} → ${po.location.name} · expected ${formatDate(po.expectedDate)}`} crumbs={[{ label: "Purchasing", href: "/purchasing" }, { label: po.number }]}
        actions={<><Badge>{po.status}</Badge><PrintButton /></>} />
      <div className="no-print flex flex-wrap gap-2">
        {po.status === "DRAFT" && can(user, "purchasing.edit") && <ActionButton action={poStatusAction} fields={{ id: po.id, action: "submit" }} label="Submit for approval" className="btn-primary" />}
        {po.status === "PENDING_APPROVAL" && can(user, "purchasing.approve") && <ActionButton action={poStatusAction} fields={{ id: po.id, action: "approve" }} label="Approve purchase order" className="btn-primary" />}
        {["DRAFT", "PENDING_APPROVAL", "APPROVED"].includes(po.status) && received === 0 && can(user, "purchasing.edit") && <ActionButton action={poStatusAction} fields={{ id: po.id, action: "cancel" }} label="Cancel" className="btn-danger" confirm="Cancel this purchase order?" />}
      </div>
      <Card title="Lines" bodyClass="p-0">
        <ActionForm action={receiveAction}>
          <input type="hidden" name="id" value={po.id} />
          <Table head={["Item", "Ordered", "Received", "Unit cost", "GST", "Amount", ...(canReceive ? ["Receive now", "Rejected (QC)"] : [])]}>
            {po.items.map((i) => (
              <tr key={i.id}>
                <td>{i.variant ? <span className="font-mono text-xs">{i.variant.sku}</span> : i.description}{i.material && <span className="text-xs text-ink-500"> ({i.material.unit})</span>}</td>
                <td className="num">{i.qty}</td><td className="num">{i.qtyReceived}</td><td className="num">{formatINR(i.unitCost)}</td><td className="num">{i.taxRate}%</td><td className="num">{formatINR(Math.round(i.qty * i.unitCost))}</td>
                {canReceive && <><td><input className="input w-24 py-1 text-right" type="number" step={i.variant ? 1 : 0.01} min={0} max={i.qty - i.qtyReceived} name={`r_${i.id}`} defaultValue={i.qty - i.qtyReceived} /></td><td><input className="input w-20 py-1 text-right" type="number" min={0} name={`x_${i.id}`} defaultValue={0} /></td></>}
              </tr>
            ))}
          </Table>
          <div className="flex justify-end gap-6 px-4 py-2 text-sm"><span>Subtotal {formatINR(po.subtotal)}</span><span>GST {formatINR(po.taxTotal)}</span><b>Total {formatINR(po.total)}</b></div>
          {canReceive && <div className="no-print flex gap-2 p-4 pt-0"><input className="input w-96" name="notes" placeholder="GRN notes / rejection reason" /><button className="btn-primary">Post goods receipt (GRN)</button></div>}
        </ActionForm>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Goods receipts">{po.receipts.length ? <ul className="text-sm">{po.receipts.map((g) => <li key={g.id} className="flex justify-between py-1"><span className="font-mono text-xs">{g.number}</span><span>{formatDate(g.createdAt, true)} · {g.items.reduce((a, i) => a + i.qtyAccepted, 0)} accepted, {g.items.reduce((a, i) => a + i.qtyRejected, 0)} rejected</span></li>)}</ul> : <p className="text-sm text-ink-500">Nothing received yet.</p>}</Card>
        <Card title="Supplier bills & payments">
          {po.bills.map((b) => (
            <div key={b.id} className="mb-3 rounded-lg border p-3 text-sm dark:border-stone-800">
              <div className="flex justify-between"><span>{b.billNo} · {formatDate(b.billDate)} · due {formatDate(b.dueDate)}</span><Badge>{b.status}</Badge></div>
              <div className="text-xs text-ink-500">Total {formatINR(b.total)} · paid {formatINR(b.paid)}</div>
              {b.status !== "PAID" && can(user, "finance.approve") && <ActionForm action={payBillAction} inline submitLabel="Record payment" submitClass="btn-secondary btn-sm" className="mt-2"><input type="hidden" name="billId" value={b.id} /><input className="input w-28 py-1" name="amount" defaultValue={paiseToRupeeString(b.total - b.paid)} /><select className="input w-32 py-1" name="method"><option value="BANK_TRANSFER">Bank</option><option value="CASH">Cash</option></select><input className="input w-32 py-1" name="reference" placeholder="UTR / ref" /></ActionForm>}
            </div>
          ))}
          {received > 0 && can(user, "finance.create") ? (
            <ActionForm action={billAction} submitLabel="Record supplier bill" resetOnSuccess>
              <input type="hidden" name="id" value={po.id} />
              <div className="grid grid-cols-3 gap-2"><Field label="Supplier invoice no."><input className="input" name="billNo" required /></Field><Field label="Bill date"><input className="input" type="date" name="billDate" /></Field><Field label="Due date"><input className="input" type="date" name="dueDate" /></Field></div>
              <p className="text-xs text-ink-500">Bills the accepted, not-yet-billed quantity at PO cost (3-way match: PO ↔ GRN ↔ bill).</p>
            </ActionForm>
          ) : !po.bills.length && <Notice>Bills can be recorded once goods are received.</Notice>}
        </Card>
      </div>
    </div>
  );
}
