"use server";
import { redirect } from "next/navigation";
import { db, inTx } from "@/server/db";
import { requirePermission, assertLocationAccess, allowedLocationIds, can } from "@/server/auth";
import { run, str, optStr, int, date, type ActionState } from "@/server/action";
import { UserError } from "@/server/errors";
import { audit } from "@/server/audit";
import { getNumberSetting } from "@/server/settings";
import { markAttendanceTx, decideLeaveTx, daysBetween, generatePayrollTx, approvePayrollTx, markPayrollPaidTx } from "@/server/services/hr";
import { rupeesToPaise, istDateKey } from "@/lib/money";
import { LEAVE_TYPES } from "@/lib/constants";

async function employeeInScope(user: Awaited<ReturnType<typeof requirePermission>>, id: string) {
  const e = await db.employee.findUniqueOrThrow({ where: { id } });
  await assertLocationAccess(user, e.locationId);
  return e;
}

export async function saveEmployeeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let newId = "";
  const r = await run(async () => {
    const id = str(fd, "id");
    const user = await requirePermission(id ? "hr.edit" : "hr.create");
    const locationId = str(fd, "locationId");
    await assertLocationAccess(user, locationId);
    const base = {
      name: str(fd, "name"), phone: optStr(fd, "phone"), email: optStr(fd, "email"), address: optStr(fd, "address"), emergencyContact: optStr(fd, "emergencyContact"),
      designation: str(fd, "designation"), department: str(fd, "department"), locationId, joiningDate: date(fd, "joiningDate") ?? new Date(), exitDate: date(fd, "exitDate"),
      employmentType: str(fd, "employmentType") || "FULL_TIME", shiftStart: str(fd, "shiftStart") || "10:00", shiftEnd: str(fd, "shiftEnd") || "20:00", status: str(fd, "status") || "ACTIVE",
      userId: optStr(fd, "userId"),
    };
    if (!base.name || !base.designation || !base.department) throw new UserError("Name, designation and department are required");
    if (!/^\d{2}:\d{2}$/.test(base.shiftStart) || !/^\d{2}:\d{2}$/.test(base.shiftEnd)) throw new UserError("Shift times must be HH:MM");
    // Salary and bank fields are only accepted from users who may see payroll data.
    const pay = can(user, "payroll.edit") || can(user, "payroll.create")
      ? { basicSalary: rupeesToPaise(str(fd, "basicSalary")), allowances: rupeesToPaise(str(fd, "allowances")), commissionPct: int(fd, "commissionPct"), bankAccount: optStr(fd, "bankAccount"), ifsc: optStr(fd, "ifsc")?.toUpperCase() ?? null, pan: optStr(fd, "pan")?.toUpperCase() ?? null }
      : null;
    if (pay?.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pay.pan)) throw new UserError("PAN format looks wrong");
    if (id) {
      await employeeInScope(user, id);
      await db.employee.update({ where: { id }, data: { ...base, ...(pay ?? {}) } });
      await audit(db, user.id, "UPDATE", "Employee", id, `Updated ${base.name}${pay ? " (incl. pay)" : ""}`);
      return "Saved";
    }
    const e = await inTx(async (tx) => {
      const c = await tx.counter.upsert({ where: { key: "EMP" }, create: { key: "EMP", value: 1 }, update: { value: { increment: 1 } } });
      const count = await tx.employee.count();
      const code = `EMP-${String(Math.max(c.value, count + 1)).padStart(4, "0")}`;
      return tx.employee.create({ data: { ...base, code, basicSalary: pay?.basicSalary ?? 0, allowances: pay?.allowances ?? 0, commissionPct: pay?.commissionPct ?? 0, bankAccount: pay?.bankAccount, ifsc: pay?.ifsc, pan: pay?.pan } });
    });
    await audit(db, user.id, "CREATE", "Employee", e.id, `Added employee ${e.code} ${e.name}`);
    newId = e.id;
  }, "/hr");
  if (r?.ok && newId) redirect(`/hr/employees/${newId}`);
  return r;
}

