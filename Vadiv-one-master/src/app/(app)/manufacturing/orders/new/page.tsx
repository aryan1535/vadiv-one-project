import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { sp1 } from "@/server/queries";
import { PageHeader, Card, Field, Table, Notice } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { materialRequirements } from "@/server/services/manufacturing";
import { formatINR, istDateKey, addDays } from "@/lib/money";
import { createProductionAction } from "../../actions";

export default async function NewProduction({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await guard("manufacturing.create");
  const sp = await searchParams;
  const products = await db.product.findMany({ where: { status: "ACTIVE" }, orderBy: { name: "asc" } });
  const productId = sp1(sp.product);
  const product = productId ? await db.product.findUnique({ where: { id: productId }, include: { variants: { where: { active: true }, orderBy: [{ colour: "asc" }, { size: "asc" }] }, bom: { include: { material: true } } } }) : null;
  const warehouses = await db.location.findMany({ where: { type: { in: ["CENTRAL_WAREHOUSE", "REGIONAL_WAREHOUSE"] } } });
  let suggested = new Map<string, number>();
  if (product && sp1(sp.suggest)) {
    const run = await db.forecastRun.findFirst({ orderBy: { createdAt: "desc" } });
    if (run) suggested = new Map((await db.forecastItem.findMany({ where: { runId: run.id, method: "NETWORK_SUM", variant: { productId: product.id } } })).map((f) => [f.variantId, f.suggestedQty]));
  }
  const totalSuggested = [...suggested.values()].reduce((a, b) => a + b, 0);
  const req = product ? materialRequirements(product.bom, totalSuggested || 100) : [];
  return (
    <div className="space-y-4">
      <PageHeader title="New production order" crumbs={[{ label: "Manufacturing", href: "/manufacturing" }, { label: "New" }]} />
      <form className="flex items-end gap-2"><Field label="Product"><select className="input w-72" name="product" defaultValue={productId}><option value="">Choose…</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><label className="flex items-center gap-1 pb-2 text-xs"><input type="checkbox" name="suggest" value="1" defaultChecked={!!sp1(sp.suggest)} /> prefill from forecast</label><button className="btn-secondary">Load sizes</button></form>
      {product && <>
        {!product.bom.length && <Notice tone="warn">This product has no bill of materials yet. You can plan the order, but it cannot start until a BOM is defined under Materials & BOM.</Notice>}
        <Card title={`${product.name} — quantities per colour/size`}>
          <ActionForm action={createProductionAction} submitLabel="Create planned order">
            <input type="hidden" name="productId" value={product.id} />
            <div className="mb-3 grid gap-3 md:grid-cols-3">
              <Field label="Finished goods to"><select className="input" name="destinationId">{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
              <Field label="Planned date"><input className="input" type="date" name="plannedDate" defaultValue={istDateKey(addDays(new Date(), 7))} /></Field>
              <Field label="Notes"><input className="input" name="notes" /></Field>
            </div>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-6">{product.variants.map((v) => <label key={v.id} className="text-xs">{v.colour} UK{v.size}<input className="input mt-1" type="number" min={0} name={`qty_${v.id}`} defaultValue={suggested.get(v.id) || ""} /></label>)}</div>
          </ActionForm>
        </Card>
        {product.bom.length > 0 && <Card title={`Material requirement for ${totalSuggested || 100} pairs (indicative)`} bodyClass="p-0"><Table head={["Material", "Required", "In stock", "Shortage", "Cost"]}>{req.map((r) => <tr key={r.materialId}><td>{r.name}</td><td className="num">{r.required} {r.unit}</td><td className="num">{r.available}</td><td className={`num ${r.shortage ? "font-semibold text-red-700" : ""}`}>{r.shortage || "—"}</td><td className="num">{formatINR(r.cost, { compact: true })}</td></tr>)}</Table></Card>}
      </>}
    </div>
  );
}
