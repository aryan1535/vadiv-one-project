import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatDate } from "@/lib/money";
import { changePasswordAction } from "./actions";

export default async function Account() {
  const user = await guard();
  const logins = await db.loginEvent.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 15 });
  const sessions = await db.session.findMany({ where: { userId: user.id, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
  return (
    <div className="space-y-6">
      <PageHeader title="My account" subtitle={`${user.email} · ${user.roleName}${user.locationName ? ` · ${user.locationName}` : ""}`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Change password">
          <ActionForm action={changePasswordAction} submitLabel="Update password" resetOnSuccess>
            <label className="block"><span className="label">Current password</span><input className="input" type="password" name="current" required /></label>
            <label className="block"><span className="label">New password (min 10 chars, letters + numbers)</span><input className="input" type="password" name="password" required minLength={10} /></label>
            <label className="block"><span className="label">Confirm</span><input className="input" type="password" name="confirm" required /></label>
          </ActionForm>
          <p className="mt-3 text-xs text-ink-500">Changing your password signs out all other sessions. Two-factor authentication is not yet enabled in this version.</p>
        </Card>
        <Card title={`Active sessions (${sessions.length})`} bodyClass="p-0">
          <Table head={["Started", "Expires", "IP"]}>{sessions.map((s) => <tr key={s.id}><td>{formatDate(s.createdAt, true)}</td><td>{formatDate(s.expiresAt, true)}</td><td>{s.ip}</td></tr>)}</Table>
        </Card>
      </div>
      <Card title="Recent sign-ins" bodyClass="p-0">
        <Table head={["When", "Result", "IP"]}>{logins.map((l) => <tr key={l.id}><td>{formatDate(l.createdAt, true)}</td><td>{l.success ? <Badge tone="green">Success</Badge> : <Badge tone="red">{l.reason ?? "Failed"}</Badge>}</td><td>{l.ip}</td></tr>)}</Table>
      </Card>
    </div>
  );
}
