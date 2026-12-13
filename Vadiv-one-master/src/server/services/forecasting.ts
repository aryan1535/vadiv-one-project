import { db } from "../db";
import type { Prisma } from "@prisma/client";
import { addDays, istDateKey, istStartOfDay } from "@/lib/money";
import { buildSeries, forecastDaily, MODEL_VERSION, reorderSuggestion, selectMethod, stdDev, stockoutRisk, type Series } from "@/lib/forecast";
import { SELLING_TYPES } from "@/lib/constants";

const STORE_LEAD_DAYS = 4; // warehouse → store replenishment
const REVIEW_DAYS = 7;
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/**
 * Generate and store a forecast run.
 *  1. Pull the ON_HAND ledger for every selling location.
 *  2. Rebuild daily sales, marking stockout days as censored.
 *  3. Back-test baseline methods per SKU-store and keep the best.
 *  4. Project 7/30/60/90-day demand and lead-time-aware replenishment.
 *  5. Aggregate a network row at the central warehouse for purchasing / production.
 */
export async function runForecast(opts: { asOf?: Date; historyDays?: number; userId?: string | null; notes?: string } = {}) {
  const asOf = opts.asOf ?? new Date();
  const historyDays = opts.historyDays ?? 112;
  const todayKey = istDateKey(asOf);
  const start = addDays(istStartOfDay(todayKey), -historyDays);
  const dayKeys = Array.from({ length: historyDays }, (_, i) => istDateKey(addDays(start, i)));
  const startDow = new Date(`${dayKeys[0]}T12:00:00+05:30`).getUTCDay();

  const stores = await db.location.findMany({ where: { type: { in: SELLING_TYPES as string[] }, status: "ACTIVE" } });
  const warehouse = await db.location.findFirst({ where: { type: "CENTRAL_WAREHOUSE" } });
  const levels = await db.stockLevel.findMany({
    where: { locationId: { in: [...stores.map((s) => s.id), ...(warehouse ? [warehouse.id] : [])] } },
    include: { variant: { include: { product: true } } },
  });
  const txns = await db.inventoryTransaction.findMany({
    where: { bucket: "ON_HAND", createdAt: { gte: start }, locationId: { in: stores.map((s) => s.id) } },
    select: { variantId: true, locationId: true, quantity: true, type: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  const byKey = new Map<string, typeof txns>();
  for (const t of txns) {
    const k = `${t.variantId}:${t.locationId}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k)!.push(t);
  }

  // Inbound: dispatched transfers + open purchase orders.
  const transit = await db.stockTransferItem.findMany({ where: { transfer: { status: "DISPATCHED" } }, select: { variantId: true, qtyDispatched: true, transfer: { select: { toLocationId: true } } } });
  const inbound = new Map<string, number>();
  for (const t of transit) inbound.set(`${t.variantId}:${t.transfer.toLocationId}`, (inbound.get(`${t.variantId}:${t.transfer.toLocationId}`) ?? 0) + t.qtyDispatched);
  const openPo = await db.purchaseOrderItem.findMany({ where: { variantId: { not: null }, po: { status: { in: ["APPROVED", "PARTIALLY_RECEIVED"] } } }, select: { variantId: true, qty: true, qtyReceived: true } });
  const poInbound = new Map<string, number>();
  for (const p of openPo) poInbound.set(p.variantId!, (poInbound.get(p.variantId!) ?? 0) + Math.max(0, p.qty - p.qtyReceived));
  const openProd = await db.productionOrderItem.findMany({ where: { order: { status: { in: ["PLANNED", "IN_PROGRESS", "QC"] } } }, select: { variantId: true, qtyPlanned: true } });
  for (const p of openProd) poInbound.set(p.variantId, (poInbound.get(p.variantId) ?? 0) + p.qtyPlanned);

  const run = await db.forecastRun.create({ data: { modelVersion: MODEL_VERSION, asOf, historyDays, notes: opts.notes, createdById: opts.userId ?? null } });
  const items: Prisma.ForecastItemCreateManyInput[] = [];
  const network = new Map<string, { rate: number; varSum: number; available: number; sold: number; observed: number }>();

  for (const lvl of levels) {
    if (!stores.some((s) => s.id === lvl.locationId)) continue;
    const key = `${lvl.variantId}:${lvl.locationId}`;
    const all = byKey.get(key) ?? [];
    const before = all.filter((t) => t.createdAt < istStartOfDay(todayKey));
    const after = all.filter((t) => t.createdAt >= istStartOfDay(todayKey));
    // Opening balance at `start` = today's balance minus every change since `start`.
    const opening = lvl.onHand - sum(before.map((t) => t.quantity)) - sum(after.map((t) => t.quantity));
    const series: Series = buildSeries(before, dayKeys, (d) => istDateKey(d), opening);
    const obs = series.filter((v): v is number => v !== null);
    const totalSold = sum(obs);
    const available = Math.max(0, lvl.onHand - lvl.reserved);
    if (totalSold === 0 && available === 0) continue;

    const sel = selectMethod(series, startDow);
    const daily = forecastDaily(series, sel.method, 90, startDow);
    const rate = sum(daily.slice(0, 30)) / 30;
    const provisional = obs.length < 42 || totalSold < 5 || !sel.validated;
    const inb = inbound.get(key) ?? 0;
    const sugg = reorderSuggestion({ dailyRate: rate, dailyStd: stdDev(series), leadTimeDays: STORE_LEAD_DAYS, reviewDays: REVIEW_DAYS, available, inbound: inb, minStock: lvl.minLevel ?? lvl.variant.product.minStock });
    const cover = rate > 0 ? available / rate : null;
    items.push({
      runId: run.id, variantId: lvl.variantId, locationId: lvl.locationId, method: sel.method, dailyRate: rate,
      d7: sum(daily.slice(0, 7)), d30: sum(daily.slice(0, 30)), d60: sum(daily.slice(0, 60)), d90: sum(daily),
      mae: sel.mae, wape: sel.wape, bias: sel.bias, observedDays: obs.length, totalSold, provisional,
      available, inbound: inb, suggestedQty: sugg.suggested, daysOfCover: cover, stockoutRisk: stockoutRisk(cover, STORE_LEAD_DAYS),
    });
    const n = network.get(lvl.variantId) ?? { rate: 0, varSum: 0, available: 0, sold: 0, observed: 0 };
    n.rate += rate; n.varSum += stdDev(series) ** 2; n.available += lvl.onHand; n.sold += totalSold; n.observed = Math.max(n.observed, obs.length);
    network.set(lvl.variantId, n);
  }

  // Network (company-wide) row at the central warehouse: drives purchasing and production.
  if (warehouse) {
    for (const lvl of levels.filter((l) => l.locationId === warehouse.id)) {
      const n = network.get(lvl.variantId) ?? { rate: 0, varSum: 0, available: 0, sold: 0, observed: 0 };
      if (n.rate === 0 && lvl.onHand === 0) continue;
      const available = Math.max(0, lvl.onHand - lvl.reserved) + n.available;
      const inb = poInbound.get(lvl.variantId) ?? 0;
      const lead = lvl.variant.product.leadTimeDays;
      const sugg = reorderSuggestion({ dailyRate: n.rate, dailyStd: Math.sqrt(n.varSum), leadTimeDays: lead, reviewDays: REVIEW_DAYS, available, inbound: inb, minStock: 0 });
      const cover = n.rate > 0 ? available / n.rate : null;
      items.push({
        runId: run.id, variantId: lvl.variantId, locationId: warehouse.id, method: "NETWORK_SUM", dailyRate: n.rate,
        d7: n.rate * 7, d30: n.rate * 30, d60: n.rate * 60, d90: n.rate * 90, mae: null, wape: null, bias: null,
        observedDays: n.observed, totalSold: n.sold, provisional: n.observed < 42 || n.sold < 5,
        available, inbound: inb, suggestedQty: sugg.suggested, daysOfCover: cover, stockoutRisk: stockoutRisk(cover, lead),
      });
    }
  }
  if (items.length) await db.forecastItem.createMany({ data: items });
  return { run, count: items.length };
}

export async function latestRun() {
  return db.forecastRun.findFirst({ orderBy: { createdAt: "desc" } });
}
