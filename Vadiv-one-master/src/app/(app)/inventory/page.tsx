import Link from "next/link";
import { guard, allowedLocationIds, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Filters, Pager, Stat, Badge } from "@/components/ui";
import { formatINR } from "@/lib/money";
import { userLocations, pageParams, sp1 } from "@/server/queries";
import { minLevelFor } from "@/server/services/inventory";
import { STOCK_HOLDING_TYPES } from "@/lib/constants";

export default async function InventoryOverview({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await guard("inventory.view");
  const sp = await searchParams;
  const { page, pageSize } = pageParams(sp, 50);
  const ids = await allowedLocationIds(user);
  const locations = await userLocations(user, STOCK_HOLDING_TYPES);
  const locationId = sp1(sp.location), categoryId = sp1(sp.category), q = sp1(sp.q), low = sp1(sp.low) === "1";
  const levels = await db.stockLevel.findMany({
    where: {
      ...(locationId ? { locationId } : ids ? { locationId: { in: ids } } : {}),
      ...(categoryId ? { variant: { product: { categoryId } } } : {}),
      ...(q ? { variant: { OR: [{ sku: { contains: q.toUpperCase() } }, { barcode: q }, { product: { name: { contains: q } } }] } } : {}),
    },
    include: { variant: { include: { product: { include: { category: true } } } }, location: true, bin: true },
    orderBy: [{ location: { name: "asc" } }, { variant: { sku: "asc" } }],
  });
  if (locationId && ids && !ids.includes(locationId)) return <p>Access denied for this location.</p>;
  const rows = levels.map((l) => ({ ...l, available: l.onHand - l.reserved, min: minLevelFor(l, l.variant.product) })).filter((l) => !low || l.available <= l.min);
  const transit = await db.stockTransferItem.findMany({ where: { transfer: { status: "DISPATCHED", ...(locationId ? { toLocationId: locationId } : ids ? { toLocationId: { in: ids } } : {}) } } });
  const unitCost = (l: (typeof rows)[number]) => (l.location.type === "FRANCHISE_STORE" ? l.variant.product.wholesalePrice : l.variant.costPrice ?? l.variant.product.costPrice);
  const sum = (f: (l: (typeof rows)[number]) => number) => rows.reduce((a, l) => a + f(l), 0);
  const categories = await db.category.findMany({ orderBy: { name: "asc" } });
  const shown = rows.slice((page - 1) * pageSize, page * pageSize);
  return (
    <div className="space-y-4">
      <PageHeader title="Stock overview" subtitle="Available = on hand − reserved. Damaged and quarantined pairs are never sellable." crumbs={[{ label: "Inventory" }]}
        actions={<>{can(user, "inventory.create") && <Link className="btn-primary" href="/inventory/transfers/new">New transfer / request</Link>}<Link className="btn-secondary" href="/inventory/adjust">Adjust / inspect</Link><Link className="btn-secondary" href={`/api/reports/inventory${locationId ? `?location=${locationId}` : ""}`}>Export CSV</Link></>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <Stat label="SKU-locations" value={rows.length.toLocaleString("en-IN")} />
        <Stat label="On hand" value={sum((l) => l.onHand).toLocaleString("en-IN")} />
        <Stat label="Available" value={sum((l) => l.available).toLocaleString("en-IN")} />
        <Stat label="Reserved" value={sum((l) => l.reserved)} />
        <Stat label="In transit (inbound)" value={transit.reduce((a, t) => a + t.qtyDispatched, 0)} />
        <Stat label="Value at cost" value={formatINR(sum((l) => (l.onHand + l.quarantine) * unitCost(l)), { compact: true })} hint={`${sum((l) => l.damaged)} damaged · ${sum((l) => l.quarantine)} quarantined`} />
      </div>
      <Card bodyClass="p-0">
        <div className="p-4 pb-0">
          <Filters>
            <select className="input w-56" name="location" defaultValue={locationId}><option value="">All my locations</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
            <select className="input w-44" name="category" defaultValue={categoryId}><option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <input className="input w-56" name="q" placeholder="SKU, barcode or product" defaultValue={q} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="low" value="1" defaultChecked={low} /> Low stock only</label>
          </Filters>
        </div>
        <Table head={["SKU", "Product", "Location", "Bin", "On hand", "Reserved", "Available", "Min", "Damaged", "Quarantine", "Status"]}>
          {shown.map((l) => (
            <tr key={l.id}>
              <td className="font-mono text-xs"><Link className="link" href={`/inventory/transactions?variant=${l.variantId}&location=${l.locationId}`}>{l.variant.sku}</Link></td>
              <td className="text-xs">{l.variant.product.name}<div className="text-ink-500">{l.variant.colour} · UK {l.variant.size}</div></td>
              <td className="text-xs">{l.location.name}</td><td className="font-mono text-xs">{l.bin?.code ?? "—"}</td>
              <td className="num">{l.onHand}</td><td className="num">{l.reserved || ""}</td><td className="num font-semibold">{l.available}</td><td className="num">{l.min}</td>
              <td className="num">{l.damaged || ""}</td><td className="num">{l.quarantine || ""}</td>
              <td>{l.available <= 0 ? <Badge tone="red">Stockout</Badge> : l.available <= l.min ? <Badge tone="amber">Low</Badge> : <Badge tone="green">OK</Badge>}</td>
            </tr>
          ))}
        </Table>
        <Pager page={page} pageSize={pageSize} total={rows.length} params={{ location: locationId, category: categoryId, q, low: low ? "1" : undefined }} />
      </Card>
    </div>
  );
}
