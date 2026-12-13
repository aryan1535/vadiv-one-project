// End-to-end business workflows against a real (test) database: stock, ledger and documents move together.
import { describe, it, expect, beforeAll } from "vitest";
import { db, inTx } from "@/server/db";
import { createSaleTx } from "@/server/services/sales";
import { createReturnTx } from "@/server/services/returns";
import { createTransferTx, approveTransferTx, dispatchTransferTx, receiveTransferTx } from "@/server/services/transfers";
import { createPurchaseOrderTx, setPOStatusTx, receiveGoodsTx } from "@/server/services/purchasing";
import { generatePayrollTx, approvePayrollTx } from "@/server/services/hr";
import { postJournal } from "@/server/services/ledger";
import { trialBalance } from "@/server/services/finance";
import { ACC } from "@/lib/constants";
import { makeWorld, onHand, ledgerSum, trialIsBalanced, key, ensureAccounts } from "../fixtures";

beforeAll(ensureAccounts);

const cash = (amount: number) => [{ method: "CASH", amount }];

describe("POS sale (workflow A)", () => {
  it("deducts stock, writes the ledger, posts a balanced journal and is idempotent", async () => {
    const w = await makeWorld({ stock: 3 });
    const v = w.variants[0];
    const k = key();
    const sale = await inTx((tx) => createSaleTx(tx, { locationId: w.store.id, lines: [{ variantId: v.id, qty: 2 }], payments: cash(2 * 199900), idempotencyKey: k, userId: null }));
    expect(sale.total).toBe(399800);
    expect((await onHand(v.id, w.store.id)).onHand).toBe(1);
    expect(await ledgerSum(v.id, w.store.id)).toBe(1);
    const again = await inTx((tx) => createSaleTx(tx, { locationId: w.store.id, lines: [{ variantId: v.id, qty: 2 }], payments: cash(2 * 199900), idempotencyKey: k, userId: null }));
    expect(again.id).toBe(sale.id);
    expect((await onHand(v.id, w.store.id)).onHand).toBe(1);
    const lines = await db.journalLine.findMany({ where: { entry: { refType: "Sale", refId: sale.id } }, include: { account: true } });
    const sum = (code: string, f: "debit" | "credit") => lines.filter((l) => l.account.code === code).reduce((a, l) => a + l[f], 0);
    expect(sum(ACC.CASH, "debit")).toBe(399800);
    expect(sum(ACC.GST_OUTPUT, "credit")).toBe(sale.taxTotal);
    expect(sum(ACC.SALES, "credit")).toBe(399800 - sale.taxTotal);
    expect(sum(ACC.COGS, "debit")).toBe(160000);
    expect(await trialIsBalanced()).toBe(true);
  });

  it("refuses to oversell and never goes negative", async () => {
    const w = await makeWorld({ stock: 1 });
    const v = w.variants[0];
    await expect(inTx((tx) => createSaleTx(tx, { locationId: w.store.id, lines: [{ variantId: v.id, qty: 2 }], payments: cash(399800), idempotencyKey: key(), userId: null }))).rejects.toThrow();
    expect((await onHand(v.id, w.store.id)).onHand).toBe(1);
  });

  it("lets only one of two concurrent sales take the last pair", async () => {
    const w = await makeWorld({ stock: 1 });
    const v = w.variants[0];
    const attempt = () => inTx((tx) => createSaleTx(tx, { locationId: w.store.id, lines: [{ variantId: v.id, qty: 1 }], payments: cash(199900), idempotencyKey: key(), userId: null }));
    const results = await Promise.allSettled([attempt(), attempt()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await onHand(v.id, w.store.id)).onHand).toBe(0);
  });

  it("rejects non-cash overpayment", async () => {
    const w = await makeWorld();
    await expect(inTx((tx) => createSaleTx(tx, { locationId: w.store.id, lines: [{ variantId: w.variants[0].id, qty: 1 }], payments: [{ method: "UPI", amount: 250000 }], idempotencyKey: key(), userId: null }))).rejects.toThrow(/Only cash/);
  });
});

