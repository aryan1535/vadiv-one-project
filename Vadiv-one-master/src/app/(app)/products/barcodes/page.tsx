import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Filters, Notice } from "@/components/ui";
import { Barcode, PrintButton } from "@/components/client/Barcode";
import { formatINR } from "@/lib/money";
import { sp1 } from "@/server/queries";

export default async function Labels({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await guard("products.view");
  const sp = await searchParams;
  const productId = sp1(sp.product), copies = Math.min(10, Math.max(1, Number(sp.copies) || 1)), kind = sp1(sp.kind) || "sku";
  const [products, variants, bins, locations] = await Promise.all([
    db.product.findMany({ where: { status: { not: "ARCHIVED" } }, orderBy: { name: "asc" } }),
    productId ? db.productVariant.findMany({ where: { productId, active: true }, include: { product: true }, orderBy: [{ colour: "asc" }, { size: "asc" }] }) : Promise.resolve([]),
    kind === "bin" ? db.bin.findMany({ include: { location: true }, orderBy: { code: "asc" } }) : Promise.resolve([]),
    kind === "location" ? db.location.findMany({ orderBy: { code: "asc" } }) : Promise.resolve([]),
  ]);
  return (
    <div>
      <PageHeader title="Barcodes & labels" crumbs={[{ label: "Products", href: "/products" }, { label: "Labels" }]} subtitle="Code 128 labels for SKUs, warehouse bins and locations. Use the browser's Print → Save as PDF for a PDF sheet." actions={<PrintButton label="Print / save PDF" />} />
      <div className="no-print mb-4 space-y-3">
        <Filters>
          <select className="input w-40" name="kind" defaultValue={kind}><option value="sku">SKU labels</option><option value="bin">Bin labels</option><option value="location">Location labels</option></select>
          <select className="input w-72" name="product" defaultValue={productId}><option value="">Choose product…</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <input className="input w-24" type="number" min={1} max={10} name="copies" defaultValue={copies} title="Copies per SKU" />
        </Filters>
        <Notice>Barcodes are internal identifiers (prefix VD). They are not GS1 GTINs; register with GS1 India if marketplaces require official GTINs.</Notice>
      </div>
      <Card>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 print:grid-cols-3">
          {kind === "sku" && variants.flatMap((v) => Array.from({ length: copies }, (_, i) => (
            <div key={`${v.id}-${i}`} className="break-inside-avoid rounded border border-dashed border-stone-300 p-2 text-center text-[11px] leading-tight">
              <div className="font-semibold">{v.product.name}</div>
              <div>{v.colour} · UK {v.size}</div>
              <div className="my-1 flex justify-center"><Barcode value={v.barcode} /></div>
              <div className="font-mono">{v.sku}</div>
              <div className="font-semibold">MRP {formatINR(v.mrp ?? v.product.mrp, { noDecimals: true })} <span className="font-normal">(incl. of all taxes)</span></div>
            </div>
          )))}
          {kind === "bin" && bins.map((b) => <div key={b.id} className="rounded border border-dashed p-2 text-center text-xs"><div className="font-semibold">{b.location.code} · {b.code}</div><div className="flex justify-center"><Barcode value={`BIN-${b.location.code}-${b.code}`} /></div></div>)}
          {kind === "location" && locations.map((l) => <div key={l.id} className="rounded border border-dashed p-2 text-center text-xs"><div className="font-semibold">{l.name}</div><div className="flex justify-center"><Barcode value={`LOC-${l.code}`} /></div></div>)}
        </div>
        {kind === "sku" && !productId && <p className="text-sm text-ink-500">Choose a product to generate its SKU labels.</p>}
      </Card>
    </div>
  );
}
