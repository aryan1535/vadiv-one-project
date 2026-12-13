import type { Tx } from "../db";
import { db } from "../db";
import { UserError } from "../errors";
import { nextNumber } from "../numbering";
import { audit } from "../audit";
import { postJournal } from "./ledger";
import { moveStock } from "./inventory";
import { ACC } from "@/lib/constants";

export async function recordExpenseTx(tx: Tx, p: { locationId: string; category: string; description: string; amount: number; paidVia: "CASH" | "BANK"; date: Date; userId: string | null }) {
  if (p.amount <= 0) throw new UserError("Amount must be positive");
  const e = await tx.expense.create({ data: { number: await nextNumber(tx, "EXP", { date: p.date }), locationId: p.locationId, category: p.category, description: p.description, amount: p.amount, paidVia: p.paidVia, date: p.date, createdById: p.userId } });
  await postJournal(tx, { date: p.date, memo: `Expense: ${p.description}`, refType: "Expense", refId: e.id, locationId: p.locationId, userId: p.userId, lines: [{ code: ACC.OPERATING_EXPENSE, debit: p.amount }, { code: p.paidVia === "CASH" ? ACC.CASH : ACC.BANK, credit: p.amount }] });
  await audit(tx, p.userId, "CREATE", "Expense", e.id, `Expense ${e.number} ₹${(p.amount / 100).toFixed(2)}`);
  return e;
}

/** Franchise pays Vadiv: clears AR on corporate books and the payable on the franchise's books. */
export async function recordFranchisePaymentTx(tx: Tx, p: { invoiceId: string; amount: number; method: string; reference?: string; userId: string | null; at?: Date }) {
  const inv = await tx.franchiseInvoice.findUniqueOrThrow({ where: { id: p.invoiceId }, include: { franchise: { include: { location: true } } } });
  if (p.amount <= 0 || p.amount > inv.total - inv.paid) throw new UserError("Payment must be positive and not exceed the outstanding amount");
  await tx.franchisePayment.create({ data: { invoiceId: inv.id, amount: p.amount, method: p.method, reference: p.reference, ...(p.at ? { createdAt: p.at } : {}) } });
  const paid = inv.paid + p.amount;
  await tx.franchiseInvoice.update({ where: { id: inv.id }, data: { paid, status: paid >= inv.total ? "PAID" : "PARTIAL" } });
  await postJournal(tx, { date: p.at, memo: `Payment from ${inv.franchise.name} for ${inv.number}`, refType: "FranchiseInvoice", refId: inv.id, userId: p.userId, lines: [{ code: ACC.BANK, debit: p.amount }, { code: ACC.AR_FRANCHISE, credit: p.amount }] });
  if (inv.franchise.location) await postJournal(tx, { date: p.at, memo: `Paid Vadiv for ${inv.number}`, refType: "FranchiseInvoice", refId: inv.id, locationId: inv.franchise.location.id, userId: p.userId, lines: [{ code: ACC.AP_VADIV, debit: p.amount }, { code: ACC.BANK, credit: p.amount }] });
  if (!p.at) await audit(tx, p.userId, "PAY", "FranchiseInvoice", inv.id, `Received ₹${(p.amount / 100).toFixed(2)} on ${inv.number}`);
}

