"use server";
import { z } from "zod";
import { db, inTx } from "@/server/db";
import { requirePermission, assertLocationAccess, can, verifyPassword } from "@/server/auth";
import { run, str, optStr, type ActionState } from "@/server/action";
import { safeMessage, UserError } from "@/server/errors";
import { createSaleTx, quoteCart } from "@/server/services/sales";
import { createReturnTx } from "@/server/services/returns";
import { getNumberSetting } from "@/server/settings";
import { hasPermission } from "@/lib/permissions";
import { audit } from "@/server/audit";
import { redirect } from "next/navigation";

const linesSchema = z.array(z.object({ variantId: z.string().min(1), qty: z.number().int().positive().max(50) })).min(1).max(60);

export async function quoteAction(input: { locationId: string; lines: { variantId: string; qty: number }[]; coupon?: string; pct?: number }) {
  try {
    const user = await requirePermission("sales.create");
    await assertLocationAccess(user, input.locationId);
    const lines = linesSchema.parse(input.lines);
    const q = await db.$transaction((tx) => quoteCart(tx, input.locationId, lines, input.coupon || null, Math.max(0, Math.min(100, input.pct ?? 0))));
    return { ok: true as const, quote: { subtotal: q.subtotal, discountTotal: q.discountTotal, taxTotal: q.taxTotal, total: q.total, promotionName: q.promotionName, couponError: q.couponError, lines: q.lines.map((l) => ({ variantId: l.variantId, discount: l.discount, net: l.net, taxRate: l.taxRate, taxAmount: l.taxAmount })) } };
  } catch (e) {
    return { ok: false as const, error: safeMessage(e) };
  }
}

const checkoutSchema = z.object({
  locationId: z.string().min(1),
  customerId: z.string().optional().nullable(),
  lines: linesSchema,
  coupon: z.string().max(30).optional().nullable(),
  pct: z.number().min(0).max(100).default(0),
  payments: z.array(z.object({ method: z.enum(["CASH", "UPI", "DEBIT_CARD", "CREDIT_CARD", "BANK_TRANSFER", "GIFT_CARD", "STORE_CREDIT"]), amount: z.number().int().positive(), reference: z.string().max(40).optional().nullable() })).min(1).max(6),
  idempotencyKey: z.string().min(8).max(80),
  approverEmail: z.string().optional(),
  approverPassword: z.string().optional(),
});

export async function checkoutAction(raw: unknown): Promise<{ ok: boolean; error?: string; saleId?: string; number?: string }> {
  try {
    const user = await requirePermission("sales.create");
    const input = checkoutSchema.parse(raw);
    await assertLocationAccess(user, input.locationId);
    // Card numbers (13–19 digits) must never be stored. UPI UTRs (12 digits) are allowed.
    for (const p of input.payments) if (/\d{13,19}/.test((p.reference ?? "").replace(/[\s-]/g, ""))) throw new UserError("Do not enter card numbers. Record only the last 4 digits or the terminal reference.");
    const maxPct = await getNumberSetting("pos.maxDiscountPctWithoutApproval");
    let approved = can(user, "sales.approve");
    if (input.pct > maxPct && !approved) {
      // Manager override: a user holding sales.approve authorises with their own credentials.
      const mgr = input.approverEmail ? await db.user.findUnique({ where: { email: input.approverEmail.trim().toLowerCase() }, include: { role: true } }) : null;
      if (!mgr || !mgr.active || !(await verifyPassword(input.approverPassword ?? "", mgr.passwordHash)) || !hasPermission(JSON.parse(mgr.role.permissions), "sales.approve")) throw new UserError(`Discount above ${maxPct}% needs a manager's approval (manager email and password)`);
      approved = true;
      await audit(db, mgr.id, "APPROVE", "Discount", null, `Approved ${input.pct}% discount for ${user.name}`);
    }
    const sale = await inTx((tx) => createSaleTx(tx, {
      locationId: input.locationId, customerId: input.customerId || null, lines: input.lines, couponCode: input.coupon || null, manualDiscountPct: input.pct,
      payments: input.payments, idempotencyKey: input.idempotencyKey, userId: user.id, discountApproved: approved, maxDiscountPct: maxPct,
    }));
    return { ok: true, saleId: sale.id, number: sale.number };
  } catch (e) {
    return { ok: false, error: safeMessage(e) };
  }
}

