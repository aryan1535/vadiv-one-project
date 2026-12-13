"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { db, inTx } from "@/server/db";
import { requirePermission, assertLocationAccess } from "@/server/auth";
import { run, str, optStr, int, date, type ActionState } from "@/server/action";
import { UserError } from "@/server/errors";
import { audit } from "@/server/audit";
import { createPurchaseOrderTx, setPOStatusTx, receiveGoodsTx, recordSupplierBillTx, paySupplierBillTx } from "@/server/services/purchasing";
import { rupeesToPaise } from "@/lib/money";

export async function createPOAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const r = await run(async () => {
    const user = await requirePermission("purchasing.create");
    const locationId = str(fd, "locationId");
    await assertLocationAccess(user, locationId);
    const taxRate = int(fd, "taxRate", 5);
    const items = z.array(z.object({ variantId: z.string(), qty: z.number().int().positive(), unitCost: z.number().int().nonnegative() })).parse(JSON.parse(str(fd, "items") || "[]"));
    const materials = z.array(z.object({ materialId: z.string(), qty: z.number().positive() })).parse(
      [...fd.entries()].filter(([k, v]) => k.startsWith("m_") && Number(v) > 0).map(([k, v]) => ({ materialId: k.slice(2), qty: Number(v) })));
    const variants = await db.productVariant.findMany({ where: { id: { in: items.map((i) => i.variantId) } } });
    const mats = await db.rawMaterial.findMany({ where: { id: { in: materials.map((m) => m.materialId) } } });
    const po = await inTx((tx) => createPurchaseOrderTx(tx, {
      supplierId: str(fd, "supplierId"), locationId, expectedDate: date(fd, "expectedDate"), notes: str(fd, "notes"), submit: str(fd, "submit") === "1", userId: user.id,
      lines: [
        ...items.map((i) => ({ variantId: i.variantId, description: variants.find((v) => v.id === i.variantId)!.sku, qty: i.qty, unitCost: i.unitCost, taxRate })),
        ...materials.map((m) => { const mat = mats.find((x) => x.id === m.materialId)!; return { materialId: m.materialId, description: mat.name, qty: m.qty, unitCost: mat.costPerUnit, taxRate: int(fd, "materialTaxRate", 12) }; }),
      ],
    }));
    id = po.id;
  }, "/purchasing");
  if (r?.ok) redirect(`/purchasing/orders/${id}`);
  return r;
}

export async function poStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const action = str(fd, "action") as "submit" | "approve" | "cancel";
    const user = await requirePermission(action === "approve" ? "purchasing.approve" : "purchasing.edit");
    if (action === "approve") {
      const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id: str(fd, "id") } });
      if (po.createdById === user.id && user.roleName !== "Super Admin") throw new UserError("Maker-checker: a different user must approve this purchase order");
    }
    await inTx((tx) => setPOStatusTx(tx, str(fd, "id"), action, user.id));
    return `Purchase order ${action === "approve" ? "approved" : action === "submit" ? "submitted" : "cancelled"}`;
  }, "/purchasing");
}

export async function receiveAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("purchasing.edit");
    const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id: str(fd, "id") } });
    await assertLocationAccess(user, po.locationId);
    const lines = [...fd.entries()].filter(([k]) => k.startsWith("r_")).map(([k, v]) => ({ poItemId: k.slice(2), received: Number(v) || 0, rejected: Number(fd.get(`x_${k.slice(2)}`)) || 0 }));
    const grn = await inTx((tx) => receiveGoodsTx(tx, { poId: po.id, lines, notes: str(fd, "notes"), userId: user.id }));
    const rejected = lines.reduce((a, l) => a + l.rejected, 0);
    if (rejected > 0) await db.qualityInspection.create({ data: { grnNumber: grn.number, stage: "INCOMING", inspected: lines.reduce((a, l) => a + l.received, 0), passed: lines.reduce((a, l) => a + l.received - l.rejected, 0), rejected, defects: str(fd, "notes") || "Rejected at goods receipt", inspectorId: user.id } });
    return `GRN ${grn.number} posted; stock updated`;
  }, ["/purchasing", "/inventory"]);
}

export async function billAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("finance.create");
    const billDate = date(fd, "billDate") ?? new Date();
    await inTx((tx) => recordSupplierBillTx(tx, { poId: str(fd, "id"), billNo: str(fd, "billNo"), billDate, dueDate: date(fd, "dueDate") ?? new Date(billDate.getTime() + 30 * 86400000), userId: user.id }));
    return "Supplier bill recorded";
  }, ["/purchasing", "/finance"]);
}

export async function payBillAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("finance.approve");
    await inTx((tx) => paySupplierBillTx(tx, { billId: str(fd, "billId"), amount: rupeesToPaise(str(fd, "amount")), method: str(fd, "method") || "BANK_TRANSFER", reference: optStr(fd, "reference") ?? undefined, userId: user.id }));
    return "Payment recorded";
  }, ["/purchasing", "/finance"]);
}

export async function saveSupplierAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("purchasing.create");
    const gstin = optStr(fd, "gstin");
    if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin.toUpperCase())) throw new UserError("GSTIN format looks invalid");
    const data = { name: str(fd, "name"), contactName: optStr(fd, "contactName"), phone: optStr(fd, "phone"), email: optStr(fd, "email"), gstin: gstin?.toUpperCase() ?? null, city: optStr(fd, "city"), state: optStr(fd, "state"), category: optStr(fd, "category"), leadTimeDays: int(fd, "leadTimeDays", 14), paymentTerms: optStr(fd, "paymentTerms") };
    const n = await db.supplier.count();
    const s = await db.supplier.create({ data: { ...data, code: `SUP-${String(n + 1).padStart(2, "0")}` } });
    await audit(db, user.id, "CREATE", "Supplier", s.id, `Supplier ${s.name}`);
    return "Supplier added";
  }, "/purchasing/suppliers");
}
