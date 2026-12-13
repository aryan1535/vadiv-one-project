import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { sp1 } from "@/server/queries";
import { PageHeader, Card, Table, Badge, Field } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR, formatDate, paiseToRupeeString } from "@/lib/money";
import { saveMaterialAction, adjustMaterialAction, saveBomAction } from "../actions";

export default async function Materials({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await guard("manufacturing.view");
  const sp = await searchParams;
  const [materials, suppliers, products, moves] = await Promise.all([
    db.rawMaterial.findMany({ include: { supplier: true }, orderBy: { code: "asc" } }), db.supplier.findMany({ orderBy: { name: "asc" } }),
    db.product.findMany({ where: { status: { not: "ARCHIVED" } }, orderBy: { name: "asc" }, include: { bom: true } }),
    db.materialMovement.findMany({ include: { material: true }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  const bomProduct = products.find((p) => p.id === sp1(sp.product)) ?? products[0];
  const edit = can(user, "manufacturing.edit");
  return (
    <div className="space-y-4">
      <PageHeader title="Raw materials & bills of materials" crumbs={[{ label: "Manufacturing", href: "/manufacturing" }, { label: "Materials" }]} />
      <Card bodyClass="p-0">
        <Table head={["Code", "Material", "Unit", "Cost / unit", "In stock", "Minimum", "Value", "Supplier", ...(can(user, "manufacturing.approve") ? ["Adjust"] : [])]}>
          {materials.map((m) => <tr key={m.id}><td className="font-mono text-xs">{m.code}</td><td>{m.name}</td><td>{m.unit}</td><td className="num">{formatINR(m.costPerUnit)}</td><td className="num">{m.stock}{m.stock < m.minStock && <Badge tone="red"> low</Badge>}</td><td className="num">{m.minStock}</td><td className="num">{formatINR(Math.round(m.stock * m.costPerUnit), { compact: true })}</td><td className="text-xs">{m.supplier?.name}</td>
            {can(user, "manufacturing.approve") && <td><ActionForm action={adjustMaterialAction} inline submitLabel="Adjust" submitClass="btn-secondary btn-sm"><input type="hidden" name="id" value={m.id} /><input className="input w-20 py-1" name="quantity" placeholder="±qty" /><input className="input w-32 py-1" name="reason" placeholder="reason" /></ActionForm></td>}</tr>)}
        </Table>
        <p className="px-4 py-2 text-[11px] text-ink-500">Materials are bought through purchase orders (Purchasing) and received with a GRN. Adjustments post to inventory loss and are audit-logged.</p>
      </Card>
      <div className="grid gap-4 xl:grid-cols-2">
        {bomProduct && <Card title="Bill of materials (per pair)">
          <form className="mb-3 flex gap-2"><select className="input" name="product" defaultValue={bomProduct.id}>{products.map((p) => <option key={p.id} value={p.id}>{p.name}{p.bom.length ? "" : " (no BOM)"}</option>)}</select><button className="btn-secondary">Open</button></form>
          <ActionForm action={saveBomAction} submitLabel={edit ? "Save BOM" : undefined}><input type="hidden" name="productId" value={bomProduct.id} />
            <Table head={["Material", "Qty per pair", "Cost per pair"]}>{materials.map((m) => { const b = bomProduct.bom.find((x) => x.materialId === m.id); return <tr key={m.id}><td>{m.name} <span className="text-xs text-ink-500">({m.unit})</span></td><td><input className="input w-24 py-1" name={`bom_${m.id}`} type="number" step="0.001" min={0} defaultValue={b?.qtyPerPair ?? 0} disabled={!edit} /></td><td className="num">{b ? formatINR(Math.round(b.qtyPerPair * m.costPerUnit)) : ""}</td></tr>; })}</Table>
            <p className="mt-2 text-sm">Material cost per pair: <b>{formatINR(bomProduct.bom.reduce((a, b) => a + Math.round(b.qtyPerPair * (materials.find((m) => m.id === b.materialId)?.costPerUnit ?? 0)), 0))}</b> · standard cost {formatINR(bomProduct.costPrice)}</p>
          </ActionForm>
        </Card>}
        <div className="space-y-4">
          {edit && <Card title="Add material"><ActionForm action={saveMaterialAction} submitLabel="Add" resetOnSuccess><div className="grid gap-3 md:grid-cols-3">
            <Field label="Code"><input className="input uppercase" name="code" placeholder="RM-LEA-TAN" required /></Field><Field label="Name"><input className="input" name="name" required /></Field>
            <Field label="Unit"><select className="input" name="unit">{["sq.ft", "pair", "metre", "kg", "piece", "litre"].map((u) => <option key={u}>{u}</option>)}</select></Field>
            <Field label="Cost / unit (₹)"><input className="input" name="costPerUnit" /></Field><Field label="Minimum stock"><input className="input" name="minStock" type="number" /></Field>
            <Field label="Supplier"><select className="input" name="supplierId"><option value="">—</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          </div></ActionForm></Card>}
          <Card title="Recent material movements" bodyClass="p-0"><Table head={["Date", "Material", "Type", "Qty", "Balance"]}>{moves.map((m) => <tr key={m.id}><td className="text-xs">{formatDate(m.createdAt)}</td><td className="text-xs">{m.material.name}</td><td className="text-xs">{m.type}</td><td className="num">{m.quantity > 0 ? "+" : ""}{m.quantity}</td><td className="num">{m.balanceAfter}</td></tr>)}</Table></Card>
        </div>
      </div>
    </div>
  );
}
