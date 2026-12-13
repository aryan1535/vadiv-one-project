import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge, Field } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { istDateKey } from "@/lib/money";
import { LEAVE_TYPES } from "@/lib/constants";
import { applyLeaveAction, decideLeaveAction } from "../actions";

export default async function LeavePage() {
  const user = await guard("hr.view");
  const ids = await allowedLocationIds(user);
  const scope = ids ? { employee: { locationId: { in: ids } } } : {};
  const [pending, history, emps] = await Promise.all([
    db.leaveRequest.findMany({ where: { status: "PENDING", ...scope }, include: { employee: { include: { location: true } } }, orderBy: { fromDate: "asc" } }),
    db.leaveRequest.findMany({ where: { status: { not: "PENDING" }, ...scope }, include: { employee: true }, orderBy: { createdAt: "desc" }, take: 40 }),
    db.employee.findMany({ where: { status: { not: "EXITED" }, ...(ids ? { locationId: { in: ids } } : {}) }, orderBy: { name: "asc" } }),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader title="Leave" subtitle="Requests, approvals and history. Approved leave is written into attendance; unpaid leave reduces payroll." crumbs={[{ label: "HR", href: "/hr" }, { label: "Leave" }]} />
      {can(user, "hr.create") && <Card title="Apply for leave"><ActionForm action={applyLeaveAction} inline submitLabel="Submit request" resetOnSuccess>
        <Field label="Employee"><select className="input w-56" name="employeeId">{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
        <Field label="Type"><select className="input w-32" name="type">{LEAVE_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="From"><input className="input w-40" type="date" name="fromDate" defaultValue={istDateKey()} required /></Field>
        <Field label="To"><input className="input w-40" type="date" name="toDate" /></Field>
        <Field label="Reason"><input className="input w-64" name="reason" /></Field>
      </ActionForm></Card>}
      <Card title={`Pending approval (${pending.length})`} bodyClass="p-0">
        <Table head={["Employee", "Location", "Type", "From", "To", "Days", "Reason", ""]}>
          {pending.map((l) => <tr key={l.id}><td>{l.employee.name}</td><td className="text-xs">{l.employee.location.name}</td><td>{l.type}</td><td className="text-xs">{l.fromDate}</td><td className="text-xs">{l.toDate}</td><td className="num">{l.days}</td><td className="text-xs">{l.reason}</td>
            <td>{can(user, "hr.approve") && <div className="flex gap-1">
              <ActionForm action={decideLeaveAction} inline submitLabel="Approve" submitClass="btn-primary btn-sm"><input type="hidden" name="id" value={l.id} /><input type="hidden" name="decision" value="APPROVE" /></ActionForm>
              <ActionForm action={decideLeaveAction} inline submitLabel="Reject" submitClass="btn-secondary btn-sm"><input type="hidden" name="id" value={l.id} /><input type="hidden" name="decision" value="REJECT" /></ActionForm></div>}</td></tr>)}
        </Table>
      </Card>
      <Card title="History" bodyClass="p-0"><Table head={["Employee", "Type", "From", "To", "Days", "Status"]}>{history.map((l) => <tr key={l.id}><td>{l.employee.name}</td><td>{l.type}</td><td className="text-xs">{l.fromDate}</td><td className="text-xs">{l.toDate}</td><td className="num">{l.days}</td><td><Badge>{l.status}</Badge></td></tr>)}</Table></Card>
    </div>
  );
}
