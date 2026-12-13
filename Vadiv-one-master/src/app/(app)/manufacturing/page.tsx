import Link from "next/link";
import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Badge, Stat } from "@/components/ui";
import { formatDate } from "@/lib/money";

export default async function Manufacturing() {
  const user = await guard("manufacturing.view");
  const [orders, run, materials] = await Promise.all([
    db.productionOrder.findMany({ include: { product: true, items: true }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.forecastRun.findFirst({ orderBy: { createdAt: "desc" } }),
    db.rawMaterial.findMany(),
  ]);
  // Production suggestions: network-level forecast shortfall at the central warehouse, grouped by product.
  const net = run ? await db.forecastItem.findMany({ where: { runId: run.id, method: "NETWORK_SUM", suggestedQty: { gt: 0 } }, include: { variant: { include: { product: true } } } }) : [];
  const inProgress = await db.productionOrderItem.groupBy({ by: ["variantId"], where: { order: { status: { in: ["PLANNED", "IN_PROGRESS", "QC"] } } }, _sum: { qtyPlanned: true } });
  const planned = new Map(inProgress.map((g) => [g.variantId, g._sum.qtyPlanned ?? 0]));
  const byProduct = new Map<string, { name: string; id: string; pairs: number; skus: number; high: number; provisional: number }>();
  for (const f of net) {
    const need = Math.max(0, f.suggestedQty - (planned.get(f.variantId) ?? 0));
    if (!need) continue;
    const g = byProduct.get(f.variant.productId) ?? { name: f.variant.product.name, id: f.variant.productId, pairs: 0, skus: 0, high: 0, provisional: 0 };
    g.pairs += need; g.skus++; if (f.stockoutRisk === "HIGH") g.high++; if (f.provisional) g.provisional++;
    byProduct.set(f.variant.productId, g);
  }
  const lowMat = materials.filter((m) => m.stock < m.minStock);
  return (
    <div className="space-y-4">
      <PageHeader title="Manufacturing" subtitle="Planned → In progress (materials issued) → Quality check → Completed (finished goods into warehouse)" crumbs={[{ label: "Manufacturing" }]} actions={can(user, "manufacturing.create") && <Link className="btn-primary" href="/manufacturing/orders/new">New production order</Link>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Open orders" value={orders.filter((o) => ["PLANNED", "IN_PROGRESS", "QC"].includes(o.status)).length} />
        <Stat label="Pairs in production" value={[...planned.values()].reduce((a, b) => a + b, 0)} />
        <Stat label="Materials below minimum" value={lowMat.length} tone={lowMat.length ? "warn" : "good"} href="/manufacturing/materials" />
        <Stat label="Forecast model" value={run?.modelVersion ?? "no run"} hint={run ? `as of ${formatDate(run.asOf)}` : undefined} />
      </div>
      <Card title="Suggested production (network forecast shortfall, net of open orders)" bodyClass="p-0">
        <Table head={["Product", "Pairs needed", "Sizes/colours", "High stock-out risk", "Provisional", ""]} empty="Network stock covers forecast demand plus safety stock.">
          {[...byProduct.values()].sort((a, b) => b.pairs - a.pairs).map((g) => <tr key={g.id}><td>{g.name}</td><td className="num font-semibold">{g.pairs}</td><td className="num">{g.skus}</td><td className="num">{g.high}</td><td className="num">{g.provisional}</td><td>{can(user, "manufacturing.create") && <Link className="link text-xs" href={`/manufacturing/orders/new?product=${g.id}&suggest=1`}>Plan order</Link>}</td></tr>)}
        </Table>
        <p className="px-4 py-2 text-[11px] text-ink-500">Suggestions only: a planner creates and starts each order. Provisional = little sales history, treat with care.</p>
      </Card>
      <Card title="Production orders" bodyClass="p-0">
        <Table head={["Order", "Product", "Pairs", "Passed", "Rejected", "Planned", "Status"]}>
          {orders.map((o) => <tr key={o.id}><td><Link className="link font-mono text-xs" href={`/manufacturing/orders/${o.id}`}>{o.number}</Link></td><td>{o.product.name}</td><td className="num">{o.items.reduce((a, i) => a + i.qtyPlanned, 0)}</td><td className="num">{o.items.reduce((a, i) => a + i.qtyPassed, 0) || ""}</td><td className="num">{o.items.reduce((a, i) => a + i.qtyRejected, 0) || ""}</td><td className="text-xs">{formatDate(o.plannedDate)}</td><td><Badge>{o.status}</Badge></td></tr>)}
        </Table>
      </Card>
    </div>
  );
}
