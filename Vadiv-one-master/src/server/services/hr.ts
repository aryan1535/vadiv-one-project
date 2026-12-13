import type { Tx } from "../db";
import { UserError } from "../errors";
import { audit } from "../audit";
import { postJournal } from "./ledger";
import { calculatePayslip, type PayrollConfig } from "@/lib/payroll";
import { ACC } from "@/lib/constants";
import { istStartOfDay } from "@/lib/money";

function minutesOf(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}
function istMinutes(d: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(d).split(":").map(Number);
  return parts[0] * 60 + parts[1];
}

/** Late minutes and overtime from check-in/out against the shift. Pure. */
export function attendanceMetrics(shiftStart: string, shiftEnd: string, checkIn: Date | null, checkOut: Date | null) {
  const late = checkIn ? Math.max(0, istMinutes(checkIn) - minutesOf(shiftStart) - 10) : 0; // 10 min grace
  const overtime = checkOut ? Math.max(0, istMinutes(checkOut) - minutesOf(shiftEnd)) : 0;
  return { lateMinutes: late, overtimeMinutes: overtime >= 30 ? overtime : 0 };
}

export async function markAttendanceTx(tx: Tx, p: { employeeId: string; date: string; action: "IN" | "OUT" | "PRESENT" | "ABSENT" | "HALF_DAY" | "WEEK_OFF"; at?: Date; userId: string | null }) {
  const emp = await tx.employee.findUniqueOrThrow({ where: { id: p.employeeId } });
  const now = p.at ?? new Date();
  const existing = await tx.attendance.findUnique({ where: { employeeId_date: { employeeId: emp.id, date: p.date } } });
  if (p.action === "IN") {
    if (existing?.checkIn) throw new UserError(`${emp.name} has already checked in`);
    const m = attendanceMetrics(emp.shiftStart, emp.shiftEnd, now, null);
    return tx.attendance.upsert({ where: { employeeId_date: { employeeId: emp.id, date: p.date } }, create: { employeeId: emp.id, date: p.date, checkIn: now, status: "PRESENT", lateMinutes: m.lateMinutes }, update: { checkIn: now, status: "PRESENT", lateMinutes: m.lateMinutes } });
  }
  if (p.action === "OUT") {
    if (!existing?.checkIn) throw new UserError(`${emp.name} has not checked in`);
    if (existing.checkOut) throw new UserError(`${emp.name} has already checked out`);
    const m = attendanceMetrics(emp.shiftStart, emp.shiftEnd, existing.checkIn, now);
    return tx.attendance.update({ where: { id: existing.id }, data: { checkOut: now, overtimeMinutes: m.overtimeMinutes } });
  }
  return tx.attendance.upsert({ where: { employeeId_date: { employeeId: emp.id, date: p.date } }, create: { employeeId: emp.id, date: p.date, status: p.action }, update: { status: p.action } });
}

export function daysBetween(from: string, to: string) {
  return Math.round((istStartOfDay(to).getTime() - istStartOfDay(from).getTime()) / 86400000) + 1;
}

export async function decideLeaveTx(tx: Tx, id: string, approve: boolean, userId: string) {
  const lr = await tx.leaveRequest.findUniqueOrThrow({ where: { id } });
  if (lr.status !== "PENDING") throw new UserError("Leave request already decided");
  await tx.leaveRequest.update({ where: { id }, data: { status: approve ? "APPROVED" : "REJECTED", approvedById: userId } });
  if (approve) {
    for (let i = 0; i < lr.days; i++) {
      const d = new Date(istStartOfDay(lr.fromDate).getTime() + i * 86400000 + 6 * 3600000);
      const key = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
      await tx.attendance.upsert({ where: { employeeId_date: { employeeId: lr.employeeId, date: key } }, create: { employeeId: lr.employeeId, date: key, status: "LEAVE" }, update: { status: "LEAVE" } });
    }
  }
  await audit(tx, userId, approve ? "APPROVE" : "REJECT", "LeaveRequest", id, `${approve ? "Approved" : "Rejected"} leave (${lr.days} days)`);
}

