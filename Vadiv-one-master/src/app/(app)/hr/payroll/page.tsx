import Link from "next/link";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { userLocations } from "@/server/queries";
import { PageHeader, Card, Table, Badge, Field, Notice } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR, formatDate, istDateKey, addDays, istStartOfDay } from "@/lib/money";
import { generatePayrollAction } from "../actions";

export default async function PayrollPage() {
  const user = await guard("payroll.view");
  const ids = await allowedLocationIds(user);
  const runs = await db.payrollRun.findMany({ where: ids ? { locationId: { in: ids } } : {}, include: { _count: { select: { payslips: true } } }, orderBy: { month: "desc" } });
  const locs = await userLocations(user);
  const locName = new Map(locs.map((l) => [l.id, l.name]));
  const lastMonth = istDateKey(addDays(istStartOfDay(`${istDateKey().slice(0, 7)}-01`), -1)).slice(0, 7);
  return (
    <div className="space-y-4">
      <PageHeader title="Payroll" subtitle="Generate → approve (different user) → mark paid. Approval books salary expense; payout books the bank payment." crumbs={[{ label: "HR", href: "/hr" }, { label: "Payroll" }]} />
      <Notice tone="warn">Statutory rates (PF, ESI, professional tax) come from Settings and are demo defaults. Confirm them with your payroll consultant / CA before paying real salaries. TDS is zero until tax declarations are captured.</Notice>
      {can(user, "payroll.create") && <Card title="Generate payroll"><ActionForm action={generatePayrollAction} inline submitLabel="Generate draft">
        <Field label="Month"><input className="input w-36" name="month" defaultValue={lastMonth} pattern="\d{4}-\d{2}" /></Field>
        <Field label="Scope"><select className="input w-56" name="locationId">{!ids && <option value="">All locations</option>}{locs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
        <label className="flex items-center gap-2 pb-2 text-xs"><input type="checkbox" name="allowCurrent" /> allow current month (preview)</label>
      </ActionForm><p className="mt-2 text-xs text-ink-500">Re-generating a draft replaces it. Approved runs are locked.</p></Card>}
      <Card bodyClass="p-0">
        <Table head={["Month", "Scope", "Employees", "Gross", "Net pay", "Status", "Created", "Approved", "Paid"]}>
          {runs.map((r) => <tr key={r.id}><td><Link className="link" href={`/hr/payroll/${r.id}`}>{r.month}</Link></td><td className="text-xs">{r.locationId ? locName.get(r.locationId) : "All locations"}</td><td className="num">{r._count.payslips}</td><td className="num">{formatINR(r.totalGross)}</td><td className="num">{formatINR(r.totalNet)}</td><td><Badge>{r.status}</Badge></td><td className="text-xs">{formatDate(r.createdAt)}</td><td className="text-xs">{r.approvedAt ? formatDate(r.approvedAt) : "—"}</td><td className="text-xs">{r.paidAt ? formatDate(r.paidAt) : "—"}</td></tr>)}
        </Table>
      </Card>
    </div>
  );
}
