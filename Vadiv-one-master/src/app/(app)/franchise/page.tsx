import Link from "next/link";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { storeMetrics } from "@/server/franchise";
import { PageHeader, Card, Table, Stat, Badge } from "@/components/ui";
import { BarsChart } from "@/components/client/Charts";
import { formatINR, formatDate } from "@/lib/money";
import { pct } from "@/server/analytics";
import { FRANCHISE_STAGES } from "@/lib/constants";

export default async function FranchiseOverview() {
  const user = await guard("franchise.view");
  const ids = await allowedLocationIds(user);
  // A franchise owner goes straight to their own dashboard.
  if (ids && ids.length === 1) { const own = await db.location.findUnique({ where: { id: ids[0] } }); if (own?.franchiseId) redirect(`/franchise/${own.franchiseId}`); }
  const franchises = await db.franchise.findMany({ where: ids ? { location: { id: { in: ids } } } : {}, include: { location: true, invoices: true, region: true }, orderBy: { name: "asc" } });
  const active = franchises.filter((f) => f.location && f.stage === "ACTIVE");
  const metrics = await Promise.all(active.map(async (f) => ({ f, m: await storeMetrics(f.location!.id, f.location!.monthlyTarget) })));
  const dues = (f: (typeof franchises)[number]) => f.invoices.reduce((a, i) => a + i.total - i.paid, 0);
  const overdue = (f: (typeof franchises)[number]) => f.invoices.filter((i) => i.status !== "PAID" && i.dueDate < new Date()).length;
  const expiring = (f: (typeof franchises)[number]) => (f.agreementEnd ? Math.ceil((f.agreementEnd.getTime() - Date.now()) / 86400000) : null);
  const regionPerf = new Map<string, number>(); metrics.forEach(({ f, m }) => regionPerf.set(f.region?.name ?? "—", (regionPerf.get(f.region?.name ?? "—") ?? 0) + m.k30.revenue));
  return (
    <div className="space-y-4">
      <PageHeader title="Franchise management" subtitle="All franchises, ranked on live sales, stock and dues" crumbs={[{ label: "Franchise" }]} actions={can(user, "franchise.create") && <Link className="btn-primary" href="/franchise/new">Onboard franchise</Link>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Active franchises" value={active.length} />
        <Stat label="In pipeline" value={franchises.filter((f) => ["ENQUIRY", "APPLICATION", "VERIFICATION", "APPROVED", "AGREEMENT", "SETUP"].includes(f.stage)).length} hint="applications & setup" />
        <Stat label="Franchise revenue (30d)" value={formatINR(metrics.reduce((a, x) => a + x.m.k30.revenue, 0), { compact: true })} />
        <Stat label="Dues outstanding" value={formatINR(franchises.reduce((a, f) => a + dues(f), 0), { compact: true })} hint={`${franchises.reduce((a, f) => a + overdue(f), 0)} overdue invoices`} href="/finance/receivables" />
        <Stat label="Stockouts across franchises" value={metrics.reduce((a, x) => a + x.m.stockouts, 0)} tone="warn" />
      </div>
      <Card title="Franchise ranking (last 30 days)" bodyClass="p-0">
        <Table head={["Franchise", "Region", "Revenue 30d", "Growth", "MTD vs target", "Margin", "ATV", "Return rate", "Discount", "Stock units", "Low / out", "Turnover", "Dues", "Agreement"]}>
          {metrics.sort((a, b) => b.m.k30.revenue - a.m.k30.revenue).map(({ f, m }) => (
            <tr key={f.id}>
              <td><Link className="link" href={`/franchise/${f.id}`}>{f.name}</Link></td><td className="text-xs">{f.region?.name}</td>
              <td className="num">{formatINR(m.k30.revenue, { compact: true })}</td><td className="num">{pct(m.growth)}</td><td className="num">{pct(m.achievement, 0)}</td><td className="num">{pct(m.k30.margin)}</td>
              <td className="num">{formatINR(m.k30.aov, { noDecimals: true })}</td><td className="num">{pct(m.k30.returnRate)}</td><td className="num">{pct(m.k30.discountRate)}</td>
              <td className="num">{m.units}</td><td className="num">{m.low.length} / {m.stockouts}</td><td className="num">{m.turnover?.toFixed(1) ?? "—"}×</td>
              <td className="num">{formatINR(dues(f), { compact: true })}</td><td>{(() => { const d = expiring(f); return d === null ? "—" : <Badge tone={d < 60 ? "red" : "green"}>{d < 0 ? "Expired" : `${d}d left`}</Badge>; })()}</td>
            </tr>
          ))}
        </Table>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Regional performance (30d revenue)"><BarsChart data={[...regionPerf].map(([region, revenue]) => ({ region, revenue }))} xKey="region" series={[{ key: "revenue", label: "Revenue" }]} height={200} /></Card>
        <Card title="Franchise lifecycle" bodyClass="p-0">
          <Table head={["Franchise", "City", "Stage", "Fee", "Since"]}>
            {franchises.map((f) => <tr key={f.id}><td><Link className="link" href={`/franchise/${f.id}`}>{f.name}</Link></td><td className="text-xs">{f.city}</td><td><Badge>{f.stage}</Badge></td><td className="num">{formatINR(f.franchiseFee, { compact: true })}</td><td className="text-xs">{formatDate(f.openingDate ?? f.agreementStart ?? f.createdAt)}</td></tr>)}
          </Table>
          <p className="px-4 py-2 text-[11px] text-ink-500">Lifecycle: {FRANCHISE_STAGES.join(" → ")}</p>
        </Card>
      </div>
    </div>
  );
}
