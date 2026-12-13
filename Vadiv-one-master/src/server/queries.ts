import "server-only";
import { db } from "./db";
import { allowedLocationIds, type CurrentUser } from "./auth";
import { minLevelFor } from "./services/inventory";

/** Locations the user can see, optionally restricted to types. */
export async function userLocations(user: CurrentUser, types?: readonly string[]) {
  const allowed = await allowedLocationIds(user);
  return db.location.findMany({
    where: { ...(allowed ? { id: { in: allowed } } : {}), ...(types ? { type: { in: [...types] } } : {}) },
    orderBy: [{ type: "asc" }, { name: "asc" }],
  });
}

export async function lowStock(locationIds: string[] | null) {
  const levels = await db.stockLevel.findMany({
    where: locationIds ? { locationId: { in: locationIds } } : { location: { type: { in: ["COMPANY_STORE", "FRANCHISE_STORE", "CENTRAL_WAREHOUSE"] } } },
    include: { variant: { include: { product: { include: { category: true } } } }, location: true },
  });
  return levels
    .map((l) => ({ ...l, available: l.onHand - l.reserved, min: minLevelFor(l, l.variant.product) }))
    .filter((l) => l.available <= l.min && l.variant.active && l.variant.product.status === "ACTIVE")
    .sort((a, b) => a.available - b.available);
}

/** Latest forecast item per variant at a location (for "expected demand" columns). */
export async function latestForecastMap(locationId: string) {
  const run = await db.forecastRun.findFirst({ orderBy: { createdAt: "desc" } });
  if (!run) return new Map<string, { d7: number; d30: number; suggestedQty: number; provisional: boolean }>();
  const items = await db.forecastItem.findMany({ where: { runId: run.id, locationId } });
  return new Map(items.map((i) => [i.variantId, i]));
}

export function pageParams(sp: Record<string, string | string[] | undefined>, pageSize = 25) {
  const page = Math.max(1, Number(sp.page ?? 1) || 1);
  return { page, take: pageSize, skip: (page - 1) * pageSize, pageSize };
}

export const sp1 = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
