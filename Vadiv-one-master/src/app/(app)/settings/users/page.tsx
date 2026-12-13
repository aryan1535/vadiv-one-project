import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { sp1 } from "@/server/queries";
import { PageHeader, Card, Table, Badge, Field } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatDate } from "@/lib/money";
import { saveUserAction, unlockUserAction } from "../actions";

export default async function Users({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await guard("settings.view");
  const sp = await searchParams;
  const [users, roles, locations, regions] = await Promise.all([
    db.user.findMany({ include: { role: true, location: true, region: true }, orderBy: [{ active: "desc" }, { name: "asc" }] }),
    db.role.findMany({ orderBy: { name: "asc" } }), db.location.findMany({ orderBy: { name: "asc" } }), db.region.findMany(),
  ]);
  const editing = users.find((u) => u.id === sp1(sp.edit));
  const edit = can(me, "settings.manage");
  return (
    <div className="space-y-4">
      <PageHeader title="Users" subtitle="Accounts, roles and location scope" crumbs={[{ label: "Settings", href: "/settings" }, { label: "Users" }]} />
      <Card bodyClass="p-0">
        <Table head={["Name", "Email", "Role", "Scope", "Last login", "Status", ""]}>
          {users.map((u) => <tr key={u.id}><td>{u.name}</td><td className="text-xs">{u.email}</td><td>{u.role.name}</td><td className="text-xs">{u.role.scope === "LOCATION" ? u.location?.name : u.role.scope === "REGION" ? u.region?.name : "All locations"}</td><td className="text-xs">{u.lastLoginAt ? formatDate(u.lastLoginAt, true) : "never"}</td>
            <td>{u.active ? (u.lockedUntil && u.lockedUntil > new Date() ? <Badge tone="red">LOCKED</Badge> : <Badge tone="green">ACTIVE</Badge>) : <Badge tone="gray">INACTIVE</Badge>}</td>
            <td className="flex gap-1">{edit && <a className="btn-secondary btn-sm" href={`?edit=${u.id}`}>Edit</a>}{edit && u.lockedUntil && u.lockedUntil > new Date() && <ActionForm action={unlockUserAction} inline submitLabel="Unlock" submitClass="btn-secondary btn-sm"><input type="hidden" name="id" value={u.id} /></ActionForm>}</td></tr>)}
        </Table>
      </Card>
      {edit && <Card title={editing ? `Edit ${editing.name}` : "New user"}>
        <ActionForm key={editing?.id ?? "new"} action={saveUserAction} submitLabel={editing ? "Save user" : "Create user"} resetOnSuccess={!editing}>
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <div className="grid gap-3 md:grid-cols-4">
            <Field label="Name"><input className="input" name="name" defaultValue={editing?.name} required /></Field>
            <Field label="Email"><input className="input" type="email" name="email" defaultValue={editing?.email} required /></Field>
            <Field label="Role"><select className="input" name="roleId" defaultValue={editing?.roleId}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.scope.toLowerCase()})</option>)}</select></Field>
            <Field label="Location (location-scoped roles)"><select className="input" name="locationId" defaultValue={editing?.locationId ?? ""}><option value="">—</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
            <Field label="Region (regional roles)"><select className="input" name="regionId" defaultValue={editing?.regionId ?? ""}><option value="">—</option>{regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
            <Field label={editing ? "New password (optional)" : "Initial password"} hint="10+ chars, letters and digits"><input className="input" type="password" name="password" autoComplete="new-password" required={!editing} /></Field>
            <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" name="active" defaultChecked={editing?.active ?? true} /> active</label>
          </div>
        </ActionForm>
        {editing && <a className="link mt-2 inline-block text-xs" href="?">Cancel editing</a>}
      </Card>}
    </div>
  );
}
