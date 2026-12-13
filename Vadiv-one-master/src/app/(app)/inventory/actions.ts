"use server";
import { z } from "zod";
import { inTx, db } from "@/server/db";
import { requirePermission, assertLocationAccess, getCurrentUser } from "@/server/auth";
import { run, str, int, type ActionState } from "@/server/action";
import { UserError } from "@/server/errors";
import { createTransferTx, approveTransferTx, rejectTransferTx, dispatchTransferTx, receiveTransferTx } from "@/server/services/transfers";
import { adjustStockTx, postStockCountTx } from "@/server/services/finance";
import { resolveInspection } from "@/server/services/returns";
import { nextNumber } from "@/server/numbering";
import { audit } from "@/server/audit";
import { redirect } from "next/navigation";

const itemsSchema = z.array(z.object({ variantId: z.string().min(1), qty: z.number().int().positive() })).min(1);

/** Used by the low-stock popup: replenishment request from the user's store to the central warehouse. */
export async function requestReplenishmentAction(items: { variantId: string; qty: number }[]): Promise<{ error?: string; message?: string }> {
  const r = await run(async () => {
    const user = await requirePermission("inventory.create");
    if (!user.locationId) throw new UserError("Your account is not linked to a store");
    const parsed = itemsSchema.parse(items);
    const wh = await db.location.findFirst({ where: { type: "CENTRAL_WAREHOUSE", status: "ACTIVE" } });
    if (!wh) throw new UserError("No central warehouse configured");
    const t = await inTx((tx) => createTransferTx(tx, { fromLocationId: wh.id, toLocationId: user.locationId!, type: "REPLENISHMENT", items: parsed, userId: user.id, notes: "Requested from low-stock alert" }));
    await db.user.update({ where: { id: user.id }, data: { lowStockAckAt: new Date() } });
    return `Replenishment request ${t.number} sent for approval`;
  }, "/inventory");
  return { error: r?.error, message: r?.message };
}

export async function ackLowStockAction() {
  const user = await getCurrentUser();
  if (user) await db.user.update({ where: { id: user.id }, data: { lowStockAckAt: new Date() } });
}

export async function createTransferAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const r = await run(async () => {
    const user = await requirePermission("inventory.create");
    const from = str(fd, "fromLocationId"), to = str(fd, "toLocationId");
    await assertLocationAccess(user, to).catch(() => assertLocationAccess(user, from));
    const items = itemsSchema.parse(JSON.parse(str(fd, "items") || "[]"));
    const t = await inTx((tx) => createTransferTx(tx, { fromLocationId: from, toLocationId: to, type: str(fd, "type") === "REPLENISHMENT" ? "REPLENISHMENT" : "TRANSFER", items, notes: str(fd, "notes"), userId: user.id }));
    id = t.id;
  }, "/inventory");
  if (r?.ok) redirect(`/inventory/transfers/${id}`);
  return r;
}

export async function transferStepAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const id = str(fd, "id"), step = str(fd, "step");
    const t = await db.stockTransfer.findUniqueOrThrow({ where: { id } });
    const qtys = Object.fromEntries([...fd.entries()].filter(([k]) => k.startsWith("q_")).map(([k, v]) => [k.slice(2), Number(v)]));
    if (step === "approve" || step === "reject") {
      const user = await requirePermission("inventory.approve");
      if (step === "approve") await inTx((tx) => approveTransferTx(tx, id, Object.keys(qtys).length ? qtys : null, user.id));
      else await inTx((tx) => rejectTransferTx(tx, id, user.id));
      return step === "approve" ? "Approved and stock reserved" : "Rejected";
    }
    if (step === "dispatch") {
      const user = await requirePermission("inventory.edit");
      await assertLocationAccess(user, t.fromLocationId);
      await inTx((tx) => dispatchTransferTx(tx, id, { trackingRef: str(fd, "trackingRef") || undefined, userId: user.id }));
      return "Dispatched";
    }
    if (step === "receive") {
      const user = await requirePermission("inventory.edit");
      await assertLocationAccess(user, t.toLocationId);
      await inTx((tx) => receiveTransferTx(tx, id, { received: Object.keys(qtys).length ? qtys : null, note: str(fd, "note"), userId: user.id }));
      return "Received into stock";
    }
    throw new UserError("Unknown step");
  }, "/inventory");
}

