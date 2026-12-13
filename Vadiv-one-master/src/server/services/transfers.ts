import type { Tx } from "../db";
import { UserError } from "../errors";
import { nextNumber } from "../numbering";
import { audit } from "../audit";
import { moveStock, reserveStock, releaseReservation } from "./inventory";
import { postJournal } from "./ledger";
import { notify } from "./notifications";
import { ACC } from "@/lib/constants";
import { slabRate } from "@/lib/money";

export async function createTransferTx(tx: Tx, p: { fromLocationId: string; toLocationId: string; type: "TRANSFER" | "REPLENISHMENT"; items: { variantId: string; qty: number }[]; notes?: string; userId: string | null; at?: Date }) {
  if (p.fromLocationId === p.toLocationId) throw new UserError("Source and destination must differ");
  const items = p.items.filter((i) => i.qty > 0);
  if (items.length === 0) throw new UserError("Add at least one item with quantity");
  for (const i of items) if (!Number.isInteger(i.qty)) throw new UserError("Quantities must be whole pairs");
  const t = await tx.stockTransfer.create({
    data: {
      number: await nextNumber(tx, p.type === "REPLENISHMENT" ? "REP" : "TRF", { date: p.at }),
      type: p.type, fromLocationId: p.fromLocationId, toLocationId: p.toLocationId, notes: p.notes, requestedById: p.userId,
      ...(p.at ? { createdAt: p.at } : {}),
      items: { create: items.map((i) => ({ variantId: i.variantId, qtyRequested: i.qty })) },
    },
    include: { toLocation: true },
  });
  if (!p.at) {
    await notify(tx, { type: "TRANSFER", title: `Stock request ${t.number} awaiting approval`, body: `${items.reduce((a, i) => a + i.qty, 0)} pairs for ${t.toLocation.name}`, link: `/inventory/transfers/${t.id}`, permission: "inventory.approve" });
    await audit(tx, p.userId, "CREATE", "StockTransfer", t.id, `Requested ${t.number}`);
  }
  return t;
}

export async function approveTransferTx(tx: Tx, id: string, approved: Record<string, number> | null, userId: string | null, at?: Date) {
  const t = await tx.stockTransfer.findUniqueOrThrow({ where: { id }, include: { items: true } });
  if (t.status !== "REQUESTED") throw new UserError("Only requested transfers can be approved");
  for (const item of t.items) {
    const qty = approved ? Math.max(0, Math.min(item.qtyRequested, Math.floor(approved[item.id] ?? 0))) : item.qtyRequested;
    await tx.stockTransferItem.update({ where: { id: item.id }, data: { qtyApproved: qty } });
    if (qty > 0) await reserveStock(tx, item.variantId, t.fromLocationId, qty, { refType: "StockTransfer", refId: t.id, userId });
  }
  await tx.stockTransfer.update({ where: { id }, data: { status: "APPROVED", approvedById: userId, approvedAt: at ?? new Date() } });
  if (!at) await audit(tx, userId, "APPROVE", "StockTransfer", id, `Approved ${t.number}`);
}

export async function rejectTransferTx(tx: Tx, id: string, userId: string | null) {
  const t = await tx.stockTransfer.findUniqueOrThrow({ where: { id }, include: { items: true } });
  if (!["REQUESTED", "APPROVED"].includes(t.status)) throw new UserError("Only open transfers can be rejected");
  if (t.status === "APPROVED") for (const i of t.items) if (i.qtyApproved > 0) await releaseReservation(tx, i.variantId, t.fromLocationId, i.qtyApproved, { refType: "StockTransfer", refId: t.id, userId });
  await tx.stockTransfer.update({ where: { id }, data: { status: t.status === "REQUESTED" ? "REJECTED" : "CANCELLED" } });
  await audit(tx, userId, "REJECT", "StockTransfer", id, `Rejected/cancelled ${t.number}`);
}