export async function quickCustomerAction(input: { name: string; phone: string; consentSms?: boolean; locationId?: string }) {
  try {
    const user = await requirePermission("crm.create");
    const name = input.name.trim(), phone = input.phone.replace(/\D/g, "");
    if (name.length < 2) throw new UserError("Name is required");
    if (!/^[6-9]\d{9}$/.test(phone)) throw new UserError("Enter a valid 10-digit Indian mobile number");
    const existing = await db.customer.findUnique({ where: { phone } });
    if (existing) return { ok: true, customer: { id: existing.id, name: existing.name, phone: existing.phone, storeCredit: existing.storeCredit }, note: "Existing customer selected (duplicate phone)" };
    const c = await inTx(async (tx) => {
      const n = await tx.counter.upsert({ where: { key: "CUSTOMER" }, create: { key: "CUSTOMER", value: (await tx.customer.count()) + 1 }, update: { value: { increment: 1 } } });
      return tx.customer.create({ data: { code: `CUS-${String(n.value).padStart(5, "0")}`, name, phone, consentSms: !!input.consentSms, preferredLocationId: input.locationId, source: "WALK_IN" } });
    });
    await audit(db, user.id, "CREATE", "Customer", c.id, `Registered ${c.name} at POS`);
    return { ok: true, customer: { id: c.id, name: c.name, phone: c.phone, storeCredit: 0 } };
  } catch (e) {
    return { ok: false, error: safeMessage(e) };
  }
}

export async function createReturnAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const r = await run(async () => {
    const user = await requirePermission("sales.create");
    const sale = await db.sale.findUniqueOrThrow({ where: { id: str(fd, "saleId") } });
    await assertLocationAccess(user, sale.locationId);
    const items = [...fd.entries()].filter(([k]) => k.startsWith("qty_")).map(([k, v]) => ({ saleItemId: k.slice(4), qty: Number(v) || 0, condition: (str(fd, `cond_${k.slice(4)}`) || "SELLABLE") as "SELLABLE" | "QUARANTINE" | "DAMAGED" }));
    const resolution = str(fd, "resolution") as "REFUND" | "STORE_CREDIT" | "EXCHANGE";
    if (!["REFUND", "STORE_CREDIT", "EXCHANGE"].includes(resolution)) throw new UserError("Choose a resolution");
    const refundTotal = items.reduce((a, i) => a + i.qty, 0);
    if (resolution === "REFUND" && refundTotal > 0 && !can(user, "sales.approve")) throw new UserError("Cash/bank refunds need a manager (sales.approve). Use store credit or ask a manager.");
    const windowDays = await getNumberSetting("returns.windowDays");
    const ret = await inTx((tx) => createReturnTx(tx, {
      saleId: sale.id, items, reason: str(fd, "reason"), resolution, refundMethod: str(fd, "refundMethod") || "CASH", notes: optStr(fd, "notes") ?? undefined,
      userId: user.id, windowDays, overrideWindow: can(user, "sales.approve"),
    }));
    id = resolution === "EXCHANGE" ? `/pos?customer=${ret.customerId}&location=${ret.locationId}` : `/sales/returns?done=${ret.id}`;
  }, ["/sales", "/inventory"]);
  if (r?.ok) redirect(id);
  return r;
}

export async function openShiftAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("sales.create");
    const locationId = str(fd, "locationId");
    await assertLocationAccess(user, locationId);
    if (await db.cashShift.findFirst({ where: { userId: user.id, closedAt: null } })) throw new UserError("You already have an open shift");
    const opening = Math.round(Number(str(fd, "openingCash")) * 100);
    if (!Number.isFinite(opening) || opening < 0) throw new UserError("Enter the opening cash float");
    await db.cashShift.create({ data: { locationId, userId: user.id, openingCash: opening } });
    return "Shift opened";
  }, "/sales/shifts");
}

/** Close shift: expected cash = float + cash sales − cash refunds during the shift. */
export async function closeShiftAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("sales.create");
    const s = await db.cashShift.findFirst({ where: { id: str(fd, "id"), userId: user.id, closedAt: null } });
    if (!s) throw new UserError("Shift not found or already closed");
    const now = new Date();
    const cashIn = await db.payment.aggregate({ where: { method: "CASH", sale: { cashierId: user.id, locationId: s.locationId }, createdAt: { gte: s.openedAt, lte: now } }, _sum: { amount: true } });
    const cashOut = await db.return.aggregate({ where: { createdById: user.id, locationId: s.locationId, resolution: "REFUND", refundMethod: "CASH", createdAt: { gte: s.openedAt, lte: now } }, _sum: { amount: true } });
    const expected = s.openingCash + (cashIn._sum.amount ?? 0) - (cashOut._sum.amount ?? 0);
    const closing = Math.round(Number(str(fd, "closingCash")) * 100);
    if (!Number.isFinite(closing) || closing < 0) throw new UserError("Enter counted cash");
    await db.cashShift.update({ where: { id: s.id }, data: { closedAt: now, closingCash: closing, expectedCash: expected, difference: closing - expected } });
    await audit(db, user.id, "CLOSE", "CashShift", s.id, `Closed shift: expected ₹${expected / 100}, counted ₹${closing / 100}`);
    return `Shift closed. Difference: ₹${((closing - expected) / 100).toFixed(2)}`;
  }, "/sales/shifts");
}
