import Link from "next/link";
import { notFound } from "next/navigation";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge, Stat } from "@/components/ui";
import { ActionForm, ActionButton } from "@/components/client/ActionForm";
import { formatINR, formatDate, addDays, slabRate } from "@/lib/money";
import { ProductFields } from "../ProductForm";
import { updateProductAction, addVariantsAction, toggleVariantAction, duplicateProductAction } from "../actions";

export default async function ProductDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await guard("products.view");
  const { id } = await params;
  const p = await db.product.findUnique({ where: { id }, include: { category: true, taxClass: true, supplier: true, variants: { orderBy: [{ colour: "asc" }, { size: "asc" }] }, bom: { include: { material: true } } } });
  if (!p) notFound();
  const ids = await allowedLocationIds(user);
  const [levels, sold, categories, taxClasses, suppliers] = await Promise.all([
    db.stockLevel.findMany({ where: { variantId: { in: p.variants.map((v) => v.id) }, ...(ids ? { locationId: { in: ids } } : {}) }, include: { location: true } }),
    db.saleItem.groupBy({ by: ["variantId"], where: { variantId: { in: p.variants.map((v) => v.id) }, sale: { createdAt: { gte: addDays(new Date(), -90) }, ...(ids ? { locationId: { in: ids } } : {}) } }, _sum: { qty: true, lineTotal: true, qtyReturned: true } }),
    db.category.findMany(), db.taxClass.findMany(), db.supplier.findMany({ where: { active: true } }),
  ]);
  const locs = [...new Map(levels.map((l) => [l.locationId, l.location])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const qty = (vid: string, lid: string) => levels.find((l) => l.variantId === vid && l.locationId === lid)?.onHand ?? 0;
  const totalSold = sold.reduce((a, s) => a + (s._sum.qty ?? 0), 0);
  const returned = sold.reduce((a, s) => a + (s._sum.qtyReturned ?? 0), 0);
  const rate = slabRate(p.sellingPrice, p.taxClass);
  return (
    <div className="space-y-4">
      <PageHeader title={p.name} subtitle={`${p.category.name} · ${p.modelNumber ?? p.code} · ${p.variants.length} SKUs`} crumbs={[{ label: "Products", href: "/products" }, { label: p.name }]}
        actions={<><Link href={`/products/barcodes?product=${p.id}`} className="btn-secondary">Print labels</Link><Badge>{p.status}</Badge></>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Selling price" value={formatINR(p.sellingPrice, { noDecimals: true })} hint={`MRP ${formatINR(p.mrp, { noDecimals: true })} · GST ${rate}%`} />
        <Stat label="Cost / wholesale" value={formatINR(p.costPrice, { noDecimals: true })} hint={`Franchise ${formatINR(p.wholesalePrice, { noDecimals: true })}`} />
        <Stat label="Units on hand" value={levels.reduce((a, l) => a + l.onHand, 0)} hint={`${levels.reduce((a, l) => a + l.reserved, 0)} reserved`} />
        <Stat label="Sold (90 days)" value={totalSold} hint={formatINR(sold.reduce((a, s) => a + (s._sum.lineTotal ?? 0), 0), { compact: true })} />
        <Stat label="Return rate (90d)" value={totalSold ? `${((returned / totalSold) * 100).toFixed(1)}%` : "—"} />
      </div>
      <Card title="Stock by SKU and location" bodyClass="p-0">
        <Table head={["SKU", "Barcode", "Colour", "UK", ...locs.map((l) => l.code), "Sold 90d", ""]}>
          {p.variants.map((v) => (
            <tr key={v.id} className={v.active ? "" : "opacity-50"}>
              <td className="font-mono text-xs">{v.sku}</td><td className="font-mono text-xs">{v.barcode}</td><td>{v.colour}</td><td>{v.size}</td>
              {locs.map((l) => { const q = qty(v.id, l.id); return <td key={l.id} className={`num ${q === 0 ? "text-red-700" : ""}`}>{q}</td>; })}
              <td className="num">{sold.find((s) => s.variantId === v.id)?._sum.qty ?? 0}</td>
              <td>{can(user, "products.edit") && <ActionButton action={toggleVariantAction} fields={{ id: v.id }} label={v.active ? "Deactivate" : "Activate"} />}</td>
            </tr>
          ))}
        </Table>
      </Card>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Details">
          <dl className="grid grid-cols-2 gap-2 text-sm">
            {[["Material", p.material], ["Collection", p.collection], ["Season", p.season], ["Supplier", p.supplier?.name ?? "In-house"], ["Lead time", `${p.leadTimeDays} days`], ["Min / reorder", `${p.minStock} / ${p.reorderQty}`], ["Launch", formatDate(p.launchDate)], ["Warranty", p.warranty], ["HSN", p.taxClass.hsnCode]].map(([k, v]) => <div key={k as string}><dt className="text-xs text-ink-500">{k}</dt><dd>{v || "—"}</dd></div>)}
          </dl>
          {p.imageUrl && /* eslint-disable-next-line @next/next/no-img-element */ <img src={p.imageUrl} alt={p.name} className="mt-4 max-h-48 rounded-lg border" />}
        </Card>
        <Card title="Bill of materials (per pair)">
          {p.bom.length ? <ul className="space-y-1 text-sm">{p.bom.map((b) => <li key={b.id} className="flex justify-between"><span>{b.material.name}</span><span>{b.qtyPerPair} {b.material.unit}</span></li>)}</ul> : <p className="text-sm text-ink-500">Not manufactured in-house, or no BOM defined.</p>}
          <Link href="/manufacturing/materials" className="link mt-3 block text-xs">Manage BOM →</Link>
        </Card>
        {can(user, "products.create") && <Card title="Add variants / duplicate">
          <ActionForm action={addVariantsAction} submitLabel="Generate SKUs" resetOnSuccess>
            <input type="hidden" name="id" value={p.id} />
            <div className="grid grid-cols-2 gap-2"><input className="input" name="colours" placeholder="Colours" required /><input className="input" name="sizes" placeholder="Sizes e.g. 12" required /></div>
          </ActionForm>
          <div className="my-3 border-t dark:border-stone-800" />
          <ActionForm action={duplicateProductAction} submitLabel="Duplicate product" submitClass="btn-secondary">
            <input type="hidden" name="id" value={p.id} />
            <input className="input" name="code" placeholder="New design code" required />
          </ActionForm>
        </Card>}
      </div>
      {can(user, "products.edit") && <Card title="Edit product"><ActionForm action={updateProductAction} submitLabel="Save changes"><input type="hidden" name="id" value={p.id} /><ProductFields p={p} categories={categories} taxClasses={taxClasses} suppliers={suppliers} /></ActionForm></Card>}
    </div>
  );
}