/** Dispatch: stock leaves the source. Company → franchise dispatches raise a wholesale invoice (franchise dues). */
export async function dispatchTransferTx(tx: Tx, id: string, p: { trackingRef?: string; userId: string | null; at?: Date }) {
  const at = p.at ?? new Date();
  const t = await tx.stockTransfer.findUniqueOrThrow({
    where: { id },
    include: { items: { include: { variant: { include: { product: { include: { taxClass: true } } } } } }, fromLocation: true, toLocation: { include: { franchise: true } } },
  });
  if (t.status !== "APPROVED") throw new UserError("Transfer must be approved before dispatch");
  let cost = 0, subtotal = 0, tax = 0;
  for (const i of t.items) {
    if (i.qtyApproved === 0) continue;
    await releaseReservation(tx, i.variantId, t.fromLocationId, i.qtyApproved, { refType: "StockTransfer", refId: t.id, userId: p.userId });
    const unitCost = t.fromLocation.type === "FRANCHISE_STORE" ? i.variant.product.wholesalePrice : i.variant.costPrice ?? i.variant.product.costPrice;
    await moveStock(tx, { variantId: i.variantId, locationId: t.fromLocationId, quantity: -i.qtyApproved, type: "TRANSFER_OUT", unitCost, refType: "StockTransfer", refId: t.id, userId: p.userId, at: p.at });
    await tx.stockTransferItem.update({ where: { id: i.id }, data: { qtyDispatched: i.qtyApproved } });
    cost += unitCost * i.qtyApproved;
    const w = i.variant.product.wholesalePrice;
    subtotal += w * i.qtyApproved;
    tax += Math.round((w * i.qtyApproved * slabRate(w, i.variant.product.taxClass)) / 100);
  }
  await tx.stockTransfer.update({ where: { id }, data: { status: "DISPATCHED", dispatchedAt: at, trackingRef: p.trackingRef } });

  const toFranchise = t.toLocation.type === "FRANCHISE_STORE" && t.toLocation.franchise && t.fromLocation.type !== "FRANCHISE_STORE";
  if (toFranchise && subtotal > 0) {
    const inv = await tx.franchiseInvoice.create({
      data: {
        number: await nextNumber(tx, "FINV", { date: at }), franchiseId: t.toLocation.franchise!.id, transferId: t.id, type: "STOCK",
        subtotal, tax, total: subtotal + tax, dueDate: new Date(at.getTime() + 30 * 86400000), createdAt: at,
      },
    });
    await postJournal(tx, {
      date: at, memo: `Wholesale to ${t.toLocation.name} (${t.number})`, refType: "FranchiseInvoice", refId: inv.id, locationId: t.fromLocationId, userId: p.userId,
      lines: [
        { code: ACC.AR_FRANCHISE, debit: subtotal + tax },
        { code: ACC.FRANCHISE_SALES, credit: subtotal },
        { code: ACC.GST_OUTPUT, credit: tax },
        { code: ACC.COGS, debit: cost },
        { code: ACC.INVENTORY, credit: cost },
      ],
    });
  }
  if (!p.at) {
    await notify(tx, { type: "TRANSFER", title: `${t.number} dispatched to ${t.toLocation.name}`, body: p.trackingRef ? `Tracking: ${p.trackingRef}` : undefined, link: `/inventory/transfers/${t.id}`, permission: "inventory.view", locationId: t.toLocationId });
    await audit(tx, p.userId, "DISPATCH", "StockTransfer", id, `Dispatched ${t.number}`);
  }
}

/** Receive at destination. Shortages are recorded as discrepancies and notified. */
export async function receiveTransferTx(tx: Tx, id: string, p: { received: Record<string, number> | null; note?: string; userId: string | null; at?: Date }) {
  const at = p.at ?? new Date();
  const t = await tx.stockTransfer.findUniqueOrThrow({
    where: { id },
    include: { items: { include: { variant: { include: { product: { include: { taxClass: true } } } } } }, toLocation: true, fromLocation: true, franchiseInvoice: true },
  });
  if (t.status !== "DISPATCHED") throw new UserError("Only dispatched transfers can be received");
  let shortage = 0, receivedValue = 0, shortageValue = 0;
  for (const i of t.items) {
    if (i.qtyDispatched === 0) continue;
    const qty = p.received ? Math.max(0, Math.min(i.qtyDispatched, Math.floor(p.received[i.id] ?? 0))) : i.qtyDispatched;
    const unit = t.toLocation.type === "FRANCHISE_STORE" ? i.variant.product.wholesalePrice : i.variant.costPrice ?? i.variant.product.costPrice;
    if (qty > 0) await moveStock(tx, { variantId: i.variantId, locationId: t.toLocationId, quantity: qty, type: "TRANSFER_IN", unitCost: unit, refType: "StockTransfer", refId: t.id, userId: p.userId, at: p.at });
    const short = i.qtyDispatched - qty;
    shortage += short;
    receivedValue += unit * qty;
    shortageValue += unit * short;
    await tx.stockTransferItem.update({ where: { id: i.id }, data: { qtyReceived: qty, discrepancy: short > 0 ? `${short} short. ${p.note ?? ""}`.trim() : null } });
  }
  await tx.stockTransfer.update({ where: { id }, data: { status: "RECEIVED", receivedAt: at } });

  // Franchise books: stock bought from Vadiv.
  if (t.franchiseInvoice) {
    const inv = t.franchiseInvoice;
    await postJournal(tx, {
      date: at, memo: `Stock received from Vadiv (${t.number})`, refType: "StockTransfer", refId: t.id, locationId: t.toLocationId, userId: p.userId,
      lines: [
        { code: ACC.INVENTORY, debit: receivedValue },
        { code: ACC.INVENTORY_LOSS, debit: shortageValue }, // transit shortage: raise a claim with Vadiv
        { code: ACC.GST_INPUT, debit: inv.tax },
        { code: ACC.AP_VADIV, credit: inv.total },
      ],
    });
  } else if (shortageValue > 0) {
    await postJournal(tx, { date: at, memo: `Transit shortage ${t.number}`, refType: "StockTransfer", refId: t.id, locationId: t.toLocationId, userId: p.userId, lines: [{ code: ACC.INVENTORY_LOSS, debit: shortageValue }, { code: ACC.INVENTORY, credit: shortageValue }] });
  }
  if (!p.at) {
    if (shortage > 0) await notify(tx, { type: "DISCREPANCY", severity: "WARNING", title: `${t.number}: ${shortage} pairs short on receipt`, body: p.note, link: `/inventory/transfers/${t.id}`, permission: "inventory.approve" });
    await audit(tx, p.userId, "RECEIVE", "StockTransfer", id, `Received ${t.number}${shortage ? ` with ${shortage} short` : ""}`);
  }
}
