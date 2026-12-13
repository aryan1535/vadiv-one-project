import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Filters, Notice } from "@/components/ui";
import { POS } from "@/components/client/POS";
import { userLocations, sp1 } from "@/server/queries";
import { getNumberSetting } from "@/server/settings";
import { SELLING_TYPES } from "@/lib/constants";

export default async function POSPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await guard("sales.create");
  const sp = await searchParams;
  const stores = (await userLocations(user, SELLING_TYPES)).filter((s) => s.status === "ACTIVE");
  const locationId = sp1(sp.location) || (stores.some((s) => s.id === user.locationId) ? user.locationId! : stores.length === 1 ? stores[0].id : "");
  const store = stores.find((s) => s.id === locationId);
  const maxPct = await getNumberSetting("pos.maxDiscountPctWithoutApproval");
  const cust = sp.customer ? await db.customer.findUnique({ where: { id: sp.customer }, select: { id: true, name: true, phone: true, storeCredit: true } }) : null;
  const shift = await db.cashShift.findFirst({ where: { userId: user.id, closedAt: null } });
  return (
    <div>
      <PageHeader title="Point of sale" subtitle={store ? `${store.name} · prices are GST-inclusive` : "Choose a store"} crumbs={[{ label: "Sales", href: "/sales" }, { label: "POS" }]} />
      {stores.length > 1 && <Filters><select className="input w-72" name="location" defaultValue={locationId}><option value="">Choose store…</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Filters>}
      {!shift && store && <div className="mb-4"><Notice tone="warn">No open cash shift. <a className="link" href="/sales/shifts">Open a shift</a> so cash can be reconciled at closing.</Notice></div>}
      {store ? <POS key={store.id + (cust?.id ?? "")} locationId={store.id} locationName={store.name} maxPct={maxPct} initialCustomer={cust} canCreateCustomer={can(user, "crm.create")} /> : <Card><p className="text-sm text-ink-500">Select a store to start billing.</p></Card>}
    </div>
  );
}
