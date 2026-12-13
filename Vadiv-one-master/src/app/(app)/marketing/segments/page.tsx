import Link from "next/link";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { customerStats } from "@/server/crm";
import { PageHeader, Card, Table, Notice } from "@/components/ui";
import { formatINR } from "@/lib/money";

const ACTIONS: Record<string, string> = {
  Champions: "Early access to launches, referral rewards", Loyal: "Loyalty points multiplier, size-restock alerts", Potential: "Second-purchase coupon within 30 days",
  New: "Welcome care-guide + polish offer", "At risk": "Win-back coupon, personal call from store", Hibernating: "Festival reactivation offer", Lost: "Low-cost reminder only (respect consent)",
};

export default async function Segments() {
  const user = await guard("marketing.view");
  const ids = await allowedLocationIds(user);
  const stats = await customerStats(ids);
  const customers = await db.customer.findMany({ where: { deletedAt: null, id: { in: [...stats.keys()] } }, select: { id: true, consentSms: true, consentEmail: true, consentWhatsapp: true, birthday: true } });
  const seg = new Map<string, { n: number; spend: number; clv: number; sms: number; email: number; wa: number; churn: number }>();
  for (const c of customers) {
    const s = stats.get(c.id)!; const k = s.segment;
    const g = seg.get(k) ?? { n: 0, spend: 0, clv: 0, sms: 0, email: 0, wa: 0, churn: 0 };
    g.n++; g.spend += s.spend; g.clv += s.clv; g.churn += s.churn === "HIGH" ? 1 : 0; if (c.consentSms) g.sms++; if (c.consentEmail) g.email++; if (c.consentWhatsapp) g.wa++;
    seg.set(k, g);
  }
  const month = new Date().getMonth();
  const bdays = customers.filter((c) => c.birthday && c.birthday.getMonth() === month).length;
  return (
    <div className="space-y-4">
      <PageHeader title="Customer segments" subtitle="RFM segments from real purchase history, with contactable counts (consent only)" crumbs={[{ label: "Marketing", href: "/marketing" }, { label: "Segments" }]} />
      <Notice>Only customers who gave consent for a channel may be contacted on it. Exports include consent flags; filter on them before sending.</Notice>
      <Card bodyClass="p-0">
        <Table head={["Segment", "Customers", "Total spend", "Avg CLV", "High churn risk", "SMS ok", "Email ok", "WhatsApp ok", "Suggested action", ""]}>
          {[...seg].sort((a, b) => b[1].spend - a[1].spend).map(([k, g]) => (
            <tr key={k}><td className="font-medium">{k}</td><td className="num">{g.n}</td><td className="num">{formatINR(g.spend, { compact: true })}</td><td className="num">{formatINR(g.clv / g.n, { compact: true })}</td><td className="num">{g.churn}</td><td className="num">{g.sms}</td><td className="num">{g.email}</td><td className="num">{g.wa}</td><td className="text-xs">{ACTIONS[k] ?? ""}</td>
              <td><Link className="link text-xs" href={`/crm/customers?segment=${encodeURIComponent(k)}`}>View</Link>{can(user, "crm.export") && <> · <Link className="link text-xs" href={`/api/reports/customers?segment=${encodeURIComponent(k)}`}>CSV</Link></>}</td></tr>
          ))}
        </Table>
      </Card>
      <p className="text-sm">Birthdays this month: <b>{bdays}</b> customers.</p>
    </div>
  );
}
