import Link from "next/link";
import { guard, allowedLocationIds, can } from "@/server/auth";
import { db } from "@/server/db";
import { customerStats } from "@/server/crm";
import { PageHeader, Card, Stat, Table, Badge } from "@/components/ui";
import { BarsChart } from "@/components/client/Charts";
import { formatINR, formatDate, istDateKey, addDays } from "@/lib/money";
import { pct } from "@/server/analytics";

export default async function CrmHome() {
  const user = await guard("crm.view");
  const ids = await allowedLocationIds(user);
  const stats = await customerStats(ids);
  const all = [...stats.values()];
  const totalCustomers = await db.customer.count({ where: { deletedAt: null } });
  const newThisMonth = await db.customer.count({ where: { createdAt: { gte: addDays(new Date(), -30) }, deletedAt: null } });
  const repeat = all.filter((s) => s.orders > 1).length;
  const segs = new Map<string, number>();
  all.forEach((s) => segs.set(s.segment, (segs.get(s.segment) ?? 0) + 1));
  const walkIn = await db.sale.count({ where: { customerId: null, ...(ids ? { locationId: { in: ids } } : {}) } });
  const registered = all.reduce((a, s) => a + s.orders, 0);
  // Cohorts: customers by first-purchase month, % who bought again in a later month.
  const cohorts = new Map<string, { n: number; returned: number }>();
  for (const s of all) {
    if (!s.firstPurchase) continue;
    const k = istDateKey(s.firstPurchase).slice(0, 7);
    const c = cohorts.get(k) ?? { n: 0, returned: 0 };
    c.n++; if (s.lastPurchase && istDateKey(s.lastPurchase).slice(0, 7) !== k) c.returned++;
    cohorts.set(k, c);
  }
  const followUps = await db.customerInteraction.findMany({ where: { status: "OPEN" }, include: { customer: true }, orderBy: { dueDate: "asc" }, take: 8 });
  const top = all.sort((a, b) => b.clv - a.clv).slice(0, 8);
  const names = await db.customer.findMany({ where: { id: { in: top.map((t) => t.id) } }, select: { id: true, name: true } });
  return (
    <div className="space-y-4">
      <PageHeader title="CRM overview" crumbs={[{ label: "CRM" }]} actions={<>{can(user, "crm.create") && <Link className="btn-primary" href="/crm/customers/new">New customer</Link>}<Link className="btn-secondary" href="/crm/leads">Lead pipeline</Link></>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Customers" value={totalCustomers.toLocaleString("en-IN")} hint={`${newThisMonth} new in 30 days`} />
        <Stat label="Buying customers" value={all.length} />
        <Stat label="Repeat purchase rate" value={pct(all.length ? repeat / all.length : 0)} />
        <Stat label="Bills with customer captured" value={pct(registered / Math.max(1, registered + walkIn))} hint="vs walk-in" />
        <Stat label="Open cases / follow-ups" value={followUps.length} href="/crm/cases" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="RFM segments"><BarsChart data={[...segs].map(([k, v]) => ({ segment: k, customers: v }))} xKey="segment" series={[{ key: "customers", label: "Customers" }]} money={false} horizontal height={240} /></Card>
        <Card title="Cohorts by first purchase month" bodyClass="p-0">
          <Table head={["Cohort", "Customers", "Came back", "Retention"]}>{[...cohorts].sort().reverse().slice(0, 8).map(([k, c]) => <tr key={k}><td>{k}</td><td className="num">{c.n}</td><td className="num">{c.returned}</td><td className="num">{pct(c.returned / c.n)}</td></tr>)}</Table>
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Highest estimated lifetime value" bodyClass="p-0">
          <Table head={["Customer", "Segment", "Orders", "CLV (est.)", "Churn risk"]}>
            {top.map((t) => <tr key={t.id}><td><Link className="link" href={`/crm/customers/${t.id}`}>{names.find((n) => n.id === t.id)?.name}</Link></td><td><Badge tone="tan">{t.segment}</Badge></td><td className="num">{t.orders}</td><td className="num">{formatINR(t.clv, { compact: true })}</td><td><Badge>{t.churn}</Badge></td></tr>)}
          </Table>
          <p className="px-4 py-2 text-[11px] text-ink-500">CLV = avg order × orders/year × 3 years × gross margin, from actual history. An estimate, not a prediction.</p>
        </Card>
        <Card title="Open follow-ups & cases" bodyClass="p-0">
          <Table head={["Customer", "Type", "Subject", "Due"]}>{followUps.map((f) => <tr key={f.id}><td><Link className="link" href={`/crm/customers/${f.customerId}`}>{f.customer.name}</Link></td><td><Badge>{f.type}</Badge></td><td className="text-xs">{f.subject}</td><td className="text-xs">{formatDate(f.dueDate)}</td></tr>)}</Table>
        </Card>
      </div>
    </div>
  );
}
