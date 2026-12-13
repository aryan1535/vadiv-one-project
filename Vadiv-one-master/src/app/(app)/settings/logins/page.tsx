import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { sp1, pageParams } from "@/server/queries";
import { PageHeader, Card, Table, Badge, Filters, Pager } from "@/components/ui";
import { formatDate } from "@/lib/money";

export default async function Logins({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await guard("settings.view");
  const sp = await searchParams;
  const q = sp1(sp.q), failed = sp1(sp.failed);
  const { page, skip, take } = pageParams(sp, 50);
  const where = { ...(q ? { email: { contains: q.toLowerCase() } } : {}), ...(failed ? { success: false } : {}) };
  const [rows, total] = await Promise.all([db.loginEvent.findMany({ where, orderBy: { createdAt: "desc" }, skip, take }), db.loginEvent.count({ where })]);
  return (
    <div className="space-y-4">
      <PageHeader title="Login history" subtitle="All sign-in attempts. Accounts lock for 15 minutes after 5 failures." crumbs={[{ label: "Settings", href: "/settings" }, { label: "Logins" }]} />
      <Filters><input className="input w-56" name="q" defaultValue={q} placeholder="Email" /><label className="flex items-center gap-1 text-sm"><input type="checkbox" name="failed" value="1" defaultChecked={!!failed} /> failures only</label></Filters>
      <Card bodyClass="p-0">
        <Table head={["Time", "Email", "Result", "Reason", "IP"]}>{rows.map((r) => <tr key={r.id}><td className="text-xs">{formatDate(r.createdAt, true)}</td><td className="text-xs">{r.email}</td><td>{r.success ? <Badge tone="green">OK</Badge> : <Badge tone="red">FAILED</Badge>}</td><td className="text-xs">{r.reason}</td><td className="font-mono text-xs">{r.ip}</td></tr>)}</Table>
        <Pager page={page} pageSize={take} total={total} params={{ q, failed }} />
      </Card>
    </div>
  );
}
