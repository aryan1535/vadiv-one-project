import type { Tx } from "../db";
import { UserError } from "../errors";
import { nextNumber } from "../numbering";
import { audit } from "../audit";
import { moveStock } from "./inventory";
import { postJournal } from "./ledger";
import { notify } from "./notifications";
import { ACC } from "@/lib/constants";

export type POLine = { variantId?: string | null; materialId?: string | null; description: string; qty: number; unitCost: number; taxRate: number };

export function poTotals(lines: { qty: number; unitCost: number; taxRate: number }[]) {
  let subtotal = 0, tax = 0;
  for (const l of lines) {
    const amt = Math.round(l.qty * l.unitCost);
    subtotal += amt;
    tax += Math.round((amt * l.taxRate) / 100);
  }
  return { subtotal, tax, total: subtotal + tax };
}

export async function createPurchaseOrderTx(tx: Tx, p: { supplierId: string; locationId: string; expectedDate?: Date | null; notes?: string; lines: POLine[]; submit: boolean; userId: string | null; at?: Date }) {
  const lines = p.lines.filter((l) => l.qty > 0);
  if (lines.length === 0) throw new UserError("Add at least one line");
  for (const l of lines) if (!l.variantId && !l.materialId) throw new UserError("Each line needs a product variant or raw material");
  const totals = poTotals(lines);
  const po = await tx.purchaseOrder.create({
    data: {
      number: await nextNumber(tx, "PO", { date: p.at }), supplierId: p.supplierId, locationId: p.locationId, expectedDate: p.expectedDate ?? null, notes: p.notes,
      status: p.submit ? "PENDING_APPROVAL" : "DRAFT", subtotal: totals.subtotal, taxTotal: totals.tax, total: totals.total, createdById: p.userId,
      ...(p.at ? { createdAt: p.at } : {}),
      items: { create: lines.map((l) => ({ variantId: l.variantId || null, materialId: l.materialId || null, description: l.description, qty: l.qty, unitCost: l.unitCost, taxRate: l.taxRate })) },
    },
  });
  if (p.submit && !p.at) await notify(tx, { type: "PO_APPROVAL", title: `Purchase order ${po.number} needs approval`, body: `₹${(totals.total / 100).toFixed(2)}`, link: `/purchasing/orders/${po.id}`, permission: "purchasing.approve" });
  if (!p.at) await audit(tx, p.userId, "CREATE", "PurchaseOrder", po.id, `Created ${po.number}`);
  return po;
}

export async function setPOStatusTx(tx: Tx, id: string, action: "submit" | "approve" | "cancel", userId: string | null, at?: Date) {
  const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id } });
  const transitions: Record<string, [string[], string]> = {
    submit: [["DRAFT"], "PENDING_APPROVAL"],
    approve: [["PENDING_APPROVAL"], "APPROVED"],
    cancel: [["DRAFT", "PENDING_APPROVAL", "APPROVED"], "CANCELLED"],
  };
  const [from, to] = transitions[action];
  if (!from.includes(po.status)) throw new UserError(`Cannot ${action} a purchase order in status ${po.status}`);
  await tx.purchaseOrder.update({ where: { id }, data: { status: to, ...(action === "approve" ? { approvedById: userId, approvedAt: at ?? new Date() } : {}) } });
  if (action === "submit") await notify(tx, { type: "PO_APPROVAL", title: `Purchase order ${po.number} needs approval`, link: `/purchasing/orders/${po.id}`, permission: "purchasing.approve" });
  if (!at) await audit(tx, userId, action.toUpperCase(), "PurchaseOrder", id, `${action} ${po.number}`);
}

