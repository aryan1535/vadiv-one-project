import "server-only";
import { db } from "./db";
import { computeRfm, estimateClv, type CustomerStats } from "@/lib/rfm";

/** Per-customer purchase statistics (net of GST), optionally restricted to locations. */
export async function customerStats(locationIds: string[] | null) {
  const rows = await db.sale.groupBy({
    by: ["customerId"], where: { customerId: { not: null }, ...(locationIds ? { locationId: { in: locationIds } } : {}) },
    _count: true, _sum: { total: true, taxTotal: true, costTotal: true }, _max: { createdAt: true }, _min: { createdAt: true },
  });
  const stats: (CustomerStats & { revenue: number; cost: number })[] = rows.map((r) => ({
    id: r.customerId!, orders: r._count, spend: (r._sum.total ?? 0), revenue: (r._sum.total ?? 0) - (r._sum.taxTotal ?? 0), cost: r._sum.costTotal ?? 0,
    lastPurchase: r._max.createdAt, firstPurchase: r._min.createdAt,
  }));
  const rfm = computeRfm(stats);
  return new Map(stats.map((s) => [s.id, { ...s, ...rfm.get(s.id)!, clv: estimateClv({ spend: s.revenue, orders: s.orders, firstPurchase: s.firstPurchase, marginPct: s.revenue ? (s.revenue - s.cost) / s.revenue : 0.4 }) }]));
}
