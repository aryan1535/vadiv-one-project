import Link from "next/link";
import { notFound } from "next/navigation";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { userLocations } from "@/server/queries";
import { PageHeader, Card, Table, Badge, Stat } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR, formatDate, istDateKey, addDays } from "@/lib/money";
import { EmployeeFields } from "../../EmployeeFields";
import { saveEmployeeAction } from "../../actions";

const time = (d: Date | null) => (d ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }).format(d) : "—");

export default async function EmployeeDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await guard("hr.view");
  const { id } = await params;
  const e = await db.employee.findUnique({ where: { id }, include: { location: true, user: { select: { email: true } }, leaves: { orderBy: { createdAt: "desc" }, take: 10 }, attendance: { where: { date: { gte: istDateKey(addDays(new Date(), -30)) } }, orderBy: { date: "desc" } } } });
  if (!e) notFound();
  const ids = await allowedLocationIds(user);
  if (ids && !ids.includes(e.locationId)) notFound();
  const showPay = can(user, "payroll.view");
  const payslips = showPay ? await db.payslip.findMany({ where: { employeeId: id }, include: { run: true }, orderBy: { run: { month: "desc" } }, take: 6 }) : [];
  const sales30 = e.userId ? await db.sale.aggregate({ where: { cashierId: e.userId, createdAt: { gte: addDays(new Date(), -30) } }, _sum: { total: true }, _count: true }) : null;
  const present = e.attendance.filter((a) => a.status === "PRESENT").length, late = e.attendance.filter((a) => a.lateMinutes > 0).length;
  const [locations, users] = await Promise.all([userLocations(user), db.user.findMany({ where: { OR: [{ employee: null }, { id: e.userId ?? "" }], active: true }, select: { id: true, name: true, email: true } })]);
  return (
    <div className="space-y-4">
      <PageHeader title={e.name} subtitle={`${e.code} · ${e.designation} · ${e.location.name}`} crumbs={[{ label: "HR", href: "/hr" }, { label: e.name }]} actions={<Badge>{e.status}</Badge>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Present (30 days)" value={present} hint={`${late} late arrivals`} />
        <Stat label="Overtime (30 days)" value={`${Math.round(e.attendance.reduce((a, x) => a + x.overtimeMinutes, 0) / 60)} h`} />
        <Stat label="Own sales (30 days)" value={sales30 ? formatINR(sales30._sum.total ?? 0, { compact: true }) : "—"} hint={sales30 ? `${sales30._count} bills` : "no login linked"} />
        <Stat label="Leave taken (approved)" value={e.leaves.filter((l) => l.status === "APPROVED").reduce((a, l) => a + l.days, 0)} hint="last 10 requests" />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Attendance (30 days)" bodyClass="p-0 max-h-80 overflow-auto"><Table head={["Date", "Status", "In", "Out", "Late", "OT"]}>{e.attendance.map((a) => <tr key={a.id}><td className="text-xs">{a.date}</td><td><Badge>{a.status}</Badge></td><td className="text-xs">{time(a.checkIn)}</td><td className="text-xs">{time(a.checkOut)}</td><td className="num">{a.lateMinutes || ""}</td><td className="num">{a.overtimeMinutes || ""}</td></tr>)}</Table></Card>
        <Card title="Leave" bodyClass="p-0"><Table head={["Type", "From", "To", "Days", "Status"]}>{e.leaves.map((l) => <tr key={l.id}><td>{l.type}</td><td className="text-xs">{l.fromDate}</td><td className="text-xs">{l.toDate}</td><td className="num">{l.days}</td><td><Badge>{l.status}</Badge></td></tr>)}</Table></Card>
        {showPay && <Card title="Payslips" bodyClass="p-0"><Table head={["Month", "Gross", "Net", ""]}>{payslips.map((p) => <tr key={p.id}><td>{p.run.month}</td><td className="num">{formatINR(p.gross)}</td><td className="num">{formatINR(p.net)}</td><td><Link className="link text-xs" href={`/hr/payslips/${p.id}`}>View</Link></td></tr>)}</Table></Card>}
      </div>
      {can(user, "hr.edit") ? (
        <Card title="Employee details"><ActionForm action={saveEmployeeAction} submitLabel="Save"><input type="hidden" name="id" value={e.id} /><EmployeeFields e={e} locations={locations} users={users} showPay={showPay && can(user, "payroll.edit")} /></ActionForm></Card>
      ) : (
        <Card title="Details"><p className="text-sm">{e.phone} · {e.email} · joined {formatDate(e.joiningDate)}</p></Card>
      )}
    </div>
  );
}
