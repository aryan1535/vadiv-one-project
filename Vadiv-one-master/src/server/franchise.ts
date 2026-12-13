import "server-only";
import { db } from "./db";
import { salesKpis } from "./analytics";
import { profitAndLoss } from "./services/finance";
import { lowStock } from "./queries";
import { addDays, istDateKey, istStartOfDay } from "@/lib/money";

/** Performance metrics for one store location (franchise or company-owned). */
export async function storeMetrics(locationId: string, monthlyTarget: number) {
  const now = new Date();
  const todayKey = istDateKey(now);
  const monthStart = istStartOfDay(`${todayKey.slice(0, 7)}-01`);
  const d30 = { from: addDays(now, -30), to: now }, prev30 = { from: addDays(now, -60), to: addDays(now, -30) };
  const [today, mtd, k30, kPrev, levels, low, pl, staff, attendance, cogs90, lastCount, expenses] = await Promise.all([
    salesKpis([locationId], { from: istStartOfDay(todayKey), to: addDays(istStartOfDay(todayKey), 1) }),
    salesKpis([locationId], { from: monthStart, to: now }), salesKpis([locationId], d30), salesKpis([locationId], prev30),
    db.stockLevel.findMany({ where: { locationId }, include: { variant: { include: { product: true } } } }),
    lowStock([locationId]), profitAndLoss({ locationIds: [locationId], from: d30.from, to: d30.to }),
    db.employee.count({ where: { locationId, status: { not: "EXITED" } } }),
    db.attendance.groupBy({ by: ["status"], where: { date: todayKey, employee: { locationId } }, _count: true }),
    db.inventoryTransaction.aggregate({ where: { locationId, type: { in: ["POS_SALE", "ONLINE_SALE"] }, createdAt: { gte: addDays(now, -90) } }, _sum: { quantity: true } }),
    db.stockCount.findFirst({ where: { locationId, status: "POSTED" }, orderBy: { postedAt: "desc" }, include: { items: true } }),
    db.expense.aggregate({ where: { locationId, date: { gte: d30.from } }, _sum: { amount: true } }),
  ]);
  const units = levels.reduce((a, l) => a + l.onHand, 0);
  const sold90 = -(cogs90._sum.quantity ?? 0);
  const counted = lastCount?.items.filter((i) => i.countedQty !== null) ?? [];
  return {
    today, mtd, k30, growth: kPrev.revenue ? (k30.revenue - kPrev.revenue) / kPrev.revenue : null,
    target: monthlyTarget, achievement: monthlyTarget ? mtd.revenue / monthlyTarget : null,
    units, skus: levels.filter((l) => l.onHand > 0).length, low, stockouts: low.filter((l) => l.available <= 0).length,
    turnover: units ? (sold90 * 4) / units : null, // annualised units sold / units on hand
    daysOfInventory: sold90 ? units / (sold90 / 90) : null,
    netProfit30: pl.netProfit, grossProfit30: pl.grossProfit, expenses30: expenses._sum.amount ?? 0,
    staff, present: attendance.find((a) => a.status === "PRESENT")?._count ?? 0,
    productivity: staff ? k30.revenue / staff : null,
    inventoryAccuracy: counted.length ? counted.filter((i) => i.countedQty === i.systemQty).length / counted.length : null,
  };
}