export async function adjustStockAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("inventory.edit");
    const locationId = str(fd, "locationId");
    await assertLocationAccess(user, locationId);
    const variant = await db.productVariant.findFirst({ where: { OR: [{ sku: str(fd, "code") }, { barcode: str(fd, "code") }] } });
    if (!variant) throw new UserError("SKU / barcode not found");
    const mode = str(fd, "mode");
    const qty = int(fd, "quantity");
    if (qty === 0) throw new UserError("Quantity cannot be zero");
    if (mode !== "DAMAGE" && Math.abs(qty) > 20) await requirePermission("inventory.approve"); // large corrections need approval rights
    await inTx((tx) => adjustStockTx(tx, { variantId: variant.id, locationId, quantity: qty, bucket: "ON_HAND", reason: str(fd, "reason"), type: mode === "DAMAGE" ? "DAMAGE" : "ADJUSTMENT", userId: user.id }));
    return `Recorded ${mode === "DAMAGE" ? "damage" : "adjustment"} for ${variant.sku}`;
  }, "/inventory");
}

export async function inspectionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("inventory.edit");
    const locationId = str(fd, "locationId");
    await assertLocationAccess(user, locationId);
    const outcome = str(fd, "outcome") === "DAMAGED" ? "DAMAGED" : "SELLABLE";
    await inTx((tx) => resolveInspection(tx, { variantId: str(fd, "variantId"), locationId, qty: int(fd, "qty", 1), outcome, userId: user.id }));
    return `Inspection recorded: ${outcome.toLowerCase()}`;
  }, "/inventory");
}

export async function setStockParamsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("inventory.edit");
    const id = str(fd, "id");
    const lvl = await db.stockLevel.findUniqueOrThrow({ where: { id } });
    await assertLocationAccess(user, lvl.locationId);
    const min = str(fd, "minLevel");
    await db.stockLevel.update({ where: { id }, data: { minLevel: min === "" ? null : Math.max(0, int(fd, "minLevel")), binId: str(fd, "binId") || null } });
    await audit(db, user.id, "UPDATE", "StockLevel", id, `Set min level ${min || "default"} / bin`);
    return "Saved";
  }, "/inventory");
}

export async function createCountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const r = await run(async () => {
    const user = await requirePermission("inventory.create");
    const locationId = str(fd, "locationId");
    await assertLocationAccess(user, locationId);
    const categoryId = str(fd, "categoryId");
    const levels = await db.stockLevel.findMany({ where: { locationId, ...(categoryId ? { variant: { product: { categoryId } } } : {}) } });
    if (!levels.length) throw new UserError("No stock records at this location to count");
    const c = await inTx(async (tx) => tx.stockCount.create({
      data: { number: await nextNumber(tx, "CNT"), locationId, notes: str(fd, "notes"), createdById: user.id, items: { create: levels.map((l) => ({ variantId: l.variantId, systemQty: l.onHand })) } },
    }));
    id = c.id;
  }, "/inventory/counts");
  if (r?.ok) redirect(`/inventory/counts/${id}`);
  return r;
}

export async function saveCountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("inventory.edit");
    const c = await db.stockCount.findUniqueOrThrow({ where: { id: str(fd, "id") } });
    await assertLocationAccess(user, c.locationId);
    if (c.status !== "OPEN") throw new UserError("Count already posted");
    // Barcode scan mode: each scan increments the counted quantity by one.
    const scan = str(fd, "scan");
    if (scan) {
      const v = await db.productVariant.findFirst({ where: { OR: [{ barcode: scan }, { sku: scan }] } });
      if (!v) throw new UserError(`Barcode ${scan} not found`);
      const item = await db.stockCountItem.findUnique({ where: { countId_variantId: { countId: c.id, variantId: v.id } } });
      if (item) await db.stockCountItem.update({ where: { id: item.id }, data: { countedQty: (item.countedQty ?? 0) + 1 } });
      else await db.stockCountItem.create({ data: { countId: c.id, variantId: v.id, systemQty: 0, countedQty: 1 } });
      return `Scanned ${v.sku}`;
    }
    for (const [k, v] of fd.entries()) {
      if (!k.startsWith("c_") || v === "") continue;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0) throw new UserError("Counted quantities must be whole numbers ≥ 0");
      await db.stockCountItem.update({ where: { id: k.slice(2) }, data: { countedQty: n } });
    }
    if (str(fd, "post") === "1") {
      await requirePermission("inventory.approve");
      await inTx((tx) => postStockCountTx(tx, c.id, user.id));
      await audit(db, user.id, "POST", "StockCount", c.id, `Posted count ${c.number}`);
      return "Count posted; differences adjusted";
    }
    return "Counts saved";
  }, "/inventory/counts");
}
