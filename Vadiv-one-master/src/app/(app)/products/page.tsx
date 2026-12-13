import Link from "next/link";
import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge, Filters, Pager } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR, slabRate } from "@/lib/money";
import { pageParams, sp1 } from "@/server/queries";
import { bulkPriceAction, importProductsAction } from "./actions";

export default async function Products({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await guard("products.view");
  const sp = await searchParams;
  const { page, take, skip, pageSize } = pageParams(sp);
  const q = sp1(sp.q), categoryId = sp1(sp.category), status = sp1(sp.status);
  const where = {
    ...(q ? { OR: [{ name: { contains: q } }, { code: { contains: q.toUpperCase() } }, { variants: { some: { OR: [{ sku: { contains: q.toUpperCase() } }, { barcode: q }] } } }] } : {}),
    ...(categoryId ? { categoryId } : {}), ...(status ? { status } : { status: { not: "ARCHIVED" } }),
  };
  const [products, total, categories, stock] = await Promise.all([
    db.product.findMany({ where, include: { category: true, taxClass: true, _count: { select: { variants: true } } }, orderBy: { name: "asc" }, take, skip }),
    db.product.count({ where }),
    db.category.findMany({ orderBy: { name: "asc" } }),
    db.stockLevel.groupBy({ by: ["variantId"], _sum: { onHand: true } }),
  ]);
  const variants = await db.productVariant.findMany({ where: { productId: { in: products.map((p) => p.id) } }, select: { id: true, productId: true } });
  const units = (pid: string) => variants.filter((v) => v.productId === pid).reduce((a, v) => a + (stock.find((s) => s.variantId === v.id)?._sum.onHand ?? 0), 0);
  return (
    <div className="space-y-4">
      <PageHeader title="Product catalogue" subtitle="Product → design → colour → size → SKU → barcode" crumbs={[{ label: "Products" }]}
        actions={<>{can(user, "products.create") && <Link href="/products/new" className="btn-primary">New product</Link>}<Link href="/products/barcodes" className="btn-secondary">Print labels</Link></>} />
      <Card bodyClass="p-0">
        <div className="p-4 pb-0">
          <Filters>
            <input className="input w-64" name="q" placeholder="Name, design code, SKU or barcode" defaultValue={q} />
            <select className="input w-48" name="category" defaultValue={categoryId}><option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <select className="input w-40" name="status" defaultValue={status}><option value="">Active & draft</option><option>ACTIVE</option><option>DRAFT</option><option>DISCONTINUED</option><option>ARCHIVED</option></select>
          </Filters>
        </div>
        <Table head={["Product", "Category", "SKUs", "MRP", "Selling", "Cost", "Margin", "Units on hand", "Status"]}>
          {products.map((p) => {
            const rate = slabRate(p.sellingPrice, p.taxClass);
            const net = (p.sellingPrice * 100) / (100 + rate);
            return (
              <tr key={p.id}>
                <td><Link className="link" href={`/products/${p.id}`}>{p.name}</Link><div className="text-[11px] text-ink-500">{p.modelNumber ?? p.code}</div></td>
                <td>{p.category.name}</td><td className="num">{p._count.variants}</td>
                <td className="num">{formatINR(p.mrp, { noDecimals: true })}</td><td className="num">{formatINR(p.sellingPrice, { noDecimals: true })}</td><td className="num">{formatINR(p.costPrice, { noDecimals: true })}</td>
                <td className="num">{((1 - p.costPrice / net) * 100).toFixed(0)}%</td><td className="num">{units(p.id)}</td><td><Badge>{p.status}</Badge></td>
              </tr>
            );
          })}
        </Table>
        <Pager page={page} pageSize={pageSize} total={total} params={{ q, category: categoryId, status }} />
      </Card>
      {can(user, "products.edit") && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Bulk price update">
            <ActionForm action={bulkPriceAction} submitLabel="Apply price change" confirm="Apply this price change to all matching products?">
              <div className="grid grid-cols-2 gap-3">
                <label><span className="label">Category</span><select className="input" name="categoryId"><option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
                <label><span className="label">Change in selling price / MRP (%)</span><input className="input" name="percent" type="number" step="0.5" required /></label>
              </div>
              <p className="text-xs text-ink-500">Rounded to whole rupees. MRP is never lowered below selling price. Logged in the audit trail.</p>
            </ActionForm>
          </Card>
          {can(user, "products.create") && <Card title="Bulk import (CSV)">
            <ActionForm action={importProductsAction} submitLabel="Import">
              <input className="input" type="file" name="file" accept=".csv,text/csv" required />
              <p className="text-xs text-ink-500">One row per variant. Columns: <code>name,code,category_code,colour,size,mrp,selling_price,cost_price,wholesale_price,material</code>. SKUs and barcodes are generated; existing variants are skipped. Save Excel sheets as CSV first.</p>
            </ActionForm>
          </Card>}
        </div>
      )}
    </div>
  );
}
