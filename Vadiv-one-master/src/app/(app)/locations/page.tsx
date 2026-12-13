import Link from "next/link";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR } from "@/lib/money";
import { LOCATION_TYPES, type LocationType } from "@/lib/constants";
import { LocationFields } from "./LocationFields";
import { saveLocationAction } from "./actions";

export default async function Locations() {
  const user = await guard("locations.view");
  const ids = await allowedLocationIds(user);
  const [locs, regions, totals] = await Promise.all([
    db.location.findMany({ where: ids ? { id: { in: ids } } : {}, include: { region: true, _count: { select: { bins: true, employees: true } } }, orderBy: [{ type: "asc" }, { name: "asc" }] }),
    db.region.findMany(),
    db.stockLevel.groupBy({ by: ["locationId"], _sum: { onHand: true } }),
  ]);
  const units = new Map(totals.map((t) => [t.locationId, t._sum.onHand ?? 0]));
  return (
    <div className="space-y-4">
      <PageHeader title="Stores & warehouses" subtitle="Every place that holds stock or sells" crumbs={[{ label: "Locations" }]} />
      <Card bodyClass="p-0">
        <Table head={["Code", "Name", "Type", "Region", "City", "Manager", "Stock (pairs)", "Capacity", "Bins", "Staff", "Target / month", "Status"]}>
          {locs.map((l) => (
            <tr key={l.id}>
              <td className="font-mono text-xs">{l.code}</td><td><Link className="link" href={`/locations/${l.id}`}>{l.name}</Link></td><td className="text-xs">{LOCATION_TYPES[l.type as LocationType]}</td>
              <td className="text-xs">{l.region?.name}</td><td className="text-xs">{l.city}</td><td className="text-xs">{l.managerName}</td>
              <td className="num">{units.get(l.id) ?? 0}</td><td className="num">{l.capacity ? `${l.capacity} (${Math.round(((units.get(l.id) ?? 0) / l.capacity) * 100)}%)` : "—"}</td>
              <td className="num">{l._count.bins}</td><td className="num">{l._count.employees}</td><td className="num">{l.monthlyTarget ? formatINR(l.monthlyTarget, { compact: true }) : "—"}</td><td><Badge>{l.status}</Badge></td>
            </tr>
          ))}
        </Table>
      </Card>
      {can(user, "locations.create") && user.scope === "ALL" && (
        <Card title="Add store or warehouse"><ActionForm action={saveLocationAction} submitLabel="Create location"><LocationFields regions={regions} isNew /></ActionForm></Card>
      )}
    </div>
  );
}