describe("returns (workflow F)", () => {
  it("restocks sellable pairs, refunds what was paid, and blocks returning more than sold", async () => {
    const w = await makeWorld({ stock: 2 });
    const v = w.variants[0];
    const customer = await db.customer.create({ data: { code: `C-${key()}`, name: "Test Customer", isDemo: true } });
    const sale = await inTx((tx) => createSaleTx(tx, { locationId: w.store.id, customerId: customer.id, lines: [{ variantId: v.id, qty: 2 }], payments: cash(399800), idempotencyKey: key(), userId: null }));
    const item = await db.saleItem.findFirstOrThrow({ where: { saleId: sale.id } });
    const ret = await inTx((tx) => createReturnTx(tx, { saleId: sale.id, items: [{ saleItemId: item.id, qty: 1, condition: "SELLABLE" }], reason: "Size issue", resolution: "REFUND", refundMethod: "CASH", userId: null, windowDays: 15 }));
    expect(ret.amount).toBe(199900);
    expect((await onHand(v.id, w.store.id)).onHand).toBe(1);
    await inTx((tx) => createReturnTx(tx, { saleId: sale.id, items: [{ saleItemId: item.id, qty: 1, condition: "DAMAGED" }], reason: "Defective / manufacturing fault", resolution: "STORE_CREDIT", userId: null, windowDays: 15 }));
    expect((await onHand(v.id, w.store.id)).damaged).toBe(1);
    expect((await db.customer.findUniqueOrThrow({ where: { id: customer.id } })).storeCredit).toBe(199900);
    await expect(inTx((tx) => createReturnTx(tx, { saleId: sale.id, items: [{ saleItemId: item.id, qty: 1, condition: "SELLABLE" }], reason: "Other", resolution: "REFUND", refundMethod: "CASH", userId: null, windowDays: 15 }))).rejects.toThrow();
    expect(await trialIsBalanced()).toBe(true);
  });

  it("enforces the return window unless overridden", async () => {
    const w = await makeWorld();
    const sale = await inTx((tx) => createSaleTx(tx, { locationId: w.store.id, lines: [{ variantId: w.variants[0].id, qty: 1 }], payments: cash(199900), idempotencyKey: key(), userId: null, at: new Date(Date.now() - 40 * 86400000) }));
    const item = await db.saleItem.findFirstOrThrow({ where: { saleId: sale.id } });
    await expect(inTx((tx) => createReturnTx(tx, { saleId: sale.id, items: [{ saleItemId: item.id, qty: 1, condition: "SELLABLE" }], reason: "Changed mind", resolution: "STORE_CREDIT", userId: null, windowDays: 15 }))).rejects.toThrow(/window/i);
  });
});

describe("stock transfer to a franchise (workflow B)", () => {
  it("reserves, dispatches, invoices the franchise and receives with shortage", async () => {
    const w = await makeWorld({ franchise: true, stock: 0 });
    const v = w.variants[0];
    const t = await inTx((tx) => createTransferTx(tx, { fromLocationId: w.wh.id, toLocationId: w.store.id, type: "REPLENISHMENT", items: [{ variantId: v.id, qty: 10 }], userId: null }));
    await inTx((tx) => approveTransferTx(tx, t.id, null, null));
    expect((await onHand(v.id, w.wh.id)).reserved).toBe(10);
    await inTx((tx) => dispatchTransferTx(tx, t.id, { userId: null }));
    expect((await onHand(v.id, w.wh.id))).toMatchObject({ onHand: 40, reserved: 0 });
    const inv = await db.franchiseInvoice.findUniqueOrThrow({ where: { transferId: t.id } });
    expect(inv.subtotal).toBe(10 * 130000);
    const item = await db.stockTransferItem.findFirstOrThrow({ where: { transferId: t.id } });
    await inTx((tx) => receiveTransferTx(tx, t.id, { received: { [item.id]: 9 }, note: "1 pair short", userId: null }));
    expect((await onHand(v.id, w.store.id)).onHand).toBe(9);
    expect(await trialIsBalanced()).toBe(true);
    // Franchise books carry inventory at wholesale cost.
    const tb = await trialBalance({ locationIds: [w.store.id] });
    expect(tb.find((a) => a.code === ACC.INVENTORY)!.balance).toBe(9 * 130000);
  });
});

