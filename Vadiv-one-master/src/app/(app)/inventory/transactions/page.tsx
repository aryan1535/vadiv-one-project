import { guard, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Filters, Pager, Badge } from "@/components/ui";
import { formatDate } from "@/lib/money";
import { userLocations, pageParams, sp1 } from "@/server/queries";
import { INVENTORY_TX_TYPES, STOCK_HOLDING_TYPES } from "@/lib/constants";

export default async function Transactions({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await guard("inventory.view");
  const sp = await searchParams;
  const { page, take, skip, pageSize } = pageParams(sp, 50);
  const ids = await allowedLocationIds(user);
  const locationId = sp1(sp.location), type = sp1(sp.type), variant = sp1(sp.variant), q = sp1(sp.q);
  const where = {
    ...(locationId && (!ids || ids.includes(locationId)) ? { locationId } : ids ? { locationId: { in: ids } } : {}),
    ...(type ? { type } : {}), ...(variant ? { variantId: variant } : {}),
    ...(q ? { variant: { sku: { contains: q.toUpperCase() } } } : {}),
  };
  const [rows, total, locations, users] = await Promise.all([
    db.inventoryTransaction.findMany({ where, include: { variant: true, location: true }, orderBy: { createdAt: "desc" }, take, skip }),
    db.inventoryTransaction.count({ where }), userLocations(user, STOCK_HOLDING_TYPES), db.user.findMany({ select: { id: true, name: true } }),
  ]);
  const uname = (id: string | null) => users.find((u) => u.id === id)?.name ?? "—";
  return (
    <div>
      <PageHeader title="Inventory transactions" subtitle="Immutable ledger of every stock movement" crumbs={[{ label: "Inventory", href: "/inventory" }, { label: "Transactions" }]} />
      <Card bodyClass="p-0">
        <div className="p-4 pb-0"><Filters>
          <select className="input w-56" name="location" defaultValue={locationId}><option value="">All my locations</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <select className="input w-48" name="type" defaultValue={type}><option value="">All movement types</option>{Object.entries(INVENTORY_TX_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <input className="input w-48" name="q" placeholder="SKU" defaultValue={q} />{variant && <input type="hidden" name="variant" value={variant} />}
        </Filters></div>
        <Table head={["When", "Type", "SKU", "Location", "Bucket", "Qty", "Balance", "Reference", "Reason", "User"]}>
          {rows.map((t) => (
            <tr key={t.id}>
              <td className="whitespace-nowrap text-xs">{formatDate(t.createdAt, true)}</td>
              <td><Badge tone={t.quantity > 0 ? "green" : "gray"}>{INVENTORY_TX_TYPES[t.type as keyof typeof INVENTORY_TX_TYPES] ?? t.type}</Badge></td>
              <td className="font-mono text-xs">{t.variant.sku}</td><td className="text-xs">{t.location.name}</td><td className="text-xs">{t.bucket}</td>
              <td className={`num font-semibold ${t.quantity < 0 ? "text-red-700" : "text-brand-700"}`}>{t.quantity > 0 ? "+" : ""}{t.quantity}</td>
              <td className="num">{t.balanceAfter}</td><td className="text-xs">{t.refType ?? "—"}</td><td className="text-xs">{t.reason ?? ""}</td><td className="text-xs">{uname(t.userId)}</td>
            </tr>
          ))}
        </Table>
        <Pager page={page} pageSize={pageSize} total={total} params={{ location: locationId, type, variant, q }} />
      </Card>
    </div>
  );
}
