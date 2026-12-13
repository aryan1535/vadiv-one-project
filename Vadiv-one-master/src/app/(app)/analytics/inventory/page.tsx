import Link from "next/link";
import { guard, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { userLocations, sp1 } from "@/server/queries";
import { pct } from "@/server/analytics";
import { PageHeader, Card, Table, Stat } from "@/components/ui";
import { BarsChart } from "@/components/client/Charts";
import { formatINR, addDays } from "@/lib/money";

export default async function InventoryAnalytics({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await guard("analytics.view");
  const sp = await searchParams;
  const allowed = await allowedLocationIds(user);
  const loc = sp1(sp.location);
  const ids = loc ? (allowed && !allowed.includes(loc) ? allowed : [loc]) : allowed;
  const lw = ids ? { locationId: { in: ids } } : {};
  const since90 = addDays(new Date(), -90);
  const [levels, locations, sold90, lastIn] = await Promise.all([
    db.stockLevel.findMany({ where: { ...lw, onHand: { gt: 0 } }, include: { location: true, variant: { include: { product: { include: { category: true } } } } } }),
    userLocations(user),
    db.saleItem.groupBy({ by: ["variantId"], where: { sale: { ...lw, createdAt: { gte: since90 } } }, _sum: { qty: true } }),
    db.inventoryTransaction.groupBy({ by: ["variantId", "locationId"], where: { ...lw, bucket: "ON_HAND", quantity: { gt: 0 } }, _max: { createdAt: true } }),
  ]);
  const cost = (l: (typeof levels)[number]) => (l.location.type === "FRANCHISE_STORE" ? l.variant.product.wholesalePrice : l.variant.costPrice ?? l.variant.product.costPrice);
  const sold = new Map(sold90.map((s) => [s.variantId, s._sum.qty ?? 0]));
  const received = new Map(lastIn.map((x) => [`${x.variantId}:${x.locationId}`, x._max.createdAt]));
  let value = 0, units = 0;
  const byLoc = new Map<string, { name: string; value: number; units: number; cap: number | null }>();
  const byCat = new Map<string, number>();
  const aging = { "0–30": 0, "31–60": 0, "61–90": 0, "91–180": 0, "180+": 0 } as Record<string, number>;
  const dead: { sku: string; name: string; loc: string; qty: number; value: number; days: number; productId: string }[] = [];
  for (const l of levels) {
    const v = cost(l) * l.onHand; value += v; units += l.onHand;
    const g = byLoc.get(l.locationId) ?? { name: l.location.name, value: 0, units: 0, cap: l.location.capacity }; g.value += v; g.units += l.onHand; byLoc.set(l.locationId, g);
    byCat.set(l.variant.product.category.name, (byCat.get(l.variant.product.category.name) ?? 0) + v);
    const rec = received.get(`${l.variantId}:${l.locationId}`);
    const days = rec ? Math.floor((Date.now() - rec.getTime()) / 86400000) : 999;
    aging[days <= 30 ? "0–30" : days <= 60 ? "31–60" : days <= 90 ? "61–90" : days <= 180 ? "91–180" : "180+"] += v;
    if (!sold.has(l.variantId) && days > 60) dead.push({ sku: l.variant.sku, name: l.variant.product.name, loc: l.location.name, qty: l.onHand, value: v, days, productId: l.variant.productId });
  }
  const cogs90 = (await db.sale.aggregate({ where: { ...lw, createdAt: { gte: since90 } }, _sum: { costTotal: true } }))._sum.costTotal ?? 0;
  const turnover = value ? (cogs90 * (365 / 90)) / value : null;
  // Size-curve: units sold vs units in stock by size (company-wide or selected store).
  const sizes = new Map<string, { sold: number; stock: number }>();
  for (const l of levels) { const s = sizes.get(l.variant.size) ?? { sold: 0, stock: 0 }; s.stock += l.onHand; sizes.set(l.variant.size, s); }
  const vs = await db.productVariant.findMany({ where: { id: { in: [...sold.keys()] } }, select: { id: true, size: true } });
  for (const v of vs) { const s = sizes.get(v.size) ?? { sold: 0, stock: 0 }; s.sold += sold.get(v.id) ?? 0; sizes.set(v.size, s); }
  const totSold = [...sizes.values()].reduce((a, s) => a + s.sold, 0), totStock = [...sizes.values()].reduce((a, s) => a + s.stock, 0);
  return (
    <div className="space-y-4">
      <PageHeader title="Inventory analytics" subtitle="Valued at cost (company locations) or wholesale (franchise locations)" crumbs={[{ label: "Analytics", href: "/analytics" }, { label: "Inventory" }]} actions={<Link className="btn-secondary" href={`/api/reports/inventory${loc ? `?location=${loc}` : ""}`}>Export CSV</Link>} />
      <form className="flex items-end gap-2"><select className="input w-56" name="location" defaultValue={loc}><option value="">All my locations</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select><button className="btn-secondary">Apply</button></form>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Stock value" value={formatINR(value, { compact: true })} hint={`${units} pairs`} />
        <Stat label="Annualised turnover" value={turnover ? `${turnover.toFixed(1)}×` : "—"} hint="COGS (90d × 365/90) ÷ stock value" />
        <Stat label="Days of inventory" value={turnover ? Math.round(365 / turnover) : "—"} />
        <Stat label="Dead stock (no sale 90d)" value={formatINR(dead.reduce((a, d) => a + d.value, 0), { compact: true })} hint={`${dead.length} SKU-locations`} tone="warn" />
        <Stat label="Aged over 90 days" value={pct(value ? (aging["91–180"] + aging["180+"]) / value : null)} hint="of stock value" />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Stock age (value, since last receipt)"><BarsChart data={Object.entries(aging).map(([k, v]) => ({ k, v }))} xKey="k" series={[{ key: "v", label: "Value" }]} height={220} /></Card>
        <Card title="Value by category"><BarsChart data={[...byCat].map(([k, v]) => ({ k, v })).sort((a, b) => b.v - a.v)} xKey="k" series={[{ key: "v", label: "Value" }]} height={220} horizontal /></Card>
        <Card title="Size curve: share of sales vs share of stock" bodyClass="p-0"><Table head={["Size", "Sold 90d", "Sales share", "Stock share", "Gap"]}>{[...sizes].sort((a, b) => Number(a[0]) - Number(b[0])).map(([s, x]) => { const a = totSold ? x.sold / totSold : 0, b = totStock ? x.stock / totStock : 0; return <tr key={s}><td>UK{s}</td><td className="num">{x.sold}</td><td className="num">{pct(a)}</td><td className="num">{pct(b)}</td><td className={`num ${a - b > 0.03 ? "font-semibold text-red-700" : a - b < -0.03 ? "text-amber-700" : ""}`}>{a - b > 0 ? "+" : ""}{((a - b) * 100).toFixed(1)} pts</td></tr>; })}</Table><p className="px-4 py-2 text-[11px] text-ink-500">Positive gap = size sells faster than it is stocked (under-stocked).</p></Card>
      </div>
      <Card title="By location" bodyClass="p-0"><Table head={["Location", "Pairs", "Value", "Capacity used"]}>{[...byLoc.values()].sort((a, b) => b.value - a.value).map((g) => <tr key={g.name}><td>{g.name}</td><td className="num">{g.units}</td><td className="num">{formatINR(g.value, { compact: true })}</td><td className="num">{g.cap ? pct(g.units / g.cap, 0) : "—"}</td></tr>)}</Table></Card>
      <Card title="Dead stock — candidates for transfer to a faster store, clearance or return to warehouse" bodyClass="p-0"><Table head={["SKU", "Product", "Location", "Pairs", "Value", "Days since received"]}>{dead.sort((a, b) => b.value - a.value).slice(0, 40).map((d) => <tr key={d.sku + d.loc}><td><Link className="link font-mono text-xs" href={`/products/${d.productId}`}>{d.sku}</Link></td><td className="text-xs">{d.name}</td><td className="text-xs">{d.loc}</td><td className="num">{d.qty}</td><td className="num">{formatINR(d.value, { compact: true })}</td><td className="num">{d.days === 999 ? "—" : d.days}</td></tr>)}</Table></Card>
    </div>
  );
}