describe("purchasing (workflow G)", () => {
  it("requires approval and posts GRN to inventory against GRNI", async () => {
    const w = await makeWorld({ stock: 0 });
    const sup = await db.supplier.create({ data: { code: `SUP${Date.now() % 100000}`, name: "Test Supplier" } });
    const po = await inTx((tx) => createPurchaseOrderTx(tx, { supplierId: sup.id, locationId: w.wh.id, lines: [{ variantId: w.variants[1].id, description: "Shoe", qty: 20, unitCost: 80000, taxRate: 12 }], submit: true, userId: null }));
    const item = await db.purchaseOrderItem.findFirstOrThrow({ where: { poId: po.id } });
    await expect(inTx((tx) => receiveGoodsTx(tx, { poId: po.id, lines: [{ poItemId: item.id, received: 20, rejected: 0 }], userId: null }))).rejects.toThrow(/approved/);
    await inTx((tx) => setPOStatusTx(tx, po.id, "approve", null));
    await inTx((tx) => receiveGoodsTx(tx, { poId: po.id, lines: [{ poItemId: item.id, received: 18, rejected: 2 }], userId: null }));
    // 18 pairs arrived, 2 failed incoming QC → 16 accepted into stock (50 + 16).
    expect((await onHand(w.variants[1].id, w.wh.id)).onHand).toBe(66);
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } })).status).toBe("PARTIALLY_RECEIVED");
    expect(await trialIsBalanced()).toBe(true);
  });
});

describe("payroll (workflow H)", () => {
  it("generates, enforces maker-checker and books salary expense", async () => {
    const w = await makeWorld();
    const role = await db.role.upsert({ where: { name: "Test HR" }, create: { name: "Test HR", permissions: JSON.stringify(["payroll.create", "payroll.approve"]) }, update: {} });
    const maker = await db.user.create({ data: { name: "Maker", email: `maker${key()}@test.local`, passwordHash: "x", roleId: role.id } });
    const checker = await db.user.create({ data: { name: "Checker", email: `checker${key()}@test.local`, passwordHash: "x", roleId: role.id } });
    await db.employee.create({ data: { code: `E-${key()}`, name: "Test Employee", designation: "Associate", department: "Retail", locationId: w.store.id, joiningDate: new Date("2026-01-01"), basicSalary: 1500000, allowances: 300000 } });
    const cfg = { workingDays: 26, pfPercent: 12, pfWageCap: 1500000, esiPercent: 0.75, esiGrossLimit: 2100000, professionalTax: 20000, overtimeRatePerHour: 10000 };
    const run = await inTx((tx) => generatePayrollTx(tx, { month: "2026-11", locationIds: [w.store.id], runLocationId: w.store.id, config: cfg, userId: maker.id }));
    expect(run.status).toBe("DRAFT");
    await expect(inTx((tx) => approvePayrollTx(tx, run.id, maker.id))).rejects.toThrow(/Maker-checker/);
    await inTx((tx) => approvePayrollTx(tx, run.id, checker.id));
    const tb = await trialBalance({ locationIds: [w.store.id] });
    expect(tb.find((a) => a.code === ACC.SALARY_EXPENSE)!.debit).toBe(1800000);
    expect(await trialIsBalanced()).toBe(true);
  });
});

describe("ledger controls", () => {
  it("refuses unbalanced entries and postings into a locked period", async () => {
    await expect(inTx((tx) => postJournal(tx, { memo: "bad", lines: [{ code: ACC.CASH, debit: 100 }, { code: ACC.SALES, credit: 90 }] }))).rejects.toThrow(/balance/);
    await db.systemSetting.upsert({ where: { key: "books.lockedUntil" }, create: { key: "books.lockedUntil", value: "2026-01-31" }, update: { value: "2026-01-31" } });
    await expect(inTx((tx) => postJournal(tx, { date: new Date("2026-01-15T12:00:00+05:30"), memo: "late", lines: [{ code: ACC.CASH, debit: 100 }, { code: ACC.SALES, credit: 100 }] }))).rejects.toThrow(/closed/);
    await db.systemSetting.update({ where: { key: "books.lockedUntil" }, data: { value: "" } });
  });
});