export async function attendanceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("hr.edit");
    const e = await employeeInScope(user, str(fd, "employeeId"));
    const action = str(fd, "op") as "IN" | "OUT" | "PRESENT" | "ABSENT" | "HALF_DAY" | "WEEK_OFF";
    if (!["IN", "OUT", "PRESENT", "ABSENT", "HALF_DAY", "WEEK_OFF"].includes(action)) throw new UserError("Unknown attendance action");
    const day = str(fd, "date") || istDateKey();
    if (day > istDateKey()) throw new UserError("Cannot mark attendance for a future date");
    if ((action === "IN" || action === "OUT") && day !== istDateKey()) throw new UserError("Check-in/out is for today only; mark past days as present/absent");
    await inTx((tx) => markAttendanceTx(tx, { employeeId: e.id, date: day, action, userId: user.id }));
    if (day !== istDateKey()) await audit(db, user.id, "UPDATE", "Attendance", e.id, `Marked ${action} for ${day}`);
    return `${e.name}: ${action === "IN" ? "checked in" : action === "OUT" ? "checked out" : action.toLowerCase().replace("_", " ")}`;
  }, "/hr");
}

export async function applyLeaveAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("hr.create");
    const e = await employeeInScope(user, str(fd, "employeeId"));
    const type = str(fd, "type"), fromDate = str(fd, "fromDate"), toDate = str(fd, "toDate") || fromDate;
    if (!LEAVE_TYPES.includes(type)) throw new UserError("Choose a leave type");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || toDate < fromDate) throw new UserError("Check the leave dates");
    const days = daysBetween(fromDate, toDate);
    if (days > 30) throw new UserError("A single request can be at most 30 days");
    const overlap = await db.leaveRequest.findFirst({ where: { employeeId: e.id, status: { not: "REJECTED" }, fromDate: { lte: toDate }, toDate: { gte: fromDate } } });
    if (overlap) throw new UserError("Overlaps an existing leave request");
    await db.leaveRequest.create({ data: { employeeId: e.id, type, fromDate, toDate, days, reason: optStr(fd, "reason") } });
    return `Leave requested for ${e.name} (${days} day${days > 1 ? "s" : ""})`;
  }, "/hr");
}

export async function decideLeaveAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("hr.approve");
    const lr = await db.leaveRequest.findUniqueOrThrow({ where: { id: str(fd, "id") }, include: { employee: true } });
    await assertLocationAccess(user, lr.employee.locationId);
    if (lr.employee.userId === user.id) throw new UserError("You cannot approve your own leave");
    await inTx((tx) => decideLeaveTx(tx, lr.id, str(fd, "decision") === "APPROVE", user.id));
    return "Done";
  }, "/hr");
}

async function payrollConfig() {
  return {
    workingDays: await getNumberSetting("payroll.workingDays"), pfPercent: await getNumberSetting("payroll.pfPercent"), pfWageCap: await getNumberSetting("payroll.pfWageCap"),
    esiPercent: await getNumberSetting("payroll.esiPercent"), esiGrossLimit: await getNumberSetting("payroll.esiGrossLimit"), professionalTax: await getNumberSetting("payroll.professionalTax"),
    overtimeRatePerHour: await getNumberSetting("payroll.overtimeRatePerHour"),
  };
}

export async function generatePayrollAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const r = await run(async () => {
    const user = await requirePermission("payroll.create");
    const month = str(fd, "month");
    if (month >= istDateKey().slice(0, 7) && !str(fd, "allowCurrent")) throw new UserError("Payroll is generated after the month ends (tick the box to preview the current month)");
    const runLocationId = optStr(fd, "locationId");
    if (runLocationId) await assertLocationAccess(user, runLocationId);
    const scope = await allowedLocationIds(user);
    if (!runLocationId && scope) throw new UserError("Choose your location");
    const config = await payrollConfig();
    const pr = await inTx((tx) => generatePayrollTx(tx, { month, locationIds: runLocationId ? [runLocationId] : null, runLocationId, config, userId: user.id }), 60000);
    id = pr.id;
  }, "/hr/payroll");
  if (r?.ok) redirect(`/hr/payroll/${id}`);
  return r;
}

export async function payrollStepAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const step = str(fd, "step"), id = str(fd, "id");
    const pr = await db.payrollRun.findUniqueOrThrow({ where: { id } });
    if (step === "APPROVE") { const user = await requirePermission("payroll.approve"); if (pr.locationId) await assertLocationAccess(user, pr.locationId); await inTx((tx) => approvePayrollTx(tx, id, user.id)); return "Payroll approved and salary expense booked"; }
    if (step === "PAY") { const user = await requirePermission("payroll.approve"); await inTx((tx) => markPayrollPaidTx(tx, id, user.id)); return "Marked paid (bank payout recorded)"; }
    throw new UserError("Unknown step");
  }, "/hr/payroll");
}
