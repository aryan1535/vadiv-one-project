import Link from "next/link";
import { notFound } from "next/navigation";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { storeMetrics } from "@/server/franchise";
import { dailySales, salesBy, pct } from "@/server/analytics";
import { latestForecastMap } from "@/server/queries";
import { PageHeader, Card, Table, Stat, Badge, Notice } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { TrendChart } from "@/components/client/Charts";
import { formatINR, formatDate, addDays, istDateKey, paiseToRupeeString } from "@/lib/money";
import { FRANCHISE_STAGES } from "@/lib/constants";
import { FranchiseFields } from "../FranchiseForm";
import { updateFranchiseAction, franchiseStageAction, royaltyInvoiceAction, franchisePaymentAction } from "../actions";

export default async function FranchiseDashboard({ params }: { params: Promise<{ id: string }> }) {
  const user = await guard("franchise.view");
  const { id } = await params;
  const f = await db.franchise.findUnique({ where: { id }, include: { location: true, region: true, invoices: { orderBy: { createdAt: "desc" }, include: { payments: true } } } });
  if (!f) notFound();
  const ids = await allowedLocationIds(user);
  if (ids && (!f.location || !ids.includes(f.location.id))) notFound();
  const loc = f.location;
  const m = loc ? await storeMetrics(loc.id, loc.monthlyTarget) : null;
  const last30 = { from: addDays(new Date(), -29), to: new Date() };
  const [daily, top, transfers, events, promos, fc] = loc ? await Promise.all([
    dailySales([loc.id], last30), salesBy("product", [loc.id], last30, 5),
    db.stockTransfer.findMany({ where: { toLocationId: loc.id, status: { in: ["REQUESTED", "APPROVED", "DISPATCHED"] } }, orderBy: { createdAt: "desc" } }),
    db.event.findMany({ where: { startDate: { gte: new Date(), lt: addDays(new Date(), 30) }, OR: [{ locationId: null }, { locationId: loc.id }] }, orderBy: { startDate: "asc" }, take: 5 }),
    db.promotion.findMany({ where: { status: "APPROVED", endDate: { gte: new Date() } } }),
    latestForecastMap(loc.id),
  ]) : [[], [], [], [], [], new Map()];
  const slow = loc ? await db.stockLevel.findMany({ where: { locationId: loc.id, onHand: { gt: 0 }, variant: { saleItems: { none: { sale: { locationId: loc.id, createdAt: { gte: addDays(new Date(), -45) } } } } } }, include: { variant: true }, take: 6 }) : [];
  const suggest = [...fc.values()].filter((x) => x.suggestedQty > 0).sort((a, b) => b.suggestedQty - a.suggestedQty).slice(0, 8);
  const sugVars = await db.productVariant.findMany({ where: { id: { in: suggest.map((s) => (s as { variantId: string }).variantId) } } });
  const dues = f.invoices.reduce((a, i) => a + i.total - i.paid, 0);
  const lastMonth = istDateKey(addDays(new Date(`${istDateKey().slice(0, 7)}-01T12:00:00+05:30`), -1)).slice(0, 7);
  return (
    <div className="space-y-4">
      <PageHeader title={f.name} subtitle={`${f.code} · ${f.ownerName} · ${f.city ?? ""} · ${f.model} · royalty ${f.royaltyPercent}%`} crumbs={[{ label: "Franchise", href: "/franchise" }, { label: f.name }]}
        actions={<><Badge>{f.stage}</Badge>{loc && can(user, "inventory.create") && <Link className="btn-primary" href={`/inventory/transfers/new?to=${loc.id}`}>Request stock</Link>}</>} />
      {f.agreementEnd && f.agreementEnd.getTime() - Date.now() < 60 * 86400000 && <Notice tone="warn">Agreement expires on {formatDate(f.agreementEnd)}. Start renewal.</Notice>}
      {!loc && <Notice>This franchise has no store yet. Move it to Active to create the store location.</Notice>}
      {m && <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          <Stat label="Today" value={formatINR(m.today.revenue, { compact: true })} hint={`${m.today.count} bills`} />
          <Stat label="Month to date" value={formatINR(m.mtd.revenue, { compact: true })} hint={`Target ${formatINR(m.target, { compact: true })} · ${pct(m.achievement, 0)}`} tone={m.achievement !== null && m.achievement >= 1 ? "good" : "default"} />
          <Stat label="Gross margin 30d" value={pct(m.k30.margin)} hint={`Net profit ${formatINR(m.netProfit30, { compact: true })}`} />
          <Stat label="Inventory" value={`${m.units} pairs`} hint={`${m.skus} SKUs · turnover ${m.turnover?.toFixed(1) ?? "—"}×`} />
          <Stat label="Low / out of stock" value={`${m.low.length} / ${m.stockouts}`} tone={m.low.length ? "warn" : "good"} href={`/inventory?location=${loc!.id}&low=1`} />
          <Stat label="Staff present" value={`${m.present} / ${m.staff}`} hint={`Expenses 30d ${formatINR(m.expenses30, { compact: true })}`} />
        </div>
        <div className="grid gap-4 xl:grid-cols-3">
          <Card title="Daily revenue (30 days)" className="xl:col-span-2"><TrendChart data={daily} xKey="label" series={[{ key: "revenue", label: "Revenue" }]} height={220} /></Card>
          <Card title="Performance (30d)">
            <dl className="grid grid-cols-2 gap-y-2 text-sm">
              {[["Growth vs prior 30d", pct(m.growth)], ["Avg transaction", formatINR(m.k30.aov, { noDecimals: true })], ["Units / bill", m.k30.upt.toFixed(2)], ["Return rate", pct(m.k30.returnRate)], ["Discount dependency", pct(m.k30.discountRate)], ["Revenue / employee", m.productivity ? formatINR(m.productivity, { compact: true }) : "—"], ["Days of inventory", m.daysOfInventory?.toFixed(0) ?? "—"], ["Inventory accuracy", pct(m.inventoryAccuracy)], ["Conversion rate", "needs footfall counter"]].map(([k, v]) => <div key={k} className="contents"><dt className="text-ink-500">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}
            </dl>
          </Card>
        </div>
        <div className="grid gap-4 xl:grid-cols-3">
          <Card title="Best sellers (30d)" bodyClass="p-0"><Table head={["Product", "Units", "Revenue"]}>{top.map((t) => <tr key={t.key}><td>{t.label}</td><td className="num">{t.units}</td><td className="num">{formatINR(t.revenue, { compact: true })}</td></tr>)}</Table></Card>
          <Card title="Slow movers (no sale in 45 days)" bodyClass="p-0"><Table head={["SKU", "On hand"]}>{slow.map((s) => <tr key={s.id}><td className="font-mono text-xs">{s.variant.sku}</td><td className="num">{s.onHand}</td></tr>)}</Table></Card>
          <Card title="Suggested replenishment (forecast)" bodyClass="p-0"><Table head={["SKU", "7d demand", "Suggest"]}>{suggest.map((s) => { const x = s as { variantId: string; d7: number; suggestedQty: number; provisional: boolean }; return <tr key={x.variantId}><td className="font-mono text-xs">{sugVars.find((v) => v.id === x.variantId)?.sku}{x.provisional && " *"}</td><td className="num">{x.d7.toFixed(1)}</td><td className="num font-semibold">{x.suggestedQty}</td></tr>; })}</Table><p className="px-4 py-2 text-[11px] text-ink-500">* provisional — limited history</p></Card>
        </div>
        <div className="grid gap-4 xl:grid-cols-3">
          <Card title="Pending stock orders" bodyClass="p-0"><Table head={["Number", "Status", "Date"]}>{transfers.map((t) => <tr key={t.id}><td><Link className="link font-mono text-xs" href={`/inventory/transfers/${t.id}`}>{t.number}</Link></td><td><Badge>{t.status}</Badge></td><td className="text-xs">{formatDate(t.createdAt)}</td></tr>)}</Table></Card>
          <Card title="Upcoming events"><ul className="space-y-1 text-sm">{events.map((e) => <li key={e.id} className="flex justify-between"><span>{e.title}</span><span className="text-xs text-ink-500">{formatDate(e.startDate)}</span></li>)}{!events.length && <li className="text-ink-500">None</li>}</ul></Card>
          <Card title="Current promotions"><ul className="space-y-1 text-sm">{promos.filter((p) => !p.locationIds || p.locationIds.includes(loc!.id)).map((p) => <li key={p.id} className="flex justify-between"><span>{p.name}</span><span className="text-xs">{p.code ?? "auto"}</span></li>)}</ul></Card>
        </div>
      </>}
      <Card title={`Invoices & dues — outstanding ${formatINR(dues)}`} bodyClass="p-0">
        <Table head={["Invoice", "Type", "Date", "Due", "Total", "Paid", "Status", ""]}>
          {f.invoices.map((i) => (
            <tr key={i.id}><td className="font-mono text-xs">{i.number}</td><td>{i.type}</td><td className="text-xs">{formatDate(i.createdAt)}</td><td className={`text-xs ${i.status !== "PAID" && i.dueDate < new Date() ? "font-semibold text-red-700" : ""}`}>{formatDate(i.dueDate)}</td><td className="num">{formatINR(i.total)}</td><td className="num">{formatINR(i.paid)}</td><td><Badge>{i.status}</Badge></td>
              <td>{i.status !== "PAID" && can(user, "finance.create") && <ActionForm action={franchisePaymentAction} inline submitLabel="Record payment" submitClass="btn-secondary btn-sm"><input type="hidden" name="invoiceId" value={i.id} /><input className="input w-28 py-1" name="amount" defaultValue={paiseToRupeeString(i.total - i.paid)} /><input className="input w-28 py-1" name="reference" placeholder="UTR" /></ActionForm>}</td></tr>
          ))}
        </Table>
        {loc && can(user, "finance.create") && user.scope === "ALL" && <div className="border-t p-4 dark:border-stone-800"><ActionForm action={royaltyInvoiceAction} inline submitLabel="Raise royalty invoice"><input type="hidden" name="id" value={f.id} /><input className="input w-36" name="month" defaultValue={lastMonth} pattern="\d{4}-\d{2}" /></ActionForm></div>}
      </Card>
      {can(user, "franchise.edit") && user.scope === "ALL" && <>
        <Card title="Lifecycle stage">
          <ActionForm action={franchiseStageAction} inline submitLabel="Update stage" confirm="Change this franchise's stage?"><input type="hidden" name="id" value={f.id} /><select className="input w-56" name="stage" defaultValue={f.stage}>{FRANCHISE_STAGES.map((s) => <option key={s}>{s}</option>)}</select></ActionForm>
        </Card>
        <Card title="Franchise details & agreement"><ActionForm action={updateFranchiseAction} submitLabel="Save"><input type="hidden" name="id" value={f.id} /><FranchiseFields f={f} regions={await db.region.findMany()} /></ActionForm></Card>
      </>}
    </div>
  );
}
