import { notFound } from "next/navigation";
import { guard, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { PrintButton } from "@/components/client/Barcode";
import { formatINR } from "@/lib/money";

export default async function PayslipPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await guard("payroll.view");
  const { id } = await params;
  const p = await db.payslip.findUnique({ where: { id }, include: { run: true, employee: { include: { location: true } } } });
  if (!p) notFound();
  const ids = await allowedLocationIds(user);
  if (ids && !ids.includes(p.employee.locationId)) notFound();
  const org = await db.organization.findFirst();
  const row = (k: string, v: number) => <tr key={k}><td className="py-1">{k}</td><td className="py-1 text-right tabular-nums">{formatINR(v)}</td></tr>;
  const ded = p.pf + p.esi + p.professionalTax + p.tds + p.otherDeductions;
  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <div className="no-print flex justify-end"><PrintButton /></div>
      <div className="card p-6 text-sm">
        <div className="flex justify-between border-b pb-3"><div><div className="text-lg font-bold">{org?.name}</div><div className="text-xs text-ink-500">{org?.address}</div></div><div className="text-right"><div className="font-semibold">Payslip — {p.run.month}</div><div className="text-xs">{p.run.status === "DRAFT" ? "DRAFT (not approved)" : p.run.status}</div></div></div>
        <div className="grid grid-cols-2 gap-2 py-3 text-xs">
          <div>Employee: <b>{p.employee.name}</b> ({p.employee.code})</div><div>Designation: {p.employee.designation}</div>
          <div>Location: {p.employee.location.name}</div><div>PAN: {p.employee.pan ?? "—"}</div>
          <div>Bank A/c: {p.employee.bankAccount ? `••••${p.employee.bankAccount.slice(-4)}` : "—"}</div><div>Paid days: {p.paidDays} / {p.workingDays} (LOP {p.lopDays})</div>
        </div>
        <div className="grid grid-cols-2 gap-6">
          <table className="w-full"><thead><tr><th className="text-left">Earnings</th><th /></tr></thead><tbody>{row("Basic", p.basic)}{row("Allowances", p.allowances)}{row("Overtime", p.overtimePay)}{row("Commission", p.commission)}<tr className="border-t font-semibold"><td>Gross</td><td className="text-right">{formatINR(p.gross)}</td></tr></tbody></table>
          <table className="w-full"><thead><tr><th className="text-left">Deductions</th><th /></tr></thead><tbody>{row("Provident fund", p.pf)}{row("ESI", p.esi)}{row("Professional tax", p.professionalTax)}{row("TDS", p.tds)}{p.otherDeductions ? row("Other", p.otherDeductions) : null}<tr className="border-t font-semibold"><td>Total</td><td className="text-right">{formatINR(ded)}</td></tr></tbody></table>
        </div>
        <div className="mt-4 rounded bg-brand-50 p-3 text-right text-base font-bold dark:bg-brand-950">Net pay {formatINR(p.net)}</div>
        <p className="mt-3 text-[11px] text-ink-500">Computer-generated payslip from demo data. Statutory rates are configurable and must be verified.</p>
      </div>
    </div>
  );
}
