import { guard, allowedLocationIds, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Notice } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { userLocations } from "@/server/queries";
import { STOCK_HOLDING_TYPES } from "@/lib/constants";
import { adjustStockAction, inspectionAction, setStockParamsAction } from "../actions";

export default async function Adjust({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await guard("inventory.view");
  const sp = await searchParams;
  const ids = await allowedLocationIds(user);
  const locations = await userLocations(user, STOCK_HOLDING_TYPES);
  const quarantine = await db.stockLevel.findMany({ where: { quarantine: { gt: 0 }, ...(ids ? { locationId: { in: ids } } : {}) }, include: { variant: { include: { product: true } }, location: true } });
  const edit = can(user, "inventory.edit");
  const lookup = sp.sku ? await db.stockLevel.findMany({ where: { variant: { OR: [{ sku: sp.sku.toUpperCase() }, { barcode: sp.sku }] }, ...(ids ? { locationId: { in: ids } } : {}) }, include: { location: { include: { bins: true } }, variant: { include: { product: true } }, bin: true } }) : [];
  return (
    <div className="space-y-4">
      <PageHeader title="Adjust & inspect stock" crumbs={[{ label: "Inventory", href: "/inventory" }, { label: "Adjust / inspect" }]} />
      <div className="grid gap-4 lg:grid-cols-2">
        {edit && <Card title="Stock correction / damage">
          <ActionForm action={adjustStockAction} submitLabel="Record" resetOnSuccess>
            <div className="grid grid-cols-2 gap-3">
              <label><span className="label">Location</span><select className="input" name="locationId">{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
              <label><span className="label">Type</span><select className="input" name="mode"><option value="ADJUSTMENT">Correction (+/−)</option><option value="DAMAGE">Mark damaged</option></select></label>
              <label><span className="label">SKU or barcode</span><input className="input" name="code" required /></label>
              <label><span className="label">Quantity (negative to reduce)</span><input className="input" type="number" name="quantity" required /></label>
              <label className="col-span-2"><span className="label">Reason (required)</span><input className="input" name="reason" required /></label>
            </div>
            <p className="text-xs text-ink-500">Corrections over 20 pairs need approval rights. Every adjustment posts to the ledger and audit log.</p>
          </ActionForm>
        </Card>}
        <Card title="Location settings for a SKU (min level, bin)">
          <form method="get" className="mb-3 flex gap-2"><input className="input" name="sku" placeholder="SKU or barcode" defaultValue={sp.sku ?? ""} /><button className="btn-secondary">Look up</button></form>
          {lookup.map((l) => (
            <ActionForm key={l.id} action={setStockParamsAction} inline submitLabel={edit ? "Save" : undefined} className="mb-2 flex-wrap">
              <input type="hidden" name="id" value={l.id} />
              <span className="w-48 text-sm">{l.location.name} <span className="text-ink-500">({l.onHand} on hand)</span></span>
              <input className="input w-24" name="minLevel" type="number" min={0} placeholder={`${l.variant.product.minStock}`} defaultValue={l.minLevel ?? ""} title="Min level (blank = product default)" />
              <select className="input w-36" name="binId" defaultValue={l.binId ?? ""}><option value="">No bin</option>{l.location.bins.map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}</select>
            </ActionForm>
          ))}
          {sp.sku && !lookup.length && <p className="text-sm text-ink-500">No stock records for that SKU in your locations.</p>}
        </Card>
      </div>
      <Card title="Returns awaiting inspection (quarantine)" bodyClass="p-0">
        {!quarantine.length && <div className="p-4"><Notice>No quarantined stock.</Notice></div>}
        {quarantine.length > 0 && <Table head={["SKU", "Location", "Qty", "Decision"]}>
          {quarantine.map((q) => (
            <tr key={q.id}>
              <td className="font-mono text-xs">{q.variant.sku}<div className="font-sans text-ink-500">{q.variant.product.name}</div></td><td className="text-xs">{q.location.name}</td><td className="num">{q.quarantine}</td>
              <td>{edit && <ActionForm action={inspectionAction} inline>
                <input type="hidden" name="variantId" value={q.variantId} /><input type="hidden" name="locationId" value={q.locationId} />
                <input className="input w-16 py-1" type="number" name="qty" min={1} max={q.quarantine} defaultValue={q.quarantine} />
                <button className="btn-primary btn-sm" name="outcome" value="SELLABLE">Sellable</button><button className="btn-danger btn-sm" name="outcome" value="DAMAGED">Damaged</button>
              </ActionForm>}</td>
            </tr>
          ))}
        </Table>}
      </Card>
    </div>
  );
}
