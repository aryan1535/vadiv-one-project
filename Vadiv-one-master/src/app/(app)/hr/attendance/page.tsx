import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { userLocations, sp1 } from "@/server/queries";
import { PageHeader, Card, Table, Badge, Filters } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { istDateKey } from "@/lib/money";
import { attendanceAction } from "../actions";

const time = (d: Date | null) => (d ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }).format(d) : "—");

export default async function AttendancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await guard("hr.view");
  const sp = await searchParams;
  const ids = await allowedLocationIds(user);
  const day = sp1(sp.date) || istDateKey(), loc = sp1(sp.location), month = day.slice(0, 7);
  const isToday = day === istDateKey();
  const empWhere = { status: { not: "EXITED" }, ...(ids ? { locationId: { in: ids } } : {}), ...(loc ? { locationId: loc } : {}) };
  const [emps, locations, monthAtt] = await Promise.all([
    db.employee.findMany({ where: empWhere, include: { location: true, attendance: { where: { date: day } } }, orderBy: [{ locationId: "asc" }, { name: "asc" }] }),
    userLocations(user),
    db.attendance.findMany({ where: { date: { startsWith: month }, employee: empWhere } }),
  ]);
  const sum = (eid: string, f: (a: (typeof monthAtt)[number]) => number) => monthAtt.filter((a) => a.employeeId === eid).reduce((x, a) => x + f(a), 0);
  const edit = can(user, "hr.edit");
  const btn = (eid: string, op: string, label: string, cls = "btn-secondary btn-sm") => (
    <ActionForm action={attendanceAction} inline submitLabel={label} submitClass={cls} hideMessage={false}><input type="hidden" name="employeeId" value={eid} /><input type="hidden" name="op" value={op} /><input type="hidden" name="date" value={day} /></ActionForm>
  );
  return (
    <div className="space-y-4">
      <PageHeader title="Attendance" subtitle={`${day}${isToday ? " (today)" : ""} · month summary for ${month}`} crumbs={[{ label: "HR", href: "/hr" }, { label: "Attendance" }]} />
      <Filters>
        <input className="input w-44" type="date" name="date" defaultValue={day} max={istDateKey()} />
        <select className="input w-48" name="location" defaultValue={loc}><option value="">All locations</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
      </Filters>
      <Card bodyClass="p-0">
        <Table head={["Employee", "Location", "Shift", "Status", "In", "Out", "Late", "OT", `Present (${month})`, "Absent", "Late days", ...(edit ? ["Mark"] : [])]}>
          {emps.map((e) => { const a = e.attendance[0]; return (
            <tr key={e.id}>
              <td>{e.name}<div className="text-[11px] text-ink-500">{e.designation}</div></td><td className="text-xs">{e.location.name}</td><td className="text-xs">{e.shiftStart}–{e.shiftEnd}</td>
              <td>{a ? <Badge>{a.status}</Badge> : <span className="text-xs text-ink-500">—</span>}</td><td className="text-xs">{time(a?.checkIn ?? null)}</td><td className="text-xs">{time(a?.checkOut ?? null)}</td>
              <td className="num">{a?.lateMinutes || ""}</td><td className="num">{a?.overtimeMinutes || ""}</td>
              <td className="num">{sum(e.id, (x) => (x.status === "PRESENT" ? 1 : x.status === "HALF_DAY" ? 0.5 : 0))}</td><td className="num">{sum(e.id, (x) => (x.status === "ABSENT" ? 1 : 0))}</td><td className="num">{sum(e.id, (x) => (x.lateMinutes > 0 ? 1 : 0))}</td>
              {edit && <td><div className="flex flex-wrap gap-1">
                {isToday && !a?.checkIn && btn(e.id, "IN", "Check in", "btn-primary btn-sm")}
                {isToday && a?.checkIn && !a.checkOut && btn(e.id, "OUT", "Check out")}
                {(!isToday || !a?.checkIn) && <>{!isToday && btn(e.id, "PRESENT", "Present")}{btn(e.id, "ABSENT", "Absent")}{btn(e.id, "HALF_DAY", "Half day")}{btn(e.id, "WEEK_OFF", "Week off")}</>}
              </div></td>}
            </tr>); })}
        </Table>
      </Card>
      <p className="text-xs text-ink-500">Check-in/out uses the server clock (IST). Late = more than 10 minutes after shift start; overtime counts from 30 minutes after shift end. Past-day corrections are audit-logged.</p>
    </div>
  );
}
