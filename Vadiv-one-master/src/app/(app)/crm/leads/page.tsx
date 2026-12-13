import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Stat, Badge, Field } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR, formatDate } from "@/lib/money";
import { LEAD_STAGES, LEAD_SOURCES, LEAD_TYPES } from "@/lib/constants";
import { saveLeadAction, moveLeadAction } from "../actions";

export default async function Leads({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const user = await guard("crm.view");
  const { open } = await searchParams;
  const [leads, users] = await Promise.all([db.lead.findMany({ include: { activities: { orderBy: { createdAt: "desc" }, take: 3 } }, orderBy: { updatedAt: "desc" } }), db.user.findMany({ where: { active: true }, select: { id: true, name: true } })]);
  const now = new Date();
  const openLeads = leads.filter((l) => !["CONVERTED", "LOST"].includes(l.stage));
  const overdue = openLeads.filter((l) => l.nextFollowUp && l.nextFollowUp < now);
  const closed = leads.filter((l) => ["CONVERTED", "LOST"].includes(l.stage));
  return (
    <div className="space-y-4">
      <PageHeader title="Lead pipeline" subtitle="Franchise, distributor, wholesale and retail enquiries" crumbs={[{ label: "CRM", href: "/crm" }, { label: "Leads" }]} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Open leads" value={openLeads.length} /><Stat label="Pipeline value" value={formatINR(openLeads.reduce((a, l) => a + l.expectedValue, 0), { compact: true })} />
        <Stat label="Overdue follow-ups" value={overdue.length} tone={overdue.length ? "bad" : "good"} /><Stat label="Win rate" value={closed.length ? `${((closed.filter((l) => l.stage === "CONVERTED").length / closed.length) * 100).toFixed(0)}%` : "—"} />
      </div>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {Object.entries(LEAD_STAGES).map(([stage, label]) => {
          const col = leads.filter((l) => l.stage === stage);
          return (
            <div key={stage} className="w-72 shrink-0">
              <div className="mb-2 flex items-center justify-between px-1 text-xs font-semibold uppercase text-ink-500"><span>{label}</span><span>{col.length} · {formatINR(col.reduce((a, l) => a + l.expectedValue, 0), { compact: true })}</span></div>
              <div className="space-y-2">
                {col.map((l) => (
                  <details key={l.id} open={open === l.id} className="card p-3 text-sm">
                    <summary className="cursor-pointer list-none">
                      <div className="font-medium">{l.name}</div><div className="text-xs text-ink-500">{l.company} · {l.city}</div>
                      <div className="mt-1 flex flex-wrap gap-1"><Badge tone="blue">{l.type}</Badge><Badge tone="gray">{l.source.replace(/_/g, " ")}</Badge>{l.nextFollowUp && l.nextFollowUp < now && !["CONVERTED", "LOST"].includes(l.stage) && <Badge tone="red">Overdue</Badge>}</div>
                      <div className="mt-1 text-xs">{formatINR(l.expectedValue, { compact: true })} · follow-up {formatDate(l.nextFollowUp)}</div>
                    </summary>
                    <div className="mt-2 space-y-1 border-t pt-2 text-xs dark:border-stone-800">
                      <div>{l.phone} {l.email}</div><div className="text-ink-500">{l.requirement}</div>
                      {l.activities.map((a) => <div key={a.id} className="text-ink-500">• {formatDate(a.createdAt)}: {a.note}</div>)}
                      {l.convertedRef && <div className="text-brand-700">Converted → {l.convertedRef.split(":")[0]}</div>}
                      {can(user, "crm.edit") && (
                        <ActionForm action={moveLeadAction} submitLabel="Update" submitClass="btn-primary btn-sm">
                          <input type="hidden" name="id" value={l.id} />
                          <select className="input py-1" name="stage" defaultValue={l.stage}>{Object.entries(LEAD_STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                          <input className="input py-1" name="note" placeholder="Note / lost reason" />
                          <input className="input py-1" type="date" name="nextFollowUp" />
                        </ActionForm>
                      )}
                    </div>
                  </details>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {can(user, "crm.create") && <Card title="New lead">
        <ActionForm action={saveLeadAction} submitLabel="Create lead" resetOnSuccess>
          <div className="grid gap-3 md:grid-cols-4">
            <Field label="Contact name *"><input className="input" name="name" required /></Field><Field label="Company"><input className="input" name="company" /></Field>
            <Field label="Phone"><input className="input" name="phone" /></Field><Field label="Email"><input className="input" name="email" type="email" /></Field>
            <Field label="City"><input className="input" name="city" /></Field>
            <Field label="Source"><select className="input" name="source">{LEAD_SOURCES.map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Type"><select className="input" name="type">{LEAD_TYPES.map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Expected value (₹)"><input className="input" name="expectedValue" inputMode="decimal" /></Field>
            <Field label="Assigned to"><select className="input" name="assignedToId" defaultValue={user.id}>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
            <Field label="Next follow-up"><input className="input" type="date" name="nextFollowUp" /></Field>
            <Field label="Requirement" className="md:col-span-2"><input className="input" name="requirement" /></Field>
          </div>
        </ActionForm>
      </Card>}
    </div>
  );
}
