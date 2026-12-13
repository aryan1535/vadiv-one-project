import Link from "next/link";
import { notFound } from "next/navigation";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { PrintButton } from "@/components/client/Barcode";
import { formatINR } from "@/lib/money";
import { payrollStepAction } from "../../actions";

export default async function PayrollRunPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await guard("payroll.view");
  const { id } = await params;
  const r = await db.payrollRun.findUnique({ where: { id }, include: { payslips: { include: { employee: { include: { location: true } } }, orderBy: { employee: { code: "asc" } } } } });
  if (!r) notFound();
  const ids = await allowedLocationIds(user);
  if (ids && (!r.locationId || !ids.includes(r.locationId))) notFound();
  const [creator, approver] = await Promise.all([r.createdById ? db.user.findUnique({ where: { id: r.createdById } }) : null, r.approvedById ? db.user.findUnique({ where: { id: r.approvedById } }) : null]);
  const t = (k: "basic" | "allowances" | "overtimePay" | "commission" | "gross" | "pf" | "esi" | "professionalTax" | "tds" | "net") => r.payslips.reduce((a, p) => a + p[k], 0);
  return (
    <div className="space-y-4">
      <PageHeader title={`Payroll ${r.month}`} subtitle={`Prepared by ${creator?.name ?? "system"}${approver ? ` · approved by ${approver.name}` : ""}`} crumbs={[{ label: "Payroll", href: "/hr/payroll" }, { label: r.month }]}
        actions={<><Badge>{r.status}</Badge><PrintButton />
          {r.status === "DRAFT" && can(user, "payroll.approve") && <ActionForm action={payrollStepAction} inline submitLabel="Approve payroll" confirm="Approve and book salary expense? Approved payroll cannot be regenerated."><input type="hidden" name="id" value={r.id} /><input type="hidden" name="step" value="APPROVE" /></ActionForm>}
          {r.status === "APPROVED" && can(user, "payroll.approve") && <ActionForm action={payrollStepAction} inline submitLabel="Mark paid" confirm="Record that net salaries were paid from the bank?"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="step" value="PAY" /></ActionForm>}</>} />
      <Card bodyClass="p-0">
        <Table head={["Employee", "Location", "Paid / working days", "LOP", "Basic", "Allow.", "OT", "Commission", "Gross", "PF", "ESI", "PT", "TDS", "Net", ""]}>
          {r.payslips.map((p) => <tr key={p.id}><td>{p.employee.name}<div className="text-[11px] text-ink-500">{p.employee.code}</div></td><td className="text-xs">{p.employee.location.name}</td><td className="num">{p.paidDays} / {p.workingDays}</td><td className="num">{p.lopDays || ""}</td>
            {[p.basic, p.allowances, p.overtimePay, p.commission, p.gross, p.pf, p.esi, p.professionalTax, p.tds].map((v, i) => <td key={i} className="num">{formatINR(v, { noDecimals: true })}</td>)}<td className="num font-semibold">{formatINR(p.net, { noDecimals: true })}</td><td><Link className="link text-xs" href={`/hr/payslips/${p.id}`}>Slip</Link></td></tr>)}
          <tr className="font-semibold"><td colSpan={4}>Total</td>{(["basic", "allowances", "overtimePay", "commission", "gross", "pf", "esi", "professionalTax", "tds", "net"] as const).map((k) => <td key={k} className="num">{formatINR(t(k), { noDecimals: true })}</td>)}<td /></tr>
        </Table>
      </Card>
    </div>
  );
}
