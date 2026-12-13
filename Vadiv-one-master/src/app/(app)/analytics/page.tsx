import Link from "next/link";
import { guard, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { userLocations, sp1 } from "@/server/queries";
import { rangeFromParams, periodComparison, dailySales, salesBy, pct, type Dim } from "@/server/analytics";
import { PageHeader, Card, Table, Stat } from "@/components/ui";
import { TrendChart, BarsChart } from "@/components/client/Charts";
import { formatINR } from "@/lib/money";
import { PAYMENT_METHODS } from "@/lib/constants";

const DIMS: Record<Dim, string> = { category: "Category", product: "Design / product", size: "Size", colour: "Colour", location: "Store", sku: "SKU" };
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default async function SalesAnalytics({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await guard("analytics.view");
  const sp = await searchParams;
  const allowed = await allowedLocationIds(user);
  const loc = sp1(sp.location);
  const ids = loc ? (allowed && !allowed.includes(loc) ? allowed : [loc]) : allowed;
  const r = rangeFromParams({ from: sp1(sp.from), to: sp1(sp.to) }, 30);
  const dim = (sp1(sp.dim) as Dim) in DIMS ? (sp1(sp.dim) as Dim) : "category";
  const locWhere = ids ? { locationId: { in: ids } } : {};
  const [cmp, daily, by, locations, sales, payments] = await Promise.all([
    periodComparison(ids, r), dailySales(ids, r), salesBy(dim, ids, r, 25), userLocations(user, ["COMPANY_STORE", "FRANCHISE_STORE"]),
    db.sale.findMany({ where: { ...locWhere, createdAt: { gte: r.from, lt: r.to } }, select: { createdAt: true, total: true, items: { select: { variant: { select: { productId: true } } } } } }),
    db.payment.groupBy({ by: ["method"], where: { sale: { ...locWhere, createdAt: { gte: r.from, lt: r.to } } }, _sum: { amount: true }, _count: true }),
  ]);
  // Weekday × hour heat table (IST) and frequently bought together (product pairs on the same bill).
  const heat = Array.from({ length: 7 }, () => new Array(14).fill(0) as number[]);
  const pairs = new Map<string, number>();
  for (const s of sales) {
    const ist = new Date(s.createdAt.getTime() + 5.5 * 3600000);
    const h = ist.getUTCHours() - 9; const wd = (ist.getUTCDay() + 6) % 7;
    if (h >= 0 && h < 14) heat[wd][h] += s.total;
    const ps = [...new Set(s.items.map((i) => i.variant.productId))].sort();
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) pairs.set(`${ps[i]}|${ps[j]}`, (pairs.get(`${ps[i]}|${ps[j]}`) ?? 0) + 1);
  }
  const maxHeat = Math.max(1, ...heat.flat());
  const topPairs = [...pairs].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const pNames = new Map((await db.product.findMany({ where: { id: { in: topPairs.flatMap(([k]) => k.split("|")) } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
  const { cur, before, growth } = cmp;
  const delta = (a: number, b: number) => (b ? pct((a - b) / b) : "—");
  const payTotal = payments.reduce((a, p) => a + (p._sum.amount ?? 0), 0);
  return (
    <div className="space-y-4">
      <PageHeader title="Sales analytics" subtitle={`${r.fromKey} to ${r.toKey}, compared with the previous period of equal length. Revenue is net of GST.`} crumbs={[{ label: "Analytics" }]}
        actions={<Link className="btn-secondary" href={`/api/reports/sales?from=${r.fromKey}&to=${r.toKey}${loc ? `&location=${loc}` : ""}`}>Export CSV</Link>} />
      <form className="flex flex-wrap items-end gap-2">
        <label className="text-xs">From<input className="input mt-1 w-40" type="date" name="from" defaultValue={r.fromKey} /></label>
        <label className="text-xs">To<input className="input mt-1 w-40" type="date" name="to" defaultValue={r.toKey} /></label>
        <label className="text-xs">Store<select className="input mt-1 w-48" name="location" defaultValue={loc}>{!allowed && <option value="">All stores</option>}{allowed && allowed.length > 1 && <option value="">All my stores</option>}{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <label className="text-xs">Break down by<select className="input mt-1 w-44" name="dim" defaultValue={dim}>{Object.entries(DIMS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <button className="btn-secondary">Apply</button>
        {[["7d", 7], ["30d", 30], ["90d", 90], ["1y", 365]].map(([l, d]) => <Link key={l} className="btn-secondary btn-sm" href={`?dim=${dim}${loc ? `&location=${loc}` : ""}&from=${new Date(Date.now() - (Number(d) - 1) * 86400000).toISOString().slice(0, 10)}`}>{l}</Link>)}
      </form>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <Stat label="Net revenue" value={formatINR(cur.revenue, { compact: true })} hint={`${growth === null ? "—" : pct(growth)} vs prev.`} tone={growth !== null && growth < 0 ? "bad" : "good"} />
        <Stat label="Gross profit" value={formatINR(cur.grossProfit, { compact: true })} hint={`margin ${pct(cur.margin)} (prev ${pct(before.margin)})`} />
        <Stat label="Bills" value={cur.count} hint={`${delta(cur.count, before.count)} vs prev.`} />
        <Stat label="Avg bill value" value={formatINR(cur.aov, { noDecimals: true })} hint={`${delta(cur.aov, before.aov)} vs prev.`} />
        <Stat label="Units / bill" value={cur.upt.toFixed(2)} hint={`${cur.units} pairs`} />
        <Stat label="Discount · returns" value={`${pct(cur.discountRate)} · ${pct(cur.returnRate)}`} hint="of gross · of revenue" />
      </div>
      <Card title="Daily net revenue and gross profit"><TrendChart data={daily} xKey="label" series={[{ key: "revenue", label: "Revenue" }, { key: "profit", label: "Gross profit" }]} /></Card>
      <div className="grid gap-4 xl:grid-cols-5">
        <Card title={`By ${DIMS[dim].toLowerCase()}`} className="xl:col-span-2"><BarsChart data={by.slice(0, 12).map((b) => ({ label: b.label, revenue: b.revenue }))} xKey="label" series={[{ key: "revenue", label: "Revenue" }]} horizontal height={Math.max(220, Math.min(12, by.length) * 28)} /></Card>
        <Card title={`${DIMS[dim]} table`} className="xl:col-span-3" bodyClass="p-0">
          <Table head={[DIMS[dim], "Pairs", "Revenue", "Share", "Gross profit", "Margin", "Discount", "Returned"]}>
            {by.map((b) => <tr key={b.key}><td>{b.href ? <Link className="link" href={b.href}>{b.label}</Link> : b.label}</td><td className="num">{b.units}</td><td className="num">{formatINR(b.revenue, { compact: true })}</td><td className="num">{pct(cur.revenue ? b.revenue / cur.revenue : null)}</td><td className="num">{formatINR(b.profit, { compact: true })}</td><td className="num">{pct(b.revenue ? b.profit / b.revenue : null)}</td><td className="num">{formatINR(b.discount, { compact: true })}</td><td className="num">{b.returned}</td></tr>)}
          </Table>
        </Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="When customers buy (bill value, IST)" className="xl:col-span-2" bodyClass="overflow-x-auto">
          <table className="w-full text-[11px]"><thead><tr><th />{Array.from({ length: 14 }, (_, h) => <th key={h} className="px-1 font-normal text-ink-500">{h + 9}h</th>)}</tr></thead>
            <tbody>{heat.map((row, d) => <tr key={d}><td className="pr-2 text-ink-500">{WEEKDAYS[d]}</td>{row.map((v, h) => <td key={h} className="p-0.5"><div className="h-6 rounded-sm" style={{ background: `color-mix(in srgb, var(--viz-1) ${Math.round((v / maxHeat) * 100)}%, transparent)` }} title={`${WEEKDAYS[d]} ${h + 9}:00 — ${formatINR(v, { compact: true })}`} /></td>)}</tr>)}</tbody></table>
          <p className="mt-2 text-[11px] text-ink-500">Darker = more sales. Use it for staff rostering and promotion timing.</p>
        </Card>
        <Card title="Payment mix" bodyClass="p-0"><Table head={["Method", "Payments", "Amount", "Share"]}>{payments.sort((a, b) => (b._sum.amount ?? 0) - (a._sum.amount ?? 0)).map((p) => <tr key={p.method}><td>{PAYMENT_METHODS[p.method as keyof typeof PAYMENT_METHODS] ?? p.method}</td><td className="num">{p._count}</td><td className="num">{formatINR(p._sum.amount ?? 0, { compact: true })}</td><td className="num">{pct(payTotal ? (p._sum.amount ?? 0) / payTotal : null)}</td></tr>)}</Table></Card>
      </div>
      <Card title="Frequently bought together (same bill)" bodyClass="p-0"><Table head={["Product", "with", "Bills together"]} empty="Not enough multi-product bills in this period.">{topPairs.map(([k, n]) => { const [a, b] = k.split("|"); return <tr key={k}><td>{pNames.get(a)}</td><td>{pNames.get(b)}</td><td className="num">{n}</td></tr>; })}</Table></Card>
    </div>
  );
}
