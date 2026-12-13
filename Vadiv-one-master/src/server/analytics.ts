import "server-only";
import { db } from "./db";
import { addDays, istDateKey, istStartOfDay } from "@/lib/money";

export type Range = { from: Date; to: Date };
export const locWhere = (ids: string[] | null) => (ids ? { locationId: { in: ids } } : {});

export function rangeFromParams(sp: { from?: string; to?: string }, defaultDays = 30): Range & { fromKey: string; toKey: string } {
  const toKey = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : istDateKey();
  const fromKey = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : istDateKey(addDays(istStartOfDay(toKey), -(defaultDays - 1)));
  return { from: istStartOfDay(fromKey), to: addDays(istStartOfDay(toKey), 1), fromKey, toKey };
}

/** Headline sales KPIs. Revenue is net of GST; returns are reported separately. */
export async function salesKpis(locationIds: string[] | null, r: Range) {
  const where = { ...locWhere(locationIds), createdAt: { gte: r.from, lt: r.to } };
  const [agg, units, returns] = await Promise.all([
    db.sale.aggregate({ where, _sum: { total: true, taxTotal: true, costTotal: true, discountTotal: true, subtotal: true }, _count: true }),
    db.saleItem.aggregate({ where: { sale: where }, _sum: { qty: true } }),
    db.return.aggregate({ where, _sum: { amount: true, taxAmount: true } }),
  ]);
  const gross = agg._sum.total ?? 0;
  const tax = agg._sum.taxTotal ?? 0;
  const revenue = gross - tax;
  const cost = agg._sum.costTotal ?? 0;
  const returned = (returns._sum.amount ?? 0) - (returns._sum.taxAmount ?? 0);
  return {
    count: agg._count, gross, revenue, cost, grossProfit: revenue - cost, margin: revenue ? (revenue - cost) / revenue : 0,
    units: units._sum.qty ?? 0, aov: agg._count ? gross / agg._count : 0, upt: agg._count ? (units._sum.qty ?? 0) / agg._count : 0,
    discount: agg._sum.discountTotal ?? 0, discountRate: agg._sum.subtotal ? (agg._sum.discountTotal ?? 0) / agg._sum.subtotal : 0,
    returned, returnRate: revenue ? returned / revenue : 0,
  };
}

/** Daily revenue series (net of GST) bucketed by IST day. */
export async function dailySales(locationIds: string[] | null, r: Range) {
  const sales = await db.sale.findMany({ where: { ...locWhere(locationIds), createdAt: { gte: r.from, lt: r.to } }, select: { createdAt: true, total: true, taxTotal: true, costTotal: true } });
  const map = new Map<string, { revenue: number; profit: number; bills: number }>();
  for (let d = r.from; d < r.to; d = addDays(d, 1)) map.set(istDateKey(d), { revenue: 0, profit: 0, bills: 0 });
  for (const s of sales) {
    const k = istDateKey(s.createdAt);
    const m = map.get(k) ?? { revenue: 0, profit: 0, bills: 0 };
    m.revenue += s.total - s.taxTotal; m.profit += s.total - s.taxTotal - s.costTotal; m.bills++;
    map.set(k, m);
  }
  return [...map].map(([date, v]) => ({ date, label: new Date(`${date}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }), ...v }));
}

export type Dim = "category" | "product" | "size" | "colour" | "location" | "sku";

/** Sales breakdown by a dimension, from line items. */
export async function salesBy(dim: Dim, locationIds: string[] | null, r: Range, take = 20) {
  const items = await db.saleItem.findMany({
    where: { sale: { ...locWhere(locationIds), createdAt: { gte: r.from, lt: r.to } } },
    select: { qty: true, lineTotal: true, taxAmount: true, unitCost: true, discount: true, qtyReturned: true, sale: { select: { location: { select: { name: true } } } }, variant: { select: { id: true, sku: true, colour: true, size: true, product: { select: { id: true, name: true, category: { select: { name: true } } } } } } },
  });
  const map = new Map<string, { key: string; label: string; units: number; revenue: number; profit: number; discount: number; returned: number; href?: string }>();
  for (const i of items) {
    const v = i.variant;
    const [key, label, href] =
      dim === "category" ? [v.product.category.name, v.product.category.name] :
      dim === "product" ? [v.product.id, v.product.name, `/products/${v.product.id}`] :
      dim === "size" ? [v.size, `UK ${v.size}`] :
      dim === "colour" ? [v.colour, v.colour] :
      dim === "sku" ? [v.id, v.sku, `/products/${v.product.id}`] :
      [i.sale.location.name, i.sale.location.name];
    const m = map.get(key) ?? { key, label, units: 0, revenue: 0, profit: 0, discount: 0, returned: 0, href };
    const rev = i.lineTotal - i.taxAmount;
    m.units += i.qty; m.revenue += rev; m.profit += rev - i.unitCost * i.qty; m.discount += i.discount; m.returned += i.qtyReturned;
    map.set(key, m);
  }
  const rows = [...map.values()].sort((a, b) => b.revenue - a.revenue);
  return dim === "size" ? rows.sort((a, b) => Number(a.key) - Number(b.key)) : rows.slice(0, take);
}

/** Compare a period with the immediately preceding period of equal length. */
export async function periodComparison(locationIds: string[] | null, r: Range) {
  const len = r.to.getTime() - r.from.getTime();
  const prev = { from: new Date(r.from.getTime() - len), to: r.from };
  const [cur, before] = await Promise.all([salesKpis(locationIds, r), salesKpis(locationIds, prev)]);
  const growth = before.revenue ? (cur.revenue - before.revenue) / before.revenue : null;
  return { cur, before, growth };
}

/** Units sold per variant per location over the last N days (for slow/fast movers and turnover). */
export async function velocity(locationIds: string[] | null, days = 30) {
  const from = addDays(new Date(), -days);
  const rows = await db.saleItem.groupBy({ by: ["variantId"], where: { sale: { ...locWhere(locationIds), createdAt: { gte: from } } }, _sum: { qty: true } });
  return new Map(rows.map((r) => [r.variantId, r._sum.qty ?? 0]));
}

export const pct = (x: number | null | undefined, d = 1) => (x === null || x === undefined || !Number.isFinite(x) ? "—" : `${(x * 100).toFixed(d)}%`);
