import Link from "next/link";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { userLocations, sp1 } from "@/server/queries";
import { PageHeader, Card, Table, Badge, Filters, Stat } from "@/components/ui";
import { formatDate, istDateKey } from "@/lib/money";

export default async function Employees({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await guard("hr.view");
  const sp = await searchParams;
  const ids = await allowedLocationIds(user);
  const loc = sp1(sp.location), status = sp1(sp.status) || "ACTIVE", q = sp1(sp.q);
  const where = { ...(ids ? { locationId: { in: ids } } : {}), ...(loc ? { locationId: loc } : {}), ...(status !== "ALL" ? { status } : {}), ...(q ? { OR: [{ name: { contains: q } }, { code: { contains: q } }, { designation: { contains: q } }] } : {}) };
  const [emps, locations, today, pendingLeave] = await Promise.all([
    db.employee.findMany({ where, include: { location: true }, orderBy: { code: "asc" } }),
    userLocations(user),
    db.attendance.findMany({ where: { date: istDateKey(), employee: ids ? { locationId: { in: ids } } : {} } }),
    db.leaveRequest.count({ where: { status: "PENDING", employee: ids ? { locationId: { in: ids } } : {} } }),
  ]);
  const att = new Map(today.map((a) => [a.employeeId, a]));
  return (
    <div className="space-y-4">
      <PageHeader title="Employees" subtitle="Staff records, today's attendance and leave" crumbs={[{ label: "HR" }]} actions={can(user, "hr.create") && <Link className="btn-primary" href="/hr/employees/new">Add employee</Link>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Active employees" value={emps.filter((e) => e.status === "ACTIVE").length} />
        <Stat label="Present today" value={today.filter((a) => a.status === "PRESENT").length} href="/hr/attendance" />
        <Stat label="Late today" value={today.filter((a) => a.lateMinutes > 0).length} tone="warn" />
        <Stat label="Leave requests pending" value={pendingLeave} href="/hr/leave" />
      </div>
      <Filters>
        <input className="input w-52" name="q" defaultValue={q} placeholder="Name, code, designation" />
        <select className="input w-48" name="location" defaultValue={loc}><option value="">All locations</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        <select className="input w-36" name="status" defaultValue={status}><option value="ALL">All statuses</option><option>ACTIVE</option><option>ON_LEAVE</option><option>EXITED</option></select>
      </Filters>
      <Card bodyClass="p-0">
        <Table head={["Code", "Name", "Designation", "Department", "Location", "Shift", "Joined", "Today", "Status"]}>
          {emps.map((e) => { const a = att.get(e.id); return (
            <tr key={e.id}><td className="font-mono text-xs">{e.code}</td><td><Link className="link" href={`/hr/employees/${e.id}`}>{e.name}</Link></td><td className="text-xs">{e.designation}</td><td className="text-xs">{e.department}</td><td className="text-xs">{e.location.name}</td><td className="text-xs">{e.shiftStart}–{e.shiftEnd}</td><td className="text-xs">{formatDate(e.joiningDate)}</td>
              <td>{a ? <Badge tone={a.status === "PRESENT" ? (a.lateMinutes ? "amber" : "green") : "gray"}>{a.status}{a.lateMinutes ? ` +${a.lateMinutes}m` : ""}</Badge> : <span className="text-xs text-ink-500">not marked</span>}</td><td><Badge>{e.status}</Badge></td></tr>); })}
        </Table>
      </Card>
    </div>
  );
}