/** Goods receipt note. Accepted quantity goes to stock; rejected is recorded for supplier quality scoring. */
export async function receiveGoodsTx(tx: Tx, p: { poId: string; lines: { poItemId: string; received: number; rejected: number }[]; notes?: string; userId: string | null; at?: Date }) {
  const at = p.at ?? new Date();
  const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: p.poId }, include: { items: true } });
  if (!["APPROVED", "PARTIALLY_RECEIVED"].includes(po.status)) throw new UserError("Only approved purchase orders can be received");
  const lines = p.lines.filter((l) => l.received > 0);
  if (lines.length === 0) throw new UserError("Enter received quantities");
  const grn = await tx.goodsReceipt.create({ data: { number: await nextNumber(tx, "GRN", { date: at }), poId: po.id, locationId: po.locationId, notes: p.notes, receivedById: p.userId, createdAt: at } });

  let value = 0;
  for (const l of lines) {
    const item = po.items.find((i) => i.id === l.poItemId);
    if (!item) throw new UserError("Line does not belong to this purchase order");
    if (l.rejected < 0 || l.rejected > l.received) throw new UserError("Rejected quantity cannot exceed received quantity");
    if (item.qtyReceived + l.received > item.qty + 1e-9) throw new UserError(`Receiving more than ordered for ${item.description}`);
    const accepted = l.received - l.rejected;
    await tx.goodsReceiptItem.create({ data: { grnId: grn.id, poItemId: item.id, qtyReceived: l.received, qtyAccepted: accepted, qtyRejected: l.rejected } });
    await tx.purchaseOrderItem.update({ where: { id: item.id }, data: { qtyReceived: { increment: l.received } } });
    if (accepted <= 0) continue;
    value += Math.round(accepted * item.unitCost);
    if (item.variantId) {
      if (!Number.isInteger(accepted)) throw new UserError("Footwear is received in whole pairs");
      await moveStock(tx, { variantId: item.variantId, locationId: po.locationId, quantity: accepted, type: "GOODS_RECEIPT", unitCost: item.unitCost, refType: "GoodsReceipt", refId: grn.id, userId: p.userId, at: p.at });
    } else if (item.materialId) {
      const m = await tx.rawMaterial.update({ where: { id: item.materialId }, data: { stock: { increment: accepted } } });
      await tx.materialMovement.create({ data: { materialId: m.id, type: "PURCHASE_RECEIPT", quantity: accepted, balanceAfter: m.stock, refType: "GoodsReceipt", refId: grn.id, userId: p.userId, createdAt: at } });
    }
  }
  const items = await tx.purchaseOrderItem.findMany({ where: { poId: po.id } });
  const complete = items.every((i) => i.qtyReceived >= i.qty - 1e-9);
  await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: complete ? "RECEIVED" : "PARTIALLY_RECEIVED" } });

  const inventoryValue = lines.reduce((a, l) => {
    const it = po.items.find((i) => i.id === l.poItemId)!;
    return it.variantId ? a + Math.round((l.received - l.rejected) * it.unitCost) : a;
  }, 0);
  await postJournal(tx, {
    date: at, memo: `GRN ${grn.number} for ${po.number}`, refType: "GoodsReceipt", refId: grn.id, locationId: po.locationId, userId: p.userId,
    lines: [
      { code: ACC.INVENTORY, debit: inventoryValue },
      { code: ACC.RAW_MATERIALS, debit: value - inventoryValue },
      { code: ACC.GRNI, credit: value },
    ],
  });
  if (!p.at) await audit(tx, p.userId, "CREATE", "GoodsReceipt", grn.id, `GRN ${grn.number} for ${po.number}`);
  return grn;
}

/** Record the supplier's bill for received goods (clears GRNI, books input GST and the payable). */
export async function recordSupplierBillTx(tx: Tx, p: { poId: string; billNo: string; billDate: Date; dueDate: Date; userId: string | null }) {
  const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: p.poId }, include: { items: { include: { grnItems: true } }, bills: true } });
  const billedSubtotal = po.bills.reduce((a, b) => a + b.subtotal, 0);
  const receivedValue = po.items.reduce((a, i) => a + i.grnItems.reduce((s, g) => s + Math.round(g.qtyAccepted * i.unitCost), 0), 0);
  const subtotal = receivedValue - billedSubtotal;
  if (subtotal <= 0) throw new UserError("Nothing received is left to bill");
  const tax = po.items.reduce((a, i) => a + i.grnItems.reduce((s, g) => s + Math.round((Math.round(g.qtyAccepted * i.unitCost) * i.taxRate) / 100), 0), 0) - po.bills.reduce((a, b) => a + b.tax, 0);
  const bill = await tx.supplierBill.create({
    data: { number: await nextNumber(tx, "BILL", { date: p.billDate }), supplierId: po.supplierId, poId: po.id, billNo: p.billNo, billDate: p.billDate, dueDate: p.dueDate, subtotal, tax, total: subtotal + tax },
  });
  await postJournal(tx, {
    date: p.billDate, memo: `Supplier bill ${p.billNo} (${po.number})`, refType: "SupplierBill", refId: bill.id, locationId: po.locationId, userId: p.userId,
    lines: [{ code: ACC.GRNI, debit: subtotal }, { code: ACC.GST_INPUT, debit: tax }, { code: ACC.AP_SUPPLIERS, credit: subtotal + tax }],
  });
  await audit(tx, p.userId, "CREATE", "SupplierBill", bill.id, `Bill ${p.billNo} ₹${((subtotal + tax) / 100).toFixed(2)}`);
  return bill;
}

export async function paySupplierBillTx(tx: Tx, p: { billId: string; amount: number; method: string; reference?: string; userId: string | null; at?: Date }) {
  const bill = await tx.supplierBill.findUniqueOrThrow({ where: { id: p.billId } });
  if (p.amount <= 0 || p.amount > bill.total - bill.paid) throw new UserError("Payment must be positive and not exceed the outstanding amount");
  await tx.supplierPayment.create({ data: { billId: bill.id, amount: p.amount, method: p.method, reference: p.reference, ...(p.at ? { createdAt: p.at } : {}) } });
  const paid = bill.paid + p.amount;
  await tx.supplierBill.update({ where: { id: bill.id }, data: { paid, status: paid >= bill.total ? "PAID" : "PARTIAL" } });
  await postJournal(tx, { date: p.at, memo: `Payment to supplier for ${bill.billNo}`, refType: "SupplierBill", refId: bill.id, userId: p.userId, lines: [{ code: ACC.AP_SUPPLIERS, debit: p.amount }, { code: p.method === "CASH" ? ACC.CASH : ACC.BANK, credit: p.amount }] });
  if (!p.at) await audit(tx, p.userId, "PAY", "SupplierBill", bill.id, `Paid ₹${(p.amount / 100).toFixed(2)} on ${bill.billNo}`);
}
