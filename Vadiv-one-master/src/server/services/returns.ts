import type { Tx } from "../db";
import { UserError } from "../errors";
import { nextNumber } from "../numbering";
import { audit } from "../audit";
import { moveStock } from "./inventory";
import { postJournal, accountForPayment } from "./ledger";
import { ACC } from "@/lib/constants";
import { notify } from "./notifications";

export type ReturnInput = {
  saleId: string;
  items: { saleItemId: string; qty: number; condition: "SELLABLE" | "QUARANTINE" | "DAMAGED" }[];
  reason: string;
  resolution: "REFUND" | "STORE_CREDIT" | "EXCHANGE";
  refundMethod?: string;
  notes?: string;
  userId: string | null;
  windowDays: number;
  overrideWindow?: boolean;
  at?: Date;
};

/** Refund value for returning `qty` of a sale line: proportional to what the customer actually paid. */
export function lineRefund(line: { qty: number; lineTotal: number; taxAmount: number; unitCost: number }, qty: number) {
  return {
    amount: Math.round((line.lineTotal * qty) / line.qty),
    tax: Math.round((line.taxAmount * qty) / line.qty),
    cost: line.unitCost * qty,
  };
}

export async function createReturnTx(tx: Tx, input: ReturnInput) {
  const at = input.at ?? new Date();
  const sale = await tx.sale.findUnique({ where: { id: input.saleId }, include: { items: true, location: true } });
  if (!sale) throw new UserError("Original invoice not found");
  const ageDays = (at.getTime() - sale.createdAt.getTime()) / 86400000;
  if (ageDays > input.windowDays && !input.overrideWindow) throw new UserError(`Return window of ${input.windowDays} days has passed. Manager approval required.`);
  const items = input.items.filter((i) => i.qty > 0);
  if (items.length === 0) throw new UserError("Select at least one item to return");
  if (!input.reason) throw new UserError("Return reason is required");
  if (input.resolution !== "REFUND" && !sale.customerId) throw new UserError("Store credit / exchange needs a registered customer on the invoice");

  let amount = 0, tax = 0, costBack = 0, costLost = 0;
  const rows: { saleItemId: string; variantId: string; qty: number; condition: string; amount: number }[] = [];
  for (const it of items) {
    const line = sale.items.find((l) => l.id === it.saleItemId);
    if (!line) throw new UserError("Item does not belong to this invoice");
    if (!Number.isInteger(it.qty) || it.qty > line.qty - line.qtyReturned) throw new UserError("Return quantity exceeds quantity still returnable on this invoice");
    const r = lineRefund(line, it.qty);
    amount += r.amount; tax += r.tax;
    if (it.condition === "DAMAGED") costLost += r.cost; else costBack += r.cost;
    rows.push({ saleItemId: line.id, variantId: line.variantId, qty: it.qty, condition: it.condition, amount: r.amount });
    // Guarded increment prevents two concurrent returns over-returning the same line.
    const u = await tx.saleItem.updateMany({ where: { id: line.id, qtyReturned: { lte: line.qty - it.qty } }, data: { qtyReturned: { increment: it.qty } } });
    if (u.count !== 1) throw new UserError("This item was already returned");
  }

  const number = await nextNumber(tx, "RET", { location: sale.location.code, date: at });
  const ret = await tx.return.create({
    data: {
      number, saleId: sale.id, customerId: sale.customerId, locationId: sale.locationId,
      reason: input.reason, resolution: input.resolution,
      refundMethod: input.resolution === "REFUND" ? input.refundMethod ?? "CASH" : "STORE_CREDIT",
      amount, taxAmount: tax, costAmount: costBack + costLost, notes: input.notes, createdById: input.userId, createdAt: at,
      items: { create: rows },
    },
  });

  for (const r of rows) {
    await moveStock(tx, {
      variantId: r.variantId, locationId: sale.locationId, quantity: r.qty, type: "CUSTOMER_RETURN",
      bucket: r.condition === "SELLABLE" ? "ON_HAND" : r.condition === "DAMAGED" ? "DAMAGED" : "QUARANTINE",
      refType: "Return", refId: ret.id, reason: input.reason, userId: input.userId, at: input.at,
    });
  }

  const fresh = await tx.saleItem.findMany({ where: { saleId: sale.id } });
  const fully = fresh.every((l) => l.qtyReturned >= l.qty);
  await tx.sale.update({ where: { id: sale.id }, data: { status: fully ? "RETURNED" : "PARTIALLY_RETURNED" } });

  let creditAccount: string = ACC.STORE_CREDIT;
  if (input.resolution === "REFUND") creditAccount = accountForPayment(input.refundMethod ?? "CASH");
  else await tx.customer.update({ where: { id: sale.customerId! }, data: { storeCredit: { increment: amount } } });

  await postJournal(tx, {
    date: at, memo: `Return ${number} against ${sale.number}`, refType: "Return", refId: ret.id, locationId: sale.locationId, userId: input.userId,
    lines: [
      { code: ACC.SALES_RETURNS, debit: amount - tax },
      { code: ACC.GST_OUTPUT, debit: tax },
      { code: creditAccount, credit: amount },
      { code: ACC.INVENTORY, debit: costBack },
      { code: ACC.INVENTORY_LOSS, debit: costLost },
      { code: ACC.COGS, credit: costBack + costLost },
    ],
  });
  if (!input.at) {
    await audit(tx, input.userId, "CREATE", "Return", ret.id, `Return ${number} (${input.resolution}) ₹${(amount / 100).toFixed(2)} on ${sale.number}`);
    await notify(tx, { type: "RETURN", title: `Return ${number} at ${sale.location.name}`, body: `${input.reason} · ₹${(amount / 100).toFixed(2)}`, link: `/sales/returns`, permission: "sales.approve", locationId: sale.locationId });
  }
  return ret;
}

/** Move quarantined pairs after inspection to sellable or damaged. */
export async function resolveInspection(tx: Tx, p: { variantId: string; locationId: string; qty: number; outcome: "SELLABLE" | "DAMAGED"; userId: string }) {
  await moveStock(tx, { variantId: p.variantId, locationId: p.locationId, quantity: -p.qty, bucket: "QUARANTINE", type: "INSPECTION", reason: `Inspected → ${p.outcome}`, userId: p.userId, refType: "Inspection" });
  await moveStock(tx, { variantId: p.variantId, locationId: p.locationId, quantity: p.qty, bucket: p.outcome === "SELLABLE" ? "ON_HAND" : "DAMAGED", type: "INSPECTION", reason: "Inspection result", userId: p.userId, refType: "Inspection" });
  if (p.outcome === "DAMAGED") {
    const v = await tx.productVariant.findUniqueOrThrow({ where: { id: p.variantId }, include: { product: true } });
    const loc = await tx.location.findUniqueOrThrow({ where: { id: p.locationId } });
    const unit = loc.type === "FRANCHISE_STORE" ? v.product.wholesalePrice : v.costPrice ?? v.product.costPrice;
    await postJournal(tx, { memo: `Inspection write-off ${v.sku}`, refType: "Inspection", locationId: p.locationId, userId: p.userId, lines: [{ code: ACC.INVENTORY_LOSS, debit: unit * p.qty }, { code: ACC.INVENTORY, credit: unit * p.qty }] });
  }
}
