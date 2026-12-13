import { notFound } from "next/navigation";
import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge, Field } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { PrintButton } from "@/components/client/Barcode";
import { materialRequirements } from "@/server/services/manufacturing";
import { formatINR, formatDate } from "@/lib/money";
import { productionStepAction, completeProductionAction } from "../../actions";

export default async function ProductionOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await guard("manufacturing.view");
  const { id } = await params;
  const o = await db.productionOrder.findUnique({ where: { id }, include: { product: { include: { bom: { include: { material: true } } } }, items: { include: { variant: true }, orderBy: { variant: { size: "asc" } } }, inspections: true } });
  if (!o) notFound();
  const dest = await db.location.findUnique({ where: { id: o.destinationId } });
  const pairs = o.items.reduce((a, i) => a + i.qtyPlanned, 0);
  const req = materialRequirements(o.product.bom, pairs);
  const issues = await db.materialMovement.findMany({ where: { refType: "ProductionOrder", refId: o.id }, include: { material: true } });
  const step = (s: string, label: string, confirm?: string) => <ActionForm action={productionStepAction} inline submitLabel={label} confirm={confirm}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="step" value={s} /></ActionForm>;
  const edit = can(user, "manufacturing.edit");
  return (
    <div className="space-y-4">
      <PageHeader title={o.number} subtitle={`${o.product.name} · ${pairs} pairs → ${dest?.name} · planned ${formatDate(o.plannedDate)}`} crumbs={[{ label: "Manufacturing", href: "/manufacturing" }, { label: o.number }]}
        actions={<><Badge>{o.status}</Badge><PrintButton label="Print job card" />{edit && o.status === "PLANNED" && <>{step("START", "Start & issue materials", "Issue materials from stock and start production?")}{step("CANCEL", "Cancel", "Cancel this order?")}</>}{edit && o.status === "IN_PROGRESS" && step("QC", "Send to QC")}</>} />
      {o.notes && <p className="text-sm text-ink-500">{o.notes}</p>}
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Sizes" bodyClass="p-0">
          {o.status === "QC" && can(user, "manufacturing.approve") ? (
            <ActionForm action={completeProductionAction} submitLabel="Record QC & complete" confirm="Post finished goods into stock? This cannot be undone." className="p-3">
              <input type="hidden" name="id" value={o.id} />
              <Table head={["SKU", "Planned", "Passed", "Rejected"]}>{o.items.map((i) => <tr key={i.id}><td className="font-mono text-xs">{i.variant.sku}</td><td className="num">{i.qtyPlanned}</td><td><input className="input w-20 py-1" type="number" min={0} name={`pass_${i.id}`} defaultValue={i.qtyPlanned} /></td><td><input className="input w-20 py-1" type="number" min={0} name={`rej_${i.id}`} defaultValue={0} /></td></tr>)}</Table>
              <Field label="Defects found" className="mt-3"><input className="input" name="defects" placeholder="e.g. stitching gaps on 2 pairs" /></Field>
            </ActionForm>
          ) : (
            <Table head={["SKU", "Colour", "Size", "Planned", "Passed", "Rejected"]}>{o.items.map((i) => <tr key={i.id}><td className="font-mono text-xs">{i.variant.sku}</td><td>{i.variant.colour}</td><td>UK{i.variant.size}</td><td className="num">{i.qtyPlanned}</td><td className="num">{i.qtyPassed || ""}</td><td className="num">{i.qtyRejected || ""}</td></tr>)}</Table>
          )}
        </Card>
        <Card title="Materials" bodyClass="p-0">
          <Table head={["Material", "Required", "In stock now", "Issued", "Cost"]} empty="No bill of materials defined.">
            {req.map((r) => { const iss = issues.filter((m) => m.materialId === r.materialId).reduce((a, m) => a - m.quantity, 0); return <tr key={r.materialId}><td>{r.name}</td><td className="num">{r.required} {r.unit}</td><td className={`num ${o.status === "PLANNED" && r.shortage ? "font-semibold text-red-700" : ""}`}>{r.available}</td><td className="num">{iss || "—"}</td><td className="num">{formatINR(r.cost)}</td></tr>; })}
          </Table>
        </Card>
      </div>
      <Card title="Quality inspections" bodyClass="p-0"><Table head={["Stage", "Date", "Inspected", "Passed", "Rejected", "Defect rate", "Defects"]}>{o.inspections.map((q) => <tr key={q.id}><td>{q.stage}</td><td className="text-xs">{formatDate(q.createdAt)}</td><td className="num">{q.inspected}</td><td className="num">{q.passed}</td><td className="num">{q.rejected}</td><td className="num">{q.inspected ? `${((q.rejected / q.inspected) * 100).toFixed(1)}%` : "—"}</td><td className="text-xs">{q.defects}</td></tr>)}</Table></Card>
    </div>
  );
}
