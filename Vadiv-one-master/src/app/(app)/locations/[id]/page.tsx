import Link from "next/link";
import { notFound } from "next/navigation";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { sp1 } from "@/server/queries";
import { PageHeader, Card, Table, Stat, Badge, Field } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR } from "@/lib/money";
import { LOCATION_TYPES, type LocationType } from "@/lib/constants";
import { LocationFields } from "../LocationFields";
import { saveLocationAction, addBinsAction, assignBinAction } from "../actions";

export default async function LocationDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await guard("locations.view");
  const { id } = await params;
  const sp = await searchParams;
  const ids = await allowedLocationIds(user);
  if (ids && !ids.includes(id)) notFound();
  const l = await db.location.findUnique({ where: { id }, include: { region: true, franchise: true, bins: { orderBy: { code: "asc" }, include: { stock: { select: { onHand: true } } } } } });
  if (!l) notFound();
  const q = sp1(sp.q);
  const [regions, stock, agg] = await Promise.all([
    db.region.findMany(),
    db.stockLevel.findMany({ where: { locationId: id, ...(q ? { variant: { OR: [{ sku: { contains: q } }, { barcode: q }, { product: { name: { contains: q } } }] } } : { onHand: { gt: 0 } }) }, include: { variant: { include: { product: true } }, bin: true }, orderBy: { variant: { sku: "asc" } }, take: 60 }),
    db.stockLevel.aggregate({ where: { locationId: id }, _sum: { onHand: true, reserved: true, damaged: true, quarantine: true } }),
  ]);
  const onHand = agg._sum.onHand ?? 0;
  const value = (await db.$queryRaw<{ v: bigint | number | null }[]>`SELECT SUM(s."onHand" * v."costPrice") AS v FROM "StockLevel" s JOIN "ProductVariant" v ON v.id = s."variantId" WHERE s."locationId" = ${id}`)[0]?.v;
  const canEdit = can(user, "locations.edit");
  return (
    <div className="space-y-4">
      <PageHeader title={l.name} subtitle={`${l.code} · ${LOCATION_TYPES[l.type as LocationType]} · ${l.city ?? ""}${l.hours ? ` · ${l.hours}` : ""}`} crumbs={[{ label: "Locations", href: "/locations" }, { label: l.name }]}
        actions={<>{l.franchise && <Link className="btn-secondary" href={`/franchise/${l.franchise.id}`}>Franchise dashboard</Link>}<Link className="btn-secondary" href={`/products/barcodes?location=${l.id}`}>Print bin labels</Link></>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="On hand" value={`${onHand} pairs`} hint={l.capacity ? `${Math.round((onHand / l.capacity) * 100)}% of ${l.capacity} capacity` : undefined} />
        <Stat label="Reserved" value={agg._sum.reserved ?? 0} />
        <Stat label="Damaged / quarantine" value={`${agg._sum.damaged ?? 0} / ${agg._sum.quarantine ?? 0}`} />
        <Stat label="Stock value (cost)" value={formatINR(Number(value ?? 0), { compact: true })} />
        <Stat label="Bins" value={l.bins.length} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Stock lookup" bodyClass="p-0">
          <form className="flex gap-2 p-3"><input className="input" name="q" defaultValue={q} placeholder="SKU, barcode or product name" /><button className="btn-secondary">Find</button></form>
          <Table head={["SKU", "Product", "On hand", "Avail.", "Bin"]}>
            {stock.map((s) => (
              <tr key={s.id}><td className="font-mono text-xs">{s.variant.sku}</td><td className="text-xs">{s.variant.product.name} · {s.variant.colour} · UK{s.variant.size}</td><td className="num">{s.onHand}</td><td className="num">{s.onHand - s.reserved}</td>
                <td>{can(user, "inventory.edit") && l.bins.length ? <ActionForm action={assignBinAction} inline submitLabel="Set" submitClass="btn-secondary btn-sm" hideMessage><input type="hidden" name="stockLevelId" value={s.id} /><select className="input w-32 py-1 text-xs" name="binId" defaultValue={s.binId ?? ""}><option value="">—</option>{l.bins.map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}</select></ActionForm> : s.bin?.code ?? "—"}</td></tr>
            ))}
          </Table>
        </Card>
        <Card title="Bins & occupancy" bodyClass="p-0">
          <Table head={["Bin", "Zone", "Rack", "Shelf", "Pairs", "Occupancy"]}>
            {l.bins.map((b) => { const used = b.stock.reduce((a, s) => a + s.onHand, 0); const p = b.capacity ? used / b.capacity : 0; return (
              <tr key={b.id}><td className="font-mono text-xs">{b.code}</td><td>{b.zone}</td><td>{b.rack}</td><td>{b.shelf}</td><td className="num">{used} / {b.capacity}</td><td><Badge tone={p > 1 ? "red" : p > 0.85 ? "amber" : "green"}>{Math.round(p * 100)}%</Badge></td></tr>); })}
          </Table>
          {canEdit && <div className="border-t p-3 dark:border-stone-800"><ActionForm action={addBinsAction} inline submitLabel="Add bins"><input type="hidden" name="locationId" value={l.id} />
            <Field label="Zone"><input className="input w-16 uppercase" name="zone" defaultValue="A" /></Field><Field label="Racks"><input className="input w-16" type="number" name="racks" defaultValue={2} /></Field><Field label="Shelves"><input className="input w-16" type="number" name="shelves" defaultValue={3} /></Field><Field label="Capacity"><input className="input w-20" type="number" name="capacity" defaultValue={100} /></Field></ActionForm></div>}
        </Card>
      </div>
      {canEdit && <Card title="Details"><ActionForm action={saveLocationAction} submitLabel="Save"><input type="hidden" name="id" value={l.id} /><LocationFields l={l} regions={regions} /></ActionForm></Card>}
    </div>
  );
}
