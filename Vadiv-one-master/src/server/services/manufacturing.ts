import type { Tx } from "../db";
import { UserError } from "../errors";
import { nextNumber } from "../numbering";
import { audit } from "../audit";
import { moveStock } from "./inventory";
import { postJournal } from "./ledger";
import { ACC } from "@/lib/constants";

/** Material requirement for a planned quantity, with shortages. Pure. */
export function materialRequirements(bom: { materialId: string; qtyPerPair: number; material: { name: string; unit: string; stock: number; costPerUnit: number } }[], pairs: number) {
  return bom.map((b) => {
    const required = Math.round(b.qtyPerPair * pairs * 1000) / 1000;
    return { materialId: b.materialId, name: b.material.name, unit: b.material.unit, required, available: b.material.stock, shortage: Math.max(0, required - b.material.stock), cost: Math.round(required * b.material.costPerUnit) };
  });
}

export async function createProductionOrderTx(tx: Tx, p: { productId: string; destinationId: string; plannedDate: Date; items: { variantId: string; qty: number }[]; notes?: string; userId: string | null }) {
  const items = p.items.filter((i) => i.qty > 0);
  if (!items.length) throw new UserError("Enter quantities for at least one size");
  const order = await tx.productionOrder.create({
    data: { number: await nextNumber(tx, "MO"), productId: p.productId, destinationId: p.destinationId, plannedDate: p.plannedDate, notes: p.notes, createdById: p.userId, items: { create: items.map((i) => ({ variantId: i.variantId, qtyPlanned: i.qty })) } },
  });
  await audit(tx, p.userId, "CREATE", "ProductionOrder", order.id, `Created ${order.number}`);
  return order;
}

/** Start production: issue raw materials from stock into work-in-progress. */
export async function startProductionTx(tx: Tx, id: string, userId: string | null) {
  const o = await tx.productionOrder.findUniqueOrThrow({ where: { id }, include: { items: true, product: { include: { bom: { include: { material: true } } } } } });
  if (o.status !== "PLANNED") throw new UserError("Only planned orders can be started");
  if (!o.product.bom.length) throw new UserError("Define a bill of materials for this product first");
  const pairs = o.items.reduce((a, i) => a + i.qtyPlanned, 0);
  const req = materialRequirements(o.product.bom, pairs);
  const short = req.filter((r) => r.shortage > 0);
  if (short.length) throw new UserError(`Material shortage: ${short.map((s) => `${s.name} short ${s.shortage} ${s.unit}`).join(", ")}`);
  let value = 0;
  for (const r of req) {
    const u = await tx.rawMaterial.updateMany({ where: { id: r.materialId, stock: { gte: r.required } }, data: { stock: { decrement: r.required } } });
    if (u.count !== 1) throw new UserError(`Material ${r.name} no longer available`);
    const m = await tx.rawMaterial.findUniqueOrThrow({ where: { id: r.materialId } });
    await tx.materialMovement.create({ data: { materialId: r.materialId, type: "PRODUCTION_ISSUE", quantity: -r.required, balanceAfter: m.stock, refType: "ProductionOrder", refId: o.id, userId } });
    value += r.cost;
  }
  await postJournal(tx, { memo: `Materials issued to ${o.number}`, refType: "ProductionOrder", refId: o.id, userId, lines: [{ code: ACC.WIP, debit: value }, { code: ACC.RAW_MATERIALS, credit: value }] });
  await tx.productionOrder.update({ where: { id }, data: { status: "IN_PROGRESS", startedAt: new Date() } });
  await audit(tx, userId, "START", "ProductionOrder", id, `Started ${o.number}`);
}

export async function sendToQcTx(tx: Tx, id: string, userId: string | null) {
  const o = await tx.productionOrder.findUniqueOrThrow({ where: { id } });
  if (o.status !== "IN_PROGRESS") throw new UserError("Order must be in progress");
  await tx.productionOrder.update({ where: { id }, data: { status: "QC" } });
  await audit(tx, userId, "UPDATE", "ProductionOrder", id, `${o.number} sent to quality check`);
}

/** Final QC: passed pairs enter finished-goods stock at standard cost; WIP is cleared. */
export async function completeProductionTx(tx: Tx, id: string, p: { results: Record<string, { passed: number; rejected: number }>; defects?: string; userId: string | null }) {
  const o = await tx.productionOrder.findUniqueOrThrow({ where: { id }, include: { items: { include: { variant: true } }, product: true } });
  if (o.status !== "QC") throw new UserError("Order must be in quality check");
  let passedTotal = 0, rejectedTotal = 0, fgValue = 0;
  for (const item of o.items) {
    const r = p.results[item.id] ?? { passed: item.qtyPlanned, rejected: 0 };
    if (r.passed < 0 || r.rejected < 0 || r.passed + r.rejected > item.qtyPlanned) throw new UserError(`Passed + rejected exceeds planned for size ${item.variant.size}`);
    await tx.productionOrderItem.update({ where: { id: item.id }, data: { qtyPassed: r.passed, qtyRejected: r.rejected } });
    const unit = item.variant.costPrice ?? o.product.costPrice;
    if (r.passed > 0) await moveStock(tx, { variantId: item.variantId, locationId: o.destinationId, quantity: r.passed, type: "PRODUCTION_RECEIPT", unitCost: unit, refType: "ProductionOrder", refId: o.id, userId: p.userId });
    passedTotal += r.passed; rejectedTotal += r.rejected; fgValue += unit * r.passed;
  }
  await tx.qualityInspection.create({ data: { orderId: o.id, stage: "FINAL", inspected: passedTotal + rejectedTotal, passed: passedTotal, rejected: rejectedTotal, defects: p.defects, inspectorId: p.userId } });
  // Clear WIP for this order. The difference between standard cost and materials is labour/overhead absorption or scrap loss.
  const wip = await tx.journalLine.aggregate({ where: { entry: { refType: "ProductionOrder", refId: o.id }, account: { code: ACC.WIP } }, _sum: { debit: true, credit: true } });
  const wipBal = (wip._sum.debit ?? 0) - (wip._sum.credit ?? 0);
  const diff = fgValue - wipBal;
  await postJournal(tx, {
    memo: `Finished goods from ${o.number}`, refType: "ProductionOrder", refId: o.id, locationId: o.destinationId, userId: p.userId,
    lines: [
      { code: ACC.INVENTORY, debit: fgValue },
      { code: ACC.WIP, credit: wipBal },
      ...(diff > 0 ? [{ code: ACC.PRODUCTION_VARIANCE, credit: diff }] : diff < 0 ? [{ code: ACC.PRODUCTION_VARIANCE, debit: -diff }] : []),
    ],
  });
  await tx.productionOrder.update({ where: { id }, data: { status: "COMPLETED", completedAt: new Date() } });
  await audit(tx, p.userId, "COMPLETE", "ProductionOrder", id, `Completed ${o.number}: ${passedTotal} passed, ${rejectedTotal} rejected`);
}
