import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Notice } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatDate } from "@/lib/money";
import { automationAction } from "../actions";

export default async function Automation() {
  const me = await guard("settings.view");
  const rules = await db.automationRule.findMany({ orderBy: { name: "asc" } });
  const edit = can(me, "settings.manage");
  return (
    <div className="space-y-4">
      <PageHeader title="Automation rules" subtitle="Daily checks that create notifications and draft (never auto-approve) replenishment requests" crumbs={[{ label: "Settings", href: "/settings" }, { label: "Automation" }]}
        actions={edit && <ActionForm action={automationAction} inline submitLabel="Run all rules now"><input type="hidden" name="op" value="RUN_ALL" /></ActionForm>} />
      <Notice>Schedule <code>npm run daily-checks</code> once a day (Windows Task Scheduler or cron), or POST to <code>/api/jobs/daily-checks</code> with the <code>JOBS_TOKEN</code> from <code>.env</code>. Rules are idempotent, so running twice is safe.</Notice>
      <Card bodyClass="p-0">
        <Table head={["Rule", "Trigger", "Settings", "Last run", "Last result", ""]}>
          {rules.map((r) => <tr key={r.id}><td>{r.name}</td><td className="font-mono text-[11px]">{r.trigger}</td>
            <td>{edit ? <ActionForm action={automationAction} inline submitLabel="Save" submitClass="btn-secondary btn-sm" hideMessage><input type="hidden" name="op" value="SAVE" /><input type="hidden" name="id" value={r.id} /><label className="flex items-center gap-1 text-xs"><input type="checkbox" name="active" defaultChecked={r.active} /> on</label>{r.trigger === "AGREEMENT_EXPIRY" && <input className="input w-16 py-1" name="param" defaultValue={r.param} title="days" />}{r.trigger === "LOW_STOCK" && <select className="input w-44 py-1 text-xs" name="action" defaultValue={r.action}><option value="NOTIFY">Notify only</option><option value="DRAFT_REPLENISHMENT">Notify + draft request</option></select>}</ActionForm> : r.active ? "on" : "off"}</td>
            <td className="text-xs">{r.lastRunAt ? formatDate(r.lastRunAt, true) : "never"}</td><td className="max-w-xs text-xs">{r.lastResult}</td>
            <td>{edit && <ActionForm action={automationAction} inline submitLabel="Run" submitClass="btn-secondary btn-sm"><input type="hidden" name="op" value="RUN" /><input type="hidden" name="id" value={r.id} /></ActionForm>}</td></tr>)}
        </Table>
      </Card>
    </div>
  );
}