/** Build a DRAFT payroll run for a month from salary, attendance, unpaid leave and own sales. */
export async function generatePayrollTx(tx: Tx, p: { month: string; locationIds: string[] | null; runLocationId: string | null; config: PayrollConfig; userId: string | null }) {
  if (!/^\d{4}-\d{2}$/.test(p.month)) throw new UserError("Month must be YYYY-MM");
  const existing = await tx.payrollRun.findFirst({ where: { month: p.month, locationId: p.runLocationId } });
  if (existing && existing.status !== "DRAFT") throw new UserError("Payroll for this month is already approved");
  if (existing) {
    await tx.payslip.deleteMany({ where: { runId: existing.id } });
    await tx.payrollRun.delete({ where: { id: existing.id } });
  }
  const employees = await tx.employee.findMany({ where: { status: { not: "EXITED" }, ...(p.locationIds ? { locationId: { in: p.locationIds } } : {}) } });
  if (employees.length === 0) throw new UserError("No active employees in scope");
  const from = istStartOfDay(`${p.month}-01`);
  const [y, m] = p.month.split("-").map(Number);
  const to = istStartOfDay(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`);

  const run = await tx.payrollRun.create({ data: { month: p.month, locationId: p.runLocationId, createdById: p.userId } });
  let totalGross = 0, totalNet = 0;
  for (const e of employees) {
    const att = await tx.attendance.findMany({ where: { employeeId: e.id, date: { startsWith: p.month } } });
    const unpaid = await tx.leaveRequest.findMany({ where: { employeeId: e.id, status: "APPROVED", type: "UNPAID", fromDate: { startsWith: p.month } } });
    const lop = att.filter((a) => a.status === "ABSENT").length + att.filter((a) => a.status === "HALF_DAY").length * 0.5 + unpaid.reduce((a, l) => a + l.days, 0);
    const ot = att.reduce((a, r) => a + r.overtimeMinutes, 0);
    let commissionBase = 0;
    if (e.userId && e.commissionPct > 0) {
      const agg = await tx.sale.aggregate({ where: { cashierId: e.userId, createdAt: { gte: from, lt: to } }, _sum: { total: true, taxTotal: true } });
      commissionBase = (agg._sum.total ?? 0) - (agg._sum.taxTotal ?? 0);
    }
    const s = calculatePayslip({ basicSalary: e.basicSalary, allowances: e.allowances, lopDays: Math.floor(lop), overtimeMinutes: ot, commissionBase, commissionPct: e.commissionPct }, p.config);
    await tx.payslip.create({ data: { runId: run.id, employeeId: e.id, workingDays: s.workingDays, paidDays: s.paidDays, lopDays: s.lopDays, basic: s.basic, allowances: s.allowances, overtimePay: s.overtimePay, commission: s.commission, gross: s.gross, pf: s.pf, esi: s.esi, professionalTax: s.professionalTax, tds: s.tds, net: s.net } });
    totalGross += s.gross; totalNet += s.net;
  }
  await tx.payrollRun.update({ where: { id: run.id }, data: { totalGross, totalNet } });
  await audit(tx, p.userId, "CREATE", "PayrollRun", run.id, `Generated payroll ${p.month} for ${employees.length} employees`);
  return run;
}

/** Approve: books salary expense per location (Dr expense / Cr payable & statutory). */
export async function approvePayrollTx(tx: Tx, runId: string, userId: string) {
  const run = await tx.payrollRun.findUniqueOrThrow({ where: { id: runId }, include: { payslips: { include: { employee: true } } } });
  if (run.status !== "DRAFT") throw new UserError("Only draft payroll can be approved");
  if (run.createdById === userId) {
    const self = await tx.user.findUnique({ where: { id: userId }, include: { role: true } });
    if (self?.role.name !== "Super Admin") throw new UserError("Maker-checker: payroll must be approved by a different user");
  }
  const byLoc = new Map<string, { gross: number; net: number; stat: number }>();
  for (const s of run.payslips) {
    const g = byLoc.get(s.employee.locationId) ?? { gross: 0, net: 0, stat: 0 };
    g.gross += s.gross; g.net += s.net; g.stat += s.pf + s.esi + s.professionalTax + s.tds + s.otherDeductions;
    byLoc.set(s.employee.locationId, g);
  }
  const date = new Date(istStartOfDay(`${run.month}-01`).getTime() + 27 * 86400000);
  for (const [locationId, g] of byLoc) {
    if (g.gross === 0) continue;
    await postJournal(tx, { date: date > new Date() ? new Date() : date, memo: `Payroll ${run.month}`, refType: "PayrollRun", refId: run.id, locationId, userId, lines: [{ code: ACC.SALARY_EXPENSE, debit: g.gross }, { code: ACC.SALARY_PAYABLE, credit: g.net }, { code: ACC.STATUTORY_PAYABLE, credit: g.stat }] });
  }
  await tx.payrollRun.update({ where: { id: runId }, data: { status: "APPROVED", approvedById: userId, approvedAt: new Date() } });
  await audit(tx, userId, "APPROVE", "PayrollRun", runId, `Approved payroll ${run.month}`);
}

export async function markPayrollPaidTx(tx: Tx, runId: string, userId: string) {
  const run = await tx.payrollRun.findUniqueOrThrow({ where: { id: runId }, include: { payslips: { include: { employee: true } } } });
  if (run.status !== "APPROVED") throw new UserError("Payroll must be approved first");
  const byLoc = new Map<string, number>();
  for (const s of run.payslips) byLoc.set(s.employee.locationId, (byLoc.get(s.employee.locationId) ?? 0) + s.net);
  for (const [locationId, net] of byLoc) if (net > 0) await postJournal(tx, { memo: `Salary payout ${run.month}`, refType: "PayrollRun", refId: run.id, locationId, userId, lines: [{ code: ACC.SALARY_PAYABLE, debit: net }, { code: ACC.BANK, credit: net }] });
  await tx.payrollRun.update({ where: { id: runId }, data: { status: "PAID", paidAt: new Date() } });
  await audit(tx, userId, "PAY", "PayrollRun", runId, `Marked payroll ${run.month} paid`);
}
