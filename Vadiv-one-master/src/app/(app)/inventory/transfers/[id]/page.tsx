import { notFound } from "next/navigation";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge, Notice } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { PrintButton } from "@/components/client/Barcode";
import { formatDate, formatINR } from "@/lib/money";
import { transferStepAction } from "../../actions";

export default async function TransferDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await guard("inventory.view");
  const { id } = await params;
  const t = await db.stockTransfer.findUnique({ where: { id }, include: { fromLocation: true, toLocation: true, franchiseInvoice: true, items: { include: { variant: { include: { product: true } } } } } });
  if (!t) notFound();
  const ids = await allowedLocationIds(user);
  if (ids && !ids.includes(t.fromLocationId) && !ids.includes(t.toLocationId)) notFound();
  const src = await db.stockLevel.findMany({ where: { locationId: t.fromLocationId, variantId: { in: t.items.map((i) => i.variantId) } }, include: { bin: true } });
  const avail = (vid: string) => { const s = src.find((x) => x.variantId === vid); return s ? s.onHand - s.reserved : 0; };
  const bin = (vid: string) => src.find((x) => x.variantId === vid)?.bin?.code ?? "—";
  const users = await db.user.findMany({ where: { id: { in: [t.requestedById, t.approvedById].filter(Boolean) as string[] } } });
  const canSource = !ids || ids.includes(t.fromLocationId), canDest = !ids || ids.includes(t.toLocationId);
  return (
    <div className="space-y-4">
      <PageHeader title={`${t.type === "REPLENISHMENT" ? "Replenishment" : "Transfer"} ${t.number}`} subtitle={`${t.fromLocation.name} → ${t.toLocation.name}`} crumbs={[{ label: "Inventory", href: "/inventory" }, { label: "Transfers", href: "/inventory/transfers" }, { label: t.number }]}
        actions={<><Badge>{t.status}</Badge><PrintButton label={t.status === "APPROVED" ? "Print picking list" : "Print"} /></>} />
      <div className="grid gap-4 md:grid-cols-4 text-sm">
        {[["Requested", `${formatDate(t.createdAt, true)} · ${users.find((u) => u.id === t.requestedById)?.name ?? "—"}`], ["Approved", t.approvedAt ? `${formatDate(t.approvedAt, true)} · ${users.find((u) => u.id === t.approvedById)?.name ?? ""}` : "—"], ["Dispatched", t.dispatchedAt ? `${formatDate(t.dispatchedAt, true)}${t.trackingRef ? ` · ${t.trackingRef}` : ""}` : "—"], ["Received", formatDate(t.receivedAt, true)]].map(([k, v]) => <div key={k} className="card p-3"><div className="text-xs text-ink-500">{k}</div><div>{v}</div></div>)}
      </div>
      {t.franchiseInvoice && <Notice>Wholesale invoice {t.franchiseInvoice.number} raised to the franchise: {formatINR(t.franchiseInvoice.total)} ({t.franchiseInvoice.status}).</Notice>}
      {t.notes && <Notice>{t.notes}</Notice>}
      <Card title="Items" bodyClass="p-0">
        <ActionForm action={transferStepAction} hideMessage={false}>
          <input type="hidden" name="id" value={t.id} />
          <Table head={["SKU", "Product", "Bin (source)", "Requested", "Approved", "Dispatched", "Received", t.status === "REQUESTED" ? "Approve qty" : t.status === "DISPATCHED" ? "Receive qty" : "Note"]}>
            {t.items.map((i) => (
              <tr key={i.id}>
                <td className="font-mono text-xs">{i.variant.sku}</td><td className="text-xs">{i.variant.product.name} · {i.variant.colour} · UK {i.variant.size}</td><td className="font-mono text-xs">{bin(i.variantId)}</td>
                <td className="num">{i.qtyRequested}</td><td className="num">{i.qtyApproved}</td><td className="num">{i.qtyDispatched}</td><td className="num">{i.qtyReceived}</td>
                <td>
                  {t.status === "REQUESTED" && can(user, "inventory.approve") && <span className="flex items-center gap-2"><input className="input w-20 py-1 text-right" type="number" min={0} name={`q_${i.id}`} defaultValue={Math.min(i.qtyRequested, avail(i.variantId))} /><span className="text-[11px] text-ink-500">avail {avail(i.variantId)}</span></span>}
                  {t.status === "DISPATCHED" && canDest && <input className="input w-20 py-1 text-right" type="number" min={0} max={i.qtyDispatched} name={`q_${i.id}`} defaultValue={i.qtyDispatched} />}
                  {i.discrepancy && <span className="text-xs text-red-700">{i.discrepancy}</span>}
                </td>
              </tr>
            ))}
          </Table>
          <div className="no-print flex flex-wrap items-end gap-2 p-4">
            {t.status === "REQUESTED" && can(user, "inventory.approve") && <><button className="btn-primary" name="step" value="approve">Approve & reserve</button><button className="btn-danger" name="step" value="reject">Reject</button></>}
            {t.status === "APPROVED" && canSource && can(user, "inventory.edit") && <><input className="input w-56" name="trackingRef" placeholder="Courier / LR number" /><button className="btn-primary" name="step" value="dispatch">Mark picked & dispatched</button></>}
            {t.status === "APPROVED" && can(user, "inventory.approve") && <button className="btn-secondary" name="step" value="reject">Cancel</button>}
            {t.status === "DISPATCHED" && canDest && can(user, "inventory.edit") && <><input className="input w-72" name="note" placeholder="Discrepancy note (if short)" /><button className="btn-primary" name="step" value="receive">Confirm receipt</button></>}
          </div>
        </ActionForm>
      </Card>
    </div>
  );
}
