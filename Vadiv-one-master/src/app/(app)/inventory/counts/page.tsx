import Link from "next/link";
import { guard, allowedLocationIds, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatDate } from "@/lib/money";
import { userLocations } from "@/server/queries";
import { STOCK_HOLDING_TYPES } from "@/lib/constants";
import { createCountAction } from "../actions";

export default async function Counts() {
  const user = await guard("inventory.view");
  const ids = await allowedLocationIds(user);
  const [counts, locations, categories] = await Promise.all([
    db.stockCount.findMany({ where: ids ? { locationId: { in: ids } } : {}, include: { location: true, _count: { select: { items: true } } }, orderBy: { createdAt: "desc" }, take: 50 }),
    userLocations(user, STOCK_HOLDING_TYPES), db.category.findMany(),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader title="Stock counts" subtitle="Cycle counts with barcode scanning; posting adjusts differences through the ledger" crumbs={[{ label: "Inventory", href: "/inventory" }, { label: "Counts" }]} />
      {can(user, "inventory.create") && <Card title="Start a count">
        <ActionForm action={createCountAction} submitLabel="Start count" inline className="flex-wrap">
          <select className="input w-64" name="locationId" required>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <select className="input w-48" name="categoryId"><option value="">All categories (full count)</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <input className="input w-64" name="notes" placeholder="Notes" />
        </ActionForm>
      </Card>}
      <Card bodyClass="p-0">
        <Table head={["Number", "Location", "Lines", "Started", "Posted", "Status"]}>
          {counts.map((c) => <tr key={c.id}><td><Link className="link" href={`/inventory/counts/${c.id}`}>{c.number}</Link></td><td>{c.location.name}</td><td className="num">{c._count.items}</td><td>{formatDate(c.createdAt, true)}</td><td>{formatDate(c.postedAt, true)}</td><td><Badge>{c.status}</Badge></td></tr>)}
        </Table>
      </Card>
    </div>
  );
}
