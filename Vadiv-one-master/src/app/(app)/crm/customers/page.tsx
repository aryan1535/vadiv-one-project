import Link from "next/link";
import { guard, allowedLocationIds, can } from "@/server/auth";
import { db } from "@/server/db";
import { customerStats } from "@/server/crm";
import { PageHeader, Card, Table, Filters, Pager, Badge } from "@/components/ui";
import { formatINR, formatDate } from "@/lib/money";
import { pageParams, sp1 } from "@/server/queries";

export default async function Customers({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await guard("crm.view");
  const sp = await searchParams;
  const { page, pageSize } = pageParams(sp);
  const q = sp1(sp.q), segment = sp1(sp.segment), dup = sp1(sp.dup) === "1";
  const stats = await customerStats(await allowedLocationIds(user));
  const customers = await db.customer.findMany({ where: { deletedAt: null, ...(q ? { OR: [{ name: { contains: q } }, { phone: { contains: q } }, { email: { contains: q } }, { code: { contains: q.toUpperCase() } }] } : {}) }, orderBy: { createdAt: "desc" } });
  let rows = customers.map((c) => ({ ...c, s: stats.get(c.id) }));
  if (segment) rows = rows.filter((r) => r.s?.segment === segment);
  if (dup) {
    const key = (c: { name: string; city: string | null }) => `${c.name.toLowerCase().trim()}|${(c.city ?? "").toLowerCase()}`;
    const counts = new Map<string, number>(); rows.forEach((r) => counts.set(key(r), (counts.get(key(r)) ?? 0) + 1));
    rows = rows.filter((r) => (counts.get(key(r)) ?? 0) > 1).sort((a, b) => key(a).localeCompare(key(b)));
  }
  const segments = [...new Set([...stats.values()].map((s) => s.segment))];
  return (
    <div>
      <PageHeader title="Customers" crumbs={[{ label: "CRM", href: "/crm" }, { label: "Customers" }]} actions={<>{can(user, "crm.create") && <Link className="btn-primary" href="/crm/customers/new">New customer</Link>}{can(user, "crm.export") && <Link className="btn-secondary" href="/api/reports/customers">Export CSV</Link>}</>} />
      <Card bodyClass="p-0">
        <div className="p-4 pb-0"><Filters>
          <input className="input w-64" name="q" placeholder="Name, phone, email, code" defaultValue={q} />
          <select className="input w-48" name="segment" defaultValue={segment}><option value="">All segments</option>{segments.map((s) => <option key={s}>{s}</option>)}</select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="dup" value="1" defaultChecked={dup} />Possible duplicates (same name & city)</label>
        </Filters></div>
        <Table head={["Customer", "Phone", "City", "Orders", "Spend", "Last purchase", "Segment", "Churn", "Consent"]}>
          {rows.slice((page - 1) * pageSize, page * pageSize).map((c) => (
            <tr key={c.id}>
              <td><Link className="link" href={`/crm/customers/${c.id}`}>{c.name}</Link><div className="text-[11px] text-ink-500">{c.code}</div></td>
              <td className="text-xs">{c.phone}</td><td className="text-xs">{c.city}</td><td className="num">{c.s?.orders ?? 0}</td><td className="num">{formatINR(c.s?.spend ?? 0, { noDecimals: true })}</td>
              <td className="text-xs">{formatDate(c.s?.lastPurchase)}</td><td>{c.s && <Badge tone="tan">{c.s.segment}</Badge>}</td><td>{c.s && <Badge>{c.s.churn}</Badge>}</td>
              <td className="text-[11px]">{[c.consentSms && "SMS", c.consentWhatsapp && "WA", c.consentEmail && "Email"].filter(Boolean).join(", ") || "None"}</td>
            </tr>
          ))}
        </Table>
        <Pager page={page} pageSize={pageSize} total={rows.length} params={{ q, segment, dup: dup ? "1" : undefined }} />
      </Card>
    </div>
  );
}
