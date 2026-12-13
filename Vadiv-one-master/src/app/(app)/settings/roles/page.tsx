import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { sp1 } from "@/server/queries";
import { PageHeader, Card, Field, Badge } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { MODULES, ACTIONS, hasPermission } from "@/lib/permissions";
import { saveRoleAction } from "../actions";

export default async function Roles({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await guard("settings.view");
  const sp = await searchParams;
  const roles = await db.role.findMany({ include: { _count: { select: { users: true } } }, orderBy: { name: "asc" } });
  const sel = roles.find((r) => r.id === sp1(sp.role));
  const isNew = sp1(sp.role) === "new";
  const perms = sel ? (JSON.parse(sel.permissions) as string[]) : [];
  const locked = !!sel && perms.includes("*");
  const edit = can(me, "settings.manage") && !locked;
  return (
    <div className="space-y-4">
      <PageHeader title="Roles & permissions" subtitle="Permissions are enforced on the server for every page and action" crumbs={[{ label: "Settings", href: "/settings" }, { label: "Roles" }]} actions={can(me, "settings.manage") && <a className="btn-primary" href="?role=new">New custom role</a>} />
      <div className="grid gap-4 xl:grid-cols-4">
        <Card title="Roles" bodyClass="p-0"><ul className="divide-y text-sm dark:divide-stone-800">{roles.map((r) => <li key={r.id}><a className={`flex justify-between px-4 py-2 hover:bg-stone-50 dark:hover:bg-stone-900 ${sel?.id === r.id ? "font-semibold" : ""}`} href={`?role=${r.id}`}><span>{r.name}{!r.isSystem && <Badge tone="blue">custom</Badge>}</span><span className="text-xs text-ink-500">{r._count.users} users · {r.scope.toLowerCase()}</span></a></li>)}</ul></Card>
        {(sel || isNew) && <Card title={isNew ? "New role" : sel!.name} className="xl:col-span-3">
          {locked && <p className="mb-3 text-sm text-ink-500">Super Admin has every permission (*) and cannot be edited.</p>}
          <ActionForm key={sel?.id ?? "new"} action={saveRoleAction} submitLabel={edit || isNew ? "Save role" : undefined}>
            {sel && <input type="hidden" name="id" value={sel.id} />}
            <div className="mb-3 grid gap-3 md:grid-cols-3">
              <Field label="Name"><input className="input" name="name" defaultValue={sel?.name} disabled={!!sel?.isSystem} required />{sel?.isSystem && <input type="hidden" name="name" value={sel.name} />}</Field>
              <Field label="Data scope"><select className="input" name="scope" defaultValue={sel?.scope ?? "LOCATION"} disabled={!!sel?.isSystem}><option value="ALL">All locations</option><option value="REGION">Own region</option><option value="LOCATION">Own location only</option></select>{sel?.isSystem && <input type="hidden" name="scope" value={sel.scope} />}</Field>
              <Field label="Description"><input className="input" name="description" defaultValue={sel?.description ?? ""} /></Field>
            </div>
            <div className="overflow-x-auto"><table className="table text-xs"><thead><tr><th>Module</th>{ACTIONS.map((a) => <th key={a} className="text-center">{a}</th>)}</tr></thead>
              <tbody>{Object.entries(MODULES).map(([m, label]) => <tr key={m}><td className="font-medium">{label}</td>{ACTIONS.map((a) => { const p = `${m}.${a}`; const grantable = hasPermission(me.permissions, p); return <td key={a} className="text-center"><input type="checkbox" name={`p_${m}_${a}`} defaultChecked={locked || hasPermission(perms, p)} disabled={!(edit || isNew) || !grantable} title={grantable ? p : "You do not hold this permission"} /></td>; })}</tr>)}</tbody></table></div>
            <p className="mt-2 text-[11px] text-ink-500">Any action on a module implies its view permission. Salary and bank details need Payroll → view. You can only grant permissions you hold yourself.</p>
          </ActionForm>
        </Card>}
      </div>
    </div>
  );
}