/** Manual stock correction with a reason; value change goes to inventory loss / gain. */
export async function adjustStockTx(tx: Tx, p: { variantId: string; locationId: string; quantity: number; bucket: "ON_HAND" | "DAMAGED"; reason: string; type?: "ADJUSTMENT" | "DAMAGE" | "CYCLE_COUNT"; refId?: string; userId: string | null }) {
  if (!p.reason.trim()) throw new UserError("A reason is required for stock adjustments");
  const v = await tx.productVariant.findUniqueOrThrow({ where: { id: p.variantId }, include: { product: true } });
  const loc = await tx.location.findUniqueOrThrow({ where: { id: p.locationId } });
  const unit = loc.type === "FRANCHISE_STORE" ? v.product.wholesalePrice : v.costPrice ?? v.product.costPrice;
  if (p.type === "DAMAGE") {
    // Move sellable → damaged.
    await moveStock(tx, { variantId: p.variantId, locationId: p.locationId, quantity: -Math.abs(p.quantity), type: "DAMAGE", reason: p.reason, userId: p.userId, unitCost: unit });
    await moveStock(tx, { variantId: p.variantId, locationId: p.locationId, quantity: Math.abs(p.quantity), bucket: "DAMAGED", type: "DAMAGE", reason: p.reason, userId: p.userId, unitCost: unit });
    await postJournal(tx, { memo: `Damaged ${v.sku}: ${p.reason}`, refType: "Adjustment", locationId: p.locationId, userId: p.userId, lines: [{ code: ACC.INVENTORY_LOSS, debit: unit * Math.abs(p.quantity) }, { code: ACC.INVENTORY, credit: unit * Math.abs(p.quantity) }] });
  } else {
    await moveStock(tx, { variantId: p.variantId, locationId: p.locationId, quantity: p.quantity, bucket: p.bucket, type: p.type ?? "ADJUSTMENT", reason: p.reason, refType: p.refId ? "StockCount" : "Adjustment", refId: p.refId, userId: p.userId, unitCost: unit });
    if (p.bucket === "ON_HAND") {
      const value = unit * Math.abs(p.quantity);
      await postJournal(tx, {
        memo: `Stock correction ${v.sku}: ${p.reason}`, refType: "Adjustment", refId: p.refId, locationId: p.locationId, userId: p.userId,
        lines: p.quantity < 0 ? [{ code: ACC.INVENTORY_LOSS, debit: value }, { code: ACC.INVENTORY, credit: value }] : [{ code: ACC.INVENTORY, debit: value }, { code: ACC.INVENTORY_LOSS, credit: value }],
      });
    }
  }
  await audit(tx, p.userId, "ADJUST", "StockLevel", `${p.variantId}:${p.locationId}`, `${p.type ?? "ADJUSTMENT"} ${p.quantity > 0 ? "+" : ""}${p.quantity} ${v.sku} at ${loc.name}: ${p.reason}`);
}

export async function postStockCountTx(tx: Tx, countId: string, userId: string | null) {
  const c = await tx.stockCount.findUniqueOrThrow({ where: { id: countId }, include: { items: true } });
  if (c.status !== "OPEN") throw new UserError("Count already posted");
  for (const it of c.items) {
    if (it.countedQty === null) continue;
    const lvl = await tx.stockLevel.findUnique({ where: { variantId_locationId: { variantId: it.variantId, locationId: c.locationId } } });
    const diff = it.countedQty - (lvl?.onHand ?? 0); // compare with live balance at posting time
    if (diff !== 0) await adjustStockTx(tx, { variantId: it.variantId, locationId: c.locationId, quantity: diff, bucket: "ON_HAND", reason: `Cycle count ${c.number}`, type: "CYCLE_COUNT", refId: c.id, userId });
  }
  await tx.stockCount.update({ where: { id: countId }, data: { status: "POSTED", postedAt: new Date() } });
}

// ───────── Reports from the general ledger ─────────

export type LedgerScope = { locationIds?: string[] | null; from?: Date; to?: Date; books?: "CORPORATE" | "ALL" };

async function lineWhere(scope: LedgerScope) {
  const entry: Record<string, unknown> = {};
  if (scope.from || scope.to) entry.date = { ...(scope.from ? { gte: scope.from } : {}), ...(scope.to ? { lt: scope.to } : {}) };
  if (scope.locationIds) entry.locationId = { in: scope.locationIds };
  else if (scope.books === "CORPORATE") {
    const fr = await db.location.findMany({ where: { type: "FRANCHISE_STORE" }, select: { id: true } });
    entry.OR = [{ locationId: null }, { locationId: { notIn: fr.map((f) => f.id) } }];
  }
  return { entry };
}

export async function trialBalance(scope: LedgerScope) {
  const where = await lineWhere(scope);
  const grouped = await db.journalLine.groupBy({ by: ["accountId"], where, _sum: { debit: true, credit: true } });
  const accounts = await db.account.findMany({ orderBy: { code: "asc" } });
  return accounts.map((a) => {
    const g = grouped.find((x) => x.accountId === a.id);
    const debit = g?._sum.debit ?? 0, credit = g?._sum.credit ?? 0;
    return { ...a, debit, credit, balance: debit - credit };
  });
}

export async function profitAndLoss(scope: LedgerScope) {
  const tb = await trialBalance(scope);
  const income = tb.filter((a) => a.type === "INCOME").map((a) => ({ ...a, amount: a.credit - a.debit }));
  const expense = tb.filter((a) => a.type === "EXPENSE").map((a) => ({ ...a, amount: a.debit - a.credit }));
  const totalIncome = income.reduce((s, a) => s + a.amount, 0);
  const totalExpense = expense.reduce((s, a) => s + a.amount, 0);
  const cogs = expense.find((a) => a.code === ACC.COGS)?.amount ?? 0;
  return { income, expense, totalIncome, totalExpense, grossProfit: totalIncome - cogs, netProfit: totalIncome - totalExpense };
}
