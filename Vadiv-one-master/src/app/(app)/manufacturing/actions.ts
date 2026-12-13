"use server";
import { redirect } from "next/navigation";
import { db, inTx } from "@/server/db";
import { requirePermission } from "@/server/auth";
import { run, str, optStr, num, date, type ActionState } from "@/server/action";
import { UserError } from "@/server/errors";
import { audit } from "@/server/audit";
import { postJournal } from "@/server/services/ledger";
import { createProductionOrderTx, startProductionTx, sendToQcTx, completeProductionTx } from "@/server/services/manufacturing";
import { rupeesToPaise } from "@/lib/money";
import { ACC } from "@/lib/constants";

export async function createProductionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const r = await run(async () => {
    const user = await requirePermission("manufacturing.create");
    const productId = str(fd, "productId"), destinationId = str(fd, "destinationId");
    const dest = await db.location.findUnique({ where: { id: destinationId } });
    if (!dest || !["CENTRAL_WAREHOUSE", "REGIONAL_WAREHOUSE", "MANUFACTURING"].includes(dest.type)) throw new UserError("Finished goods go to a warehouse");
    const items = [...fd.entries()].filter(([k]) => k.startsWith("qty_")).map(([k, v]) => ({ variantId: k.slice(4), qty: Math.max(0, Math.trunc(Number(v) || 0)) }));
    const variants = await db.productVariant.findMany({ where: { id: { in: items.map((i) => i.variantId) } } });
    if (variants.some((v) => v.productId !== productId)) throw new UserError("Sizes do not belong to this product");
    const o = await inTx((tx) => createProductionOrderTx(tx, { productId, destinationId, plannedDate: date(fd, "plannedDate") ?? new Date(), notes: optStr(fd, "notes") ?? undefined, items, userId: user.id }));
    id = o.id;
  }, "/manufacturing");
  if (r?.ok) redirect(`/manufacturing/orders/${id}`);
  return r;
}

export async function productionStepAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("manufacturing.edit");
    const id = str(fd, "id"), step = str(fd, "step");
    if (step === "START") { await inTx((tx) => startProductionTx(tx, id, user.id)); return "Started — materials issued to work in progress"; }
    if (step === "QC") { await inTx((tx) => sendToQcTx(tx, id, user.id)); return "Sent to quality check"; }
    if (step === "CANCEL") {
      const o = await db.productionOrder.findUniqueOrThrow({ where: { id } });
      if (o.status !== "PLANNED") throw new UserError("Only planned orders can be cancelled (materials already issued otherwise)");
      await db.productionOrder.update({ where: { id }, data: { status: "CANCELLED" } });
      await audit(db, user.id, "CANCEL", "ProductionOrder", id, `Cancelled ${o.number}`);
      return "Cancelled";
    }
    throw new UserError("Unknown step");
  }, "/manufacturing");
}

export async function completeProductionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("manufacturing.approve");
    const id = str(fd, "id");
    const o = await db.productionOrder.findUniqueOrThrow({ where: { id }, include: { items: true } });
    const results: Record<string, { passed: number; rejected: number }> = {};
    for (const it of o.items) results[it.id] = { passed: Math.trunc(num(fd, `pass_${it.id}`, it.qtyPlanned)), rejected: Math.trunc(num(fd, `rej_${it.id}`, 0)) };
    await inTx((tx) => completeProductionTx(tx, id, { results, defects: optStr(fd, "defects") ?? undefined, userId: user.id }));
    return "Completed — passed pairs added to warehouse stock";
  }, "/manufacturing");
}

export async function saveMaterialAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("manufacturing.edit");
    const id = str(fd, "id");
    const data = { name: str(fd, "name"), unit: str(fd, "unit"), costPerUnit: rupeesToPaise(str(fd, "costPerUnit")), minStock: num(fd, "minStock"), supplierId: optStr(fd, "supplierId") };
    if (!data.name || !data.unit) throw new UserError("Name and unit are required");
    if (id) await db.rawMaterial.update({ where: { id }, data });
    else {
      const code = str(fd, "code").toUpperCase();
      if (!/^RM-[A-Z0-9-]{2,12}$/.test(code)) throw new UserError("Code must look like RM-LEA-TAN");
      await db.rawMaterial.create({ data: { ...data, code } });
    }
    await audit(db, user.id, id ? "UPDATE" : "CREATE", "RawMaterial", id || data.name, data.name);
    return "Material saved";
  }, "/manufacturing");
}

export async function adjustMaterialAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("manufacturing.approve");
    const qty = num(fd, "quantity"), reason = str(fd, "reason");
    if (!qty) throw new UserError("Enter a non-zero quantity");
    if (reason.length < 4) throw new UserError("A reason is required");
    await inTx(async (tx) => {
      const m = await tx.rawMaterial.findUniqueOrThrow({ where: { id: str(fd, "id") } });
      if (m.stock + qty < 0) throw new UserError(`Only ${m.stock} ${m.unit} in stock`);
      const after = Math.round((m.stock + qty) * 1000) / 1000;
      await tx.rawMaterial.update({ where: { id: m.id }, data: { stock: after } });
      await tx.materialMovement.create({ data: { materialId: m.id, type: "ADJUSTMENT", quantity: qty, balanceAfter: after, refType: "Adjustment", userId: user.id } });
      const value = Math.round(Math.abs(qty) * m.costPerUnit);
      if (value) await postJournal(tx, { memo: `Material adjustment ${m.code}: ${reason}`, refType: "MaterialAdjustment", refId: m.id, userId: user.id, lines: qty > 0 ? [{ code: ACC.RAW_MATERIALS, debit: value }, { code: ACC.INVENTORY_LOSS, credit: value }] : [{ code: ACC.INVENTORY_LOSS, debit: value }, { code: ACC.RAW_MATERIALS, credit: value }] });
      await audit(tx, user.id, "ADJUST", "RawMaterial", m.id, `${qty > 0 ? "+" : ""}${qty} ${m.unit}: ${reason}`);
    });
    return "Material stock adjusted";
  }, "/manufacturing");
}

export async function saveBomAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("manufacturing.edit");
    const productId = str(fd, "productId");
    const rows = [...fd.entries()].filter(([k]) => k.startsWith("bom_")).map(([k, v]) => ({ materialId: k.slice(4), qty: Number(v) || 0 }));
    for (const r of rows) {
      if (r.qty < 0) throw new UserError("Quantities cannot be negative");
      if (r.qty === 0) await db.bomItem.deleteMany({ where: { productId, materialId: r.materialId } });
      else await db.bomItem.upsert({ where: { productId_materialId: { productId, materialId: r.materialId } }, create: { productId, materialId: r.materialId, qtyPerPair: r.qty }, update: { qtyPerPair: r.qty } });
    }
    await audit(db, user.id, "UPDATE", "BomItem", productId, "Updated bill of materials");
    return "Bill of materials saved";
  }, "/manufacturing");
}
