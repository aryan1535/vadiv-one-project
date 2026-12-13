import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Filters } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { ItemPicker } from "@/components/client/ItemPicker";
import { userLocations, sp1 } from "@/server/queries";
import { STOCK_HOLDING_TYPES } from "@/lib/constants";
import { createTransferAction } from "../../actions";

export default async function NewTransfer({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await guard("inventory.create");
  const sp = await searchParams;
  const mine = await userLocations(user, STOCK_HOLDING_TYPES);
  const all = await db.location.findMany({ where: { type: { in: STOCK_HOLDING_TYPES as string[] }, status: "ACTIVE" }, orderBy: { name: "asc" } });
  const wh = all.find((l) => l.type === "CENTRAL_WAREHOUSE");
  const from = sp1(sp.from) || wh?.id || "";
  const to = sp1(sp.to) || (user.locationId && user.locationId !== from ? user.locationId : "");
  return (
    <div>
      <PageHeader title="New stock transfer / replenishment request" crumbs={[{ label: "Inventory", href: "/inventory" }, { label: "Transfers", href: "/inventory/transfers" }, { label: "New" }]} />
      <Card>
        <p className="mb-3 text-sm text-ink-500">1. Choose source and destination. Stores can request from any location; the destination must be one you manage.</p>
        <Filters>
          <label><span className="label">From</span><select className="input w-64" name="from" defaultValue={from}>{all.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          <label><span className="label">To</span><select className="input w-64" name="to" defaultValue={to}><option value="">Choose…</option>{(user.scope === "ALL" ? all : mine).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        </Filters>
        {from && to && (
          <ActionForm action={createTransferAction} submitLabel="Submit for approval">
            <input type="hidden" name="fromLocationId" value={from} /><input type="hidden" name="toLocationId" value={to} />
            <p className="text-sm text-ink-500">2. Scan or search items. &ldquo;Available&rdquo; is at the source.</p>
            <ItemPicker locationId={from} />
            <div className="grid gap-3 md:grid-cols-3">
              <label><span className="label">Type</span><select className="input" name="type" defaultValue={all.find((l) => l.id === from)?.type === "CENTRAL_WAREHOUSE" ? "REPLENISHMENT" : "TRANSFER"}><option>REPLENISHMENT</option><option>TRANSFER</option></select></label>
              <label className="md:col-span-2"><span className="label">Notes</span><input className="input" name="notes" /></label>
            </div>
          </ActionForm>
        )}
      </Card>
    </div>
  );
}
