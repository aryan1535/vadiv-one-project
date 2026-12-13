import Link from "next/link";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { userLocations, sp1 } from "@/server/queries";
import { pct } from "@/server/analytics";
import { PageHeader, Card, Table, Stat, Badge, Notice } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatDate, addDays } from "@/lib/money";
import { runForecastAction, replenishFromForecastAction } from "../actions";

export default async function ForecastPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await guard("analytics.view");
  const sp = await searchParams;
  const allowed = await allowedLocationIds(user);
  const stores = await userLocations(user, ["COMPANY_STORE", "FRANCHISE_STORE"]);
  const loc = sp1(sp.location) && stores.some((s) => s.id === sp1(sp.location)) ? sp1(sp.location) : stores[0]?.id ?? "";
  const risk = sp1(sp.risk) || "HIGH";
  const latest = await db.forecastRun.findFirst({ orderBy: { createdAt: "desc" } });
  if (!latest) return <div className="space-y-4"><PageHeader title="Demand forecast" crumbs={[{ label: "Analytics", href: "/analytics" }, { label: "Forecast" }]} /><Notice>No forecast has been run yet.</Notice>{can(user, "analytics.create") && <ActionForm action={runForecastAction} submitLabel="Run forecast now" />}</div>;
  const scopeWhere = allowed ? { locationId: { in: allowed } } : {};
  const [methods, counts, rows] = await Promise.all([
    db.forecastItem.groupBy({ by: ["method"], where: { runId: latest.id, ...scopeWhere }, _count: true, _avg: { wape: true } }),
    db.forecastItem.groupBy({ by: ["stockoutRisk", "provisional"], where: { runId: latest.id, method: { not: "NETWORK_SUM" }, ...scopeWhere }, _count: true }),
    db.forecastItem.findMany({ where: { runId: latest.id, locationId: loc, ...(risk !== "ALL" ? { stockoutRisk: risk } : {}) }, include: { variant: { include: { product: true } } }, orderBy: [{ daysOfCover: "asc" }, { d30: "desc" }], take: 80 }),
  ]);
  // Forecast vs actual: the most recent run at least 7 days old, its 7-day forecast against what actually sold.
  const past = await db.forecastRun.findFirst({ where: { asOf: { lte: addDays(new Date(), -7) } }, orderBy: { asOf: "desc" } });
  let accuracy: { name: string; forecast: number; actual: number; wape: number | null; bias: number | null }[] = [];
  if (past) {
    const pItems = await db.forecastItem.findMany({ where: { runId: past.id, method: { not: "NETWORK_SUM" }, ...scopeWhere }, select: { variantId: true, locationId: true, d7: true } });
    const act = await db.saleItem.findMany({ where: { sale: { createdAt: { gte: past.asOf, lt: addDays(past.asOf, 7) }, ...scopeWhere } }, select: { variantId: true, qty: true, sale: { select: { locationId: true } } } });
    const actual = new Map<string, number>(); for (const a of act) { const k = `${a.variantId}:${a.sale.locationId}`; actual.set(k, (actual.get(k) ?? 0) + a.qty); }
    const byLoc = new Map<string, { f: number; a: number; err: number }>();
    for (const i of pItems) { const a = actual.get(`${i.variantId}:${i.locationId}`) ?? 0; const g = byLoc.get(i.locationId) ?? { f: 0, a: 0, err: 0 }; g.f += i.d7; g.a += a; g.err += Math.abs(i.d7 - a); byLoc.set(i.locationId, g); }
    const names = new Map((await db.location.findMany({ where: { id: { in: [...byLoc.keys()] } } })).map((l) => [l.id, l.name]));
    accuracy = [...byLoc].map(([id, g]) => ({ name: names.get(id) ?? id, forecast: g.f, actual: g.a, wape: g.a ? g.err / g.a : null, bias: g.a ? (g.f - g.a) / g.a : null }));
  }
  const n = (r: string, p?: boolean) => counts.filter((c) => c.stockoutRisk === r && (p === undefined || c.provisional === p)).reduce((a, c) => a + c._count, 0);
  const provisional = counts.filter((c) => c.provisional).reduce((a, c) => a + c._count, 0), total = counts.reduce((a, c) => a + c._count, 0);
  return (
    <div className="space-y-4">
      <PageHeader title="Demand forecast" subtitle={`Model ${latest.modelVersion} · run ${formatDate(latest.asOf)} · ${latest.historyDays} days of history`} crumbs={[{ label: "Analytics", href: "/analytics" }, { label: "Forecast" }]}
        actions={can(user, "analytics.create") && <ActionForm action={runForecastAction} inline submitLabel="Re-run forecast now" confirm="Recompute forecasts for every SKU and store? This takes up to a minute." />} />
      <Notice>How it works: for every SKU at every store we rebuild daily sales from the stock ledger, skip days the item was out of stock (lost sales are not counted as zero demand), back-test four simple methods (28-day average, 14-day weighted average, exponential smoothing, weekday-seasonal) on the last 6 weeks, and keep the one with the lowest error. Rows with under 6 weeks of history or under 5 sales are marked <b>provisional</b>. These are statistical baselines, not guarantees.</Notice>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="SKU-store forecasts" value={total} />
        <Stat label="High stock-out risk" value={n("HIGH")} tone="bad" hint={`${n("HIGH", true)} provisional`} />
        <Stat label="Medium risk" value={n("MEDIUM")} tone="warn" />
        <Stat label="Provisional" value={pct(total ? provisional / total : null, 0)} hint="limited history" />
        <Stat label="Backtest WAPE (avg)" value={pct(methods.filter((m) => m._avg.wape !== null).reduce((a, m) => a + (m._avg.wape ?? 0) * m._count, 0) / Math.max(1, methods.filter((m) => m._avg.wape !== null).reduce((a, m) => a + m._count, 0)))} hint="lower is better" />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Methods selected (by backtest)" bodyClass="p-0"><Table head={["Method", "Rows", "Avg backtest WAPE"]}>{methods.map((m) => <tr key={m.method}><td className="font-mono text-xs">{m.method}</td><td className="num">{m._count}</td><td className="num">{m._avg.wape === null ? "—" : pct(m._avg.wape)}</td></tr>)}</Table><p className="px-4 py-2 text-[11px] text-ink-500">NETWORK_SUM = all stores combined at the central warehouse (used for production and purchasing).</p></Card>
        <Card title={past ? `Forecast vs actual — run of ${formatDate(past.asOf)}, next 7 days` : "Forecast vs actual"} bodyClass="p-0">
          {past ? <Table head={["Store", "Forecast pairs", "Actual pairs", "WAPE", "Bias"]}>{accuracy.map((a) => <tr key={a.name}><td>{a.name}</td><td className="num">{a.forecast.toFixed(0)}</td><td className="num">{a.actual}</td><td className="num">{pct(a.wape)}</td><td className="num">{a.bias === null ? "—" : `${a.bias > 0 ? "+" : ""}${pct(a.bias)}`}</td></tr>)}</Table> : <p className="p-4 text-sm text-ink-500">Needs a forecast run at least 7 days old.</p>}
          <p className="px-4 py-2 text-[11px] text-ink-500">WAPE = total absolute error ÷ actual units. Positive bias = over-forecast.</p>
        </Card>
      </div>
      <form className="flex flex-wrap items-end gap-2">
        <label className="text-xs">Store<select className="input mt-1 w-52" name="location" defaultValue={loc}>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="text-xs">Risk<select className="input mt-1 w-36" name="risk" defaultValue={risk}><option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option><option value="ALL">All</option></select></label>
        <button className="btn-secondary">Show</button>
      </form>
      <Card title="SKU forecasts and suggested replenishment" bodyClass="p-0">
        <ActionForm action={replenishFromForecastAction} submitLabel={can(user, "inventory.create") ? "Create replenishment request for ticked SKUs" : undefined} className="p-0">
          <input type="hidden" name="locationId" value={loc} />
          <Table head={["", "SKU", "Product", "Method", "Per day", "7d", "30d", "90d", "Available", "Inbound", "Days of cover", "Risk", "Suggest", "Backtest WAPE"]}>
            {rows.map((r) => <tr key={r.id}><td>{r.suggestedQty > 0 && <input type="checkbox" name="variantId" value={r.variantId} defaultChecked={r.stockoutRisk === "HIGH"} />}</td><td><Link className="link font-mono text-xs" href={`/products/${r.variant.productId}`}>{r.variant.sku}</Link></td><td className="text-xs">{r.variant.product.name}</td><td className="font-mono text-[11px]">{r.method}{r.provisional && <Badge tone="amber">provisional</Badge>}</td>
              <td className="num">{r.dailyRate.toFixed(2)}</td><td className="num">{r.d7.toFixed(1)}</td><td className="num">{r.d30.toFixed(0)}</td><td className="num">{r.d90.toFixed(0)}</td><td className="num">{r.available}</td><td className="num">{r.inbound || ""}</td><td className="num">{r.daysOfCover === null ? "∞" : r.daysOfCover.toFixed(0)}</td><td><Badge tone={r.stockoutRisk === "HIGH" ? "red" : r.stockoutRisk === "MEDIUM" ? "amber" : "green"}>{r.stockoutRisk}</Badge></td><td className="num font-semibold">{r.suggestedQty || ""}</td><td className="num">{r.wape === null ? "—" : pct(r.wape)}</td></tr>)}
          </Table>
        </ActionForm>
        <p className="px-4 py-2 text-[11px] text-ink-500">Suggested quantity covers lead time (4 days) + review period (7 days) + safety stock (95% service level) minus available and inbound stock. A replenishment request still needs warehouse approval.</p>
      </Card>
    </div>
  );
}
