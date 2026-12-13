import type { Tx } from "../db";
import { UserError } from "../errors";
import type { InventoryTxType, StockBucket } from "@/lib/constants";
import { notify } from "./notifications";

const BUCKET_FIELD: Record<StockBucket, "onHand" | "reserved" | "damaged" | "quarantine"> = {
  ON_HAND: "onHand",
  RESERVED: "reserved",
  DAMAGED: "damaged",
  QUARANTINE: "quarantine",
};

export type MoveInput = {
  variantId: string;
  locationId: string;
  quantity: number; // signed
  type: InventoryTxType;
  bucket?: StockBucket;
  unitCost?: number;
  refType?: string;
  refId?: string;
  reason?: string;
  userId?: string | null;
  allowNegative?: boolean;
  at?: Date; // only used by the demo seed to back-date history
};

async function ensureLevel(tx: Tx, variantId: string, locationId: string) {
  return tx.stockLevel.upsert({
    where: { variantId_locationId: { variantId, locationId } },
    create: { variantId, locationId },
    update: {},
  });
}

/**
 * The only way stock quantities change. Atomically updates StockLevel and appends an
 * immutable InventoryTransaction. Decrements use a guarded conditional update so two
 * concurrent sales can never take the same pair (no negative stock).
 */
export async function moveStock(tx: Tx, m: MoveInput): Promise<number> {
  if (!Number.isInteger(m.quantity) || m.quantity === 0) throw new UserError("Stock movement quantity must be a non-zero whole number");
  const bucket = m.bucket ?? "ON_HAND";
  const field = BUCKET_FIELD[bucket];
  await ensureLevel(tx, m.variantId, m.locationId);

  if (m.quantity < 0 && !m.allowNegative) {
    const need = -m.quantity;
    // For sellable stock, reserved pairs are not available to take.
    const res =
      bucket === "ON_HAND"
        ? await tx.$executeRaw`UPDATE "StockLevel" SET "onHand" = "onHand" - ${need}
             WHERE "variantId" = ${m.variantId} AND "locationId" = ${m.locationId} AND "onHand" - "reserved" >= ${need}`
        : await tx.stockLevel.updateMany({
            where: { variantId: m.variantId, locationId: m.locationId, [field]: { gte: need } },
            data: { [field]: { decrement: need } },
          }).then((r) => r.count);
    if (res !== 1) {
      const v = await tx.productVariant.findUnique({ where: { id: m.variantId }, select: { sku: true } });
      const loc = await tx.location.findUnique({ where: { id: m.locationId }, select: { name: true } });
      throw new UserError(`Insufficient ${bucket === "ON_HAND" ? "available" : bucket.toLowerCase()} stock for ${v?.sku ?? m.variantId} at ${loc?.name ?? "location"}`);
    }
  } else {
    await tx.stockLevel.update({
      where: { variantId_locationId: { variantId: m.variantId, locationId: m.locationId } },
      data: { [field]: { increment: m.quantity } },
    });
  }

  const level = await tx.stockLevel.findUniqueOrThrow({ where: { variantId_locationId: { variantId: m.variantId, locationId: m.locationId } } });
  const balanceAfter = level[field];
  await tx.inventoryTransaction.create({
    data: {
      type: m.type,
      variantId: m.variantId,
      locationId: m.locationId,
      bucket,
      quantity: m.quantity,
      balanceAfter,
      unitCost: m.unitCost ?? 0,
      refType: m.refType,
      refId: m.refId,
      reason: m.reason,
      userId: m.userId ?? null,
      ...(m.at ? { createdAt: m.at } : {}),
    },
  });
  if (bucket === "ON_HAND" && m.quantity < 0 && !m.at) await checkLowStock(tx, m.variantId, m.locationId);
  return balanceAfter;
}

/** Reserve sellable stock (e.g. approved transfer awaiting dispatch). */
export async function reserveStock(tx: Tx, variantId: string, locationId: string, qty: number, ref: { refType: string; refId: string; userId?: string | null }) {
  await ensureLevel(tx, variantId, locationId);
  const n = await tx.$executeRaw`UPDATE "StockLevel" SET "reserved" = "reserved" + ${qty}
    WHERE "variantId" = ${variantId} AND "locationId" = ${locationId} AND "onHand" - "reserved" >= ${qty}`;
  if (n !== 1) {
    const v = await tx.productVariant.findUnique({ where: { id: variantId }, select: { sku: true } });
    throw new UserError(`Not enough available stock to reserve ${qty} of ${v?.sku}`);
  }
  const level = await tx.stockLevel.findUniqueOrThrow({ where: { variantId_locationId: { variantId, locationId } } });
  await tx.inventoryTransaction.create({
    data: { type: "RESERVE", variantId, locationId, bucket: "RESERVED", quantity: qty, balanceAfter: level.reserved, ...ref },
  });
}

export async function releaseReservation(tx: Tx, variantId: string, locationId: string, qty: number, ref: { refType: string; refId: string; userId?: string | null }) {
  const r = await tx.stockLevel.updateMany({ where: { variantId, locationId, reserved: { gte: qty } }, data: { reserved: { decrement: qty } } });
  if (r.count !== 1) throw new UserError("Reservation is inconsistent; cannot release");
  const level = await tx.stockLevel.findUniqueOrThrow({ where: { variantId_locationId: { variantId, locationId } } });
  await tx.inventoryTransaction.create({
    data: { type: "RELEASE", variantId, locationId, bucket: "RESERVED", quantity: -qty, balanceAfter: level.reserved, ...ref },
  });
}

/** Effective minimum level for a stock row. */
export function minLevelFor(level: { minLevel: number | null }, product: { minStock: number }) {
  return level.minLevel ?? product.minStock;
}

export async function checkLowStock(tx: Tx, variantId: string, locationId: string) {
  const level = await tx.stockLevel.findUnique({
    where: { variantId_locationId: { variantId, locationId } },
    include: { variant: { include: { product: true } }, location: true },
  });
  if (!level) return;
  const min = minLevelFor(level, level.variant.product);
  const available = level.onHand - level.reserved;
  if (available <= min) {
    const today = new Date().toISOString().slice(0, 10);
    await notify(tx, {
      type: available <= 0 ? "STOCKOUT" : "LOW_STOCK",
      severity: available <= 0 ? "CRITICAL" : "WARNING",
      title: `${available <= 0 ? "Stockout" : "Low stock"}: ${level.variant.sku} at ${level.location.name}`,
      body: `${level.variant.product.name} ${level.variant.colour} UK ${level.variant.size}: ${available} available (minimum ${min}).`,
      link: `/inventory?location=${locationId}&low=1`,
      permission: "inventory.view",
      locationId,
      dedupeKey: `lowstock:${variantId}:${locationId}:${today}`,
    });
  }
}

/** Pairs dispatched toward a location but not yet received. */
export async function inTransitTo(tx: Tx, locationId?: string) {
  const items = await tx.stockTransferItem.findMany({
    where: { transfer: { status: "DISPATCHED", ...(locationId ? { toLocationId: locationId } : {}) } },
    select: { variantId: true, qtyDispatched: true, transfer: { select: { toLocationId: true } } },
  });
  const map = new Map<string, number>();
  for (const i of items) {
    const k = `${i.variantId}:${i.transfer.toLocationId}`;
    map.set(k, (map.get(k) ?? 0) + i.qtyDispatched);
  }
  return map;
}
