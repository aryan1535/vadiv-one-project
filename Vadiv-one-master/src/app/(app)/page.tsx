import Link from "next/link";
import { guard, allowedLocationIds, can } from "@/server/auth";
import { db } from "@/server/db";
import { salesKpis, dailySales, salesBy, periodComparison, velocity, pct } from "@/server/analytics";
import { lowStock } from "@/server/queries";
import { PageHeader, Card, Stat, Badge, Table } from "@/components/ui";
import { TrendChart, BarsChart } from "@/components/client/Charts";
import { formatINR, formatDate, istDateKey, istStartOfDay, addDays } from "@/lib/money";

export default async function Dashboard() {
  const user = await guard("dashboard.view");
  const ids = await allowedLocationIds(user);
  const todayKey = istDateKey();
  const today = { from: istStartOfDay(todayKey), to: addDays(istStartOfDay(todayKey), 1) };
  const yesterday = { from: addDays(today.from, -1), to: today.from };
  const monthStart = istStartOfDay(`${todayKey.slice(0, 7)}-01`);
  const month = { from: monthStart, to: today.to };
  const last30 = { from: addDays(today.from, -29), to: today.to };
  const isStore = !!ids && ids.length === 1;

  const [kToday, kYest, kMonth, cmp, daily, topProducts, low, levels, locations] = await Promise.all([
    salesKpis(ids, today), salesKpis(ids, yesterday), salesKpis(ids, month), periodComparison(ids, last30), dailySales(ids, last30),
    salesBy("product", ids, last30, 6), lowStock(ids), db.stockLevel.findMany({ where: ids ? { locationId: { in: ids } } : {}, include: { variant: { include: { product: true } }, location: true } }),
    db.location.findMany({ where: { ...(ids ? { id: { in: ids } } : {}), type: { in: ["COMPANY_STORE", "FRANCHISE_STORE"] } } }),
  ]);
  const valuation = levels.reduce((a, l) => a + (l.onHand + l.quarantine) * (l.location.type === "FRANCHISE_STORE" ? l.variant.product.wholesalePrice : l.variant.costPrice ?? l.variant.product.costPrice), 0);
  const units = levels.reduce((a, l) => a + l.onHand, 0);
  const stockoutLocs = new Set(low.filter((l) => l.available <= 0).map((l) => l.locationId)).size;

  const [pendingPO, pendingTransfers, franchiseDues, activeFranchises, upcomingEvents, activePromos, storeSales, run] = await Promise.all([
    can(user, "purchasing.view") ? db.purchaseOrder.count({ where: { status: { in: ["PENDING_APPROVAL", "APPROVED", "PARTIALLY_RECEIVED"] } } }) : Promise.resolve(null),
    db.stockTransfer.count({ where: { status: { in: ["REQUESTED", "APPROVED", "DISPATCHED"] }, ...(ids ? { OR: [{ toLocationId: { in: ids } }, { fromLocationId: { in: ids } }] } : {}) } }),
    db.franchiseInvoice.findMany({ where: { status: { not: "PAID" }, ...(ids ? { franchise: { location: { id: { in: ids } } } } : {}) }, select: { total: true, paid: true } }),
    db.franchise.count({ where: { stage: "ACTIVE" } }),
    db.event.findMany({ where: { startDate: { gte: today.from, lt: addDays(today.from, 30) }, ...(ids ? { OR: [{ locationId: null }, { locationId: { in: ids } }] } : {}) }, orderBy: { startDate: "asc" }, take: 6 }),
    db.promotion.findMany({ where: { status: "APPROVED", startDate: { lte: today.to }, endDate: { gte: today.from } }, take: 5 }),
    db.sale.groupBy({ by: ["locationId"], where: { createdAt: { gte: monthStart }, ...(ids ? { locationId: { in: ids } } : {}) }, _sum: { total: true, taxTotal: true } }),
    db.forecastRun.findFirst({ orderBy: { createdAt: "desc" } }),
  ]);
  const dues = franchiseDues.reduce((a, d) => a + d.total - d.paid, 0);
  const shortages = run ? await db.forecastItem.findMany({ where: { runId: run.id, stockoutRisk: "HIGH", ...(ids ? { locationId: { in: ids } } : { method: "NETWORK_SUM" }) }, include: { variant: { include: { product: true } } }, orderBy: { dailyRate: "desc" }, take: 6 }) : [];

  // Slow movers: in stock but no sales in 30 days.
  const vel = await velocity(ids, 30);
  const slow = levels.filter((l) => l.onHand > 0 && !vel.get(l.variantId) && l.location.type !== "CENTRAL_WAREHOUSE").slice(0, 6);
  const ranking = locations.map((l) => {
    const s = storeSales.find((x) => x.locationId === l.id);
    const rev = (s?._sum.total ?? 0) - (s?._sum.taxTotal ?? 0);
    return { ...l, rev, achievement: l.monthlyTarget ? rev / l.monthlyTarget : null };
  }).sort((a, b) => b.rev - a.rev);
  const todayAttendance = isStore ? await db.attendance.groupBy({ by: ["status"], where: { date: todayKey, employee: { locationId: ids![0] } }, _count: true }) : [];
  const dayDelta = kYest.revenue ? (kToday.revenue - kYest.revenue) / kYest.revenue : null;

  return (
    <div className="space-y-6">
      <PageHeader title={isStore ? `${user.locationName} dashboard` : "Corporate dashboard"} subtitle={`${formatDate(new Date())} · figures from live records, revenue shown net of GST`}
        actions={<>{can(user, "sales.create") && <Link href="/pos" className="btn-primary">Open POS</Link>}<Link href="/analytics" className="btn-secondary">Analytics</Link></>} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="Today's revenue" value={formatINR(kToday.revenue, { compact: true })} hint={`${kToday.count} bills · vs yesterday ${pct(dayDelta)}`} />
        <Stat label="Month to date" value={formatINR(kMonth.revenue, { compact: true })} hint={`${kMonth.units} pairs sold`} />
        <Stat label="Gross margin (30d)" value={pct(cmp.cur.margin)} hint={`Growth vs prior 30d: ${pct(cmp.growth)}`} tone={cmp.growth !== null && cmp.growth < 0 ? "warn" : "good"} />
        <Stat label="Stock valuation" value={formatINR(valuation, { compact: true })} hint={`${units.toLocaleString("en-IN")} pairs on hand`} href="/analytics/inventory" />
        <Stat label="Low-stock SKUs" value={low.length} hint={`${stockoutLocs} location(s) with stockouts`} tone={low.length ? "warn" : "good"} href="/inventory?low=1" />
        {isStore ? <Stat label="Avg bill value (30d)" value={formatINR(cmp.cur.aov, { noDecimals: true })} hint={`${cmp.cur.upt.toFixed(2)} pairs / bill`} />
          : <Stat label="Active franchises" value={activeFranchises} hint={`${locations.filter((l) => l.type === "COMPANY_STORE").length} company stores`} href="/franchise" />}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Revenue — last 30 days" className="xl:col-span-2"><TrendChart data={daily} xKey="label" series={[{ key: "revenue", label: "Revenue" }]} /></Card>
        <Card title="Operations">
          <ul className="space-y-3 text-sm">
            {pendingPO !== null && <li className="flex justify-between"><Link href="/purchasing" className="link">Open purchase orders</Link><span className="font-semibold">{pendingPO}</span></li>}
            <li className="flex justify-between"><Link href="/inventory/transfers" className="link">Transfers in progress</Link><span className="font-semibold">{pendingTransfers}</span></li>
            <li className="flex justify-between"><Link href="/finance/receivables" className="link">Franchise dues outstanding</Link><span className="font-semibold">{formatINR(dues, { compact: true })}</span></li>
            <li className="flex justify-between"><span>Return rate (30d)</span><span className="font-semibold">{pct(cmp.cur.returnRate)}</span></li>
            <li className="flex justify-between"><span>Discount rate (30d)</span><span className="font-semibold">{pct(cmp.cur.discountRate)}</span></li>
            {isStore && <li className="flex justify-between"><Link href="/hr/attendance" className="link">Staff present today</Link><span className="font-semibold">{todayAttendance.find((a) => a.status === "PRESENT")?._count ?? 0}</span></li>}
          </ul>
          <div className="mt-4 border-t border-stone-100 pt-3 dark:border-stone-800">
            <div className="mb-2 text-xs font-semibold uppercase text-ink-500">Active promotions</div>
            {activePromos.length ? activePromos.map((p) => <div key={p.id} className="flex justify-between py-0.5 text-sm"><span>{p.name}</span>{p.code && <Badge tone="tan">{p.code}</Badge>}</div>) : <div className="text-sm text-ink-500">None running</div>}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={isStore ? "Month target" : "Store & franchise ranking (month to date)"} bodyClass="p-0">
          <Table head={["Location", "Type", "Revenue", "Target", "Achievement"]}>
            {ranking.map((l) => (
              <tr key={l.id}>
                <td className="font-medium">{l.type === "FRANCHISE_STORE" && l.franchiseId ? <Link className="link" href={`/franchise/${l.franchiseId}`}>{l.name}</Link> : l.name}</td>
                <td><Badge tone={l.type === "FRANCHISE_STORE" ? "tan" : "green"}>{l.type === "FRANCHISE_STORE" ? "Franchise" : "Company"}</Badge></td>
                <td className="num">{formatINR(l.rev, { compact: true })}</td>
                <td className="num">{l.monthlyTarget ? formatINR(l.monthlyTarget, { compact: true }) : "—"}</td>
                <td className="num">{l.achievement === null ? "—" : <span className={l.achievement >= 1 ? "text-brand-700" : ""}>{pct(l.achievement, 0)}</span>}</td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Top products (30 days)"><BarsChart data={topProducts.map((p) => ({ name: p.label, revenue: p.revenue }))} xKey="name" series={[{ key: "revenue", label: "Revenue" }]} horizontal height={240} /></Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Predicted shortages" actions={<Link href="/analytics/forecast" className="link text-xs">Forecast →</Link>} bodyClass="p-0">
          <Table head={["SKU", "Demand/day", "Cover", "Suggest"]} empty={<p className="p-4 text-sm text-ink-500">No high-risk SKUs in the latest forecast.</p>}>
            {shortages.map((s) => (
              <tr key={s.id}><td><div className="font-medium">{s.variant.sku}</div>{s.provisional && <Badge tone="gray">provisional</Badge>}</td><td className="num">{s.dailyRate.toFixed(2)}</td><td className="num">{s.daysOfCover === null ? "—" : `${s.daysOfCover.toFixed(0)}d`}</td><td className="num font-semibold">{s.suggestedQty}</td></tr>
            ))}
          </Table>
        </Card>
        <Card title="Slow movers (no sales in 30 days)" bodyClass="p-0">
          <Table head={["SKU", "Location", "On hand"]} empty={<p className="p-4 text-sm text-ink-500">Every stocked SKU sold in the last 30 days.</p>}>
            {slow.map((s) => <tr key={s.id}><td>{s.variant.sku}</td><td className="text-xs">{s.location.name}</td><td className="num">{s.onHand}</td></tr>)}
          </Table>
        </Card>
        <Card title="Upcoming (30 days)" actions={<Link href="/marketing/calendar" className="link text-xs">Calendar →</Link>}>
          <ul className="space-y-2 text-sm">
            {upcomingEvents.length ? upcomingEvents.map((e) => <li key={e.id} className="flex items-center justify-between gap-2"><span>{e.title}</span><span className="flex items-center gap-2 text-xs text-ink-500"><Badge tone="blue">{e.type}</Badge>{formatDate(e.startDate)}</span></li>) : <li className="text-ink-500">Nothing scheduled</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
