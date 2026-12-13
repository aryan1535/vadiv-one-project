import { notFound } from "next/navigation";
import { guard, can, assertLocationAccess } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge, Stat } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { saveCountAction } from "../../actions";

export default async function CountDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await guard("inventory.view");
  const { id } = await params;
  const c = await db.stockCount.findUnique({ where: { id }, include: { location: true, items: { include: { variant: { include: { product: true } } }, orderBy: { variant: { sku: "asc" } } } } });
  if (!c) notFound();
  await assertLocationAccess(user, c.locationId).catch(() => notFound());
  const counted = c.items.filter((i) => i.countedQty !== null);
  const variance = counted.reduce((a, i) => a + (i.countedQty! - i.systemQty), 0);
  const accuracy = counted.length ? counted.filter((i) => i.countedQty === i.systemQty).length / counted.length : null;
  const open = c.status === "OPEN" && can(user, "inventory.edit");
  return (
    <div className="space-y-4">
      <PageHeader title={`Stock count ${c.number}`} subtitle={c.location.name} crumbs={[{ label: "Inventory", href: "/inventory" }, { label: "Counts", href: "/inventory/counts" }, { label: c.number }]} actions={<Badge>{c.status}</Badge>} />
      <div className="grid grid-cols-3 gap-3"><Stat label="Lines counted" value={`${counted.length} / ${c.items.length}`} /><Stat label="Net variance (pairs)" value={variance} tone={variance ? "warn" : "good"} /><Stat label="Line accuracy" value={accuracy === null ? "—" : `${(accuracy * 100).toFixed(1)}%`} /></div>
      {open && <Card title="Scan mode"><ActionForm action={saveCountAction} inline submitLabel="Add scan" resetOnSuccess><input type="hidden" name="id" value={c.id} /><input className="input w-80" name="scan" placeholder="Scan barcode (adds 1 per scan)" autoFocus /></ActionForm></Card>}
      <Card bodyClass="p-0">
        <ActionForm action={saveCountAction}>
          <input type="hidden" name="id" value={c.id} />
          <Table head={["SKU", "Product", "System qty", "Counted", "Variance"]}>
            {c.items.map((i) => (
              <tr key={i.id}>
                <td className="font-mono text-xs">{i.variant.sku}</td><td className="text-xs">{i.variant.product.name} · {i.variant.colour} · UK {i.variant.size}</td><td className="num">{i.systemQty}</td>
                <td className="num">{open ? <input className="input w-20 py-1 text-right" type="number" min={0} name={`c_${i.id}`} defaultValue={i.countedQty ?? ""} /> : i.countedQty ?? "—"}</td>
                <td className={`num ${i.countedQty !== null && i.countedQty !== i.systemQty ? "font-semibold text-red-700" : ""}`}>{i.countedQty === null ? "" : i.countedQty - i.systemQty}</td>
              </tr>
            ))}
          </Table>
          {open && <div className="flex gap-2 p-4"><button className="btn-secondary">Save counts</button>{can(user, "inventory.approve") && <button className="btn-primary" name="post" value="1" onClick={undefined}>Save & post adjustments</button>}</div>}
        </ActionForm>
      </Card>
    </div>
  );
}
