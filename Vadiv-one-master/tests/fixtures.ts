// Small, self-contained fixtures for integration tests. Every call makes new uniquely-coded rows,
// so tests do not depend on each other or on the demo seed.
import { db, inTx } from "@/server/db";
import { CHART_OF_ACCOUNTS } from "@/server/services/ledger";
import { moveStock } from "@/server/services/inventory";

let n = 0;
const uid = () => `${Date.now().toString(36).slice(-4)}${(n++).toString(36)}`.toUpperCase().replace(/[^A-Z0-9]/g, "X");

export async function ensureAccounts() {
  for (const a of CHART_OF_ACCOUNTS) await db.account.upsert({ where: { code: a.code }, create: a, update: {} });
}

export async function makeWorld(opts: { price?: number; cost?: number; stock?: number; franchise?: boolean } = {}) {
  await ensureAccounts();
  const u = uid();
  const tax = await db.taxClass.create({ data: { name: `Footwear ${u}`, rateLow: 5, rateHigh: 18, threshold: 250000 } });
  const cat = await db.category.create({ data: { name: `Cat ${u}`, code: u.slice(-3) + String(n % 10) } });
  const product = await db.product.create({ data: { code: `P${u}`, name: `Test Shoe ${u}`, categoryId: cat.id, taxClassId: tax.id, costPrice: opts.cost ?? 80000, mrp: opts.price ?? 199900, sellingPrice: opts.price ?? 199900, wholesalePrice: 130000, dealerPrice: 140000, minStock: 1 } });
  const variants = await Promise.all(["7", "8"].map((size, i) => db.productVariant.create({ data: { productId: product.id, colour: "Brown", size, sku: `VAD-T-${u}-${size}`, barcode: `VT${u}${i}` } })));
  const wh = await db.location.create({ data: { code: `W${u}`.slice(0, 5), name: `Warehouse ${u}`, type: "CENTRAL_WAREHOUSE" } });
  let franchiseId: string | undefined;
  if (opts.franchise) franchiseId = (await db.franchise.create({ data: { code: `FR-${u.slice(0, 5)}`, name: `Franchise ${u}`, ownerName: "Test Owner", stage: "ACTIVE", royaltyPercent: 4 } })).id;
  const store = await db.location.create({ data: { code: `S${u}`.slice(0, 5), name: `Store ${u}`, type: opts.franchise ? "FRANCHISE_STORE" : "COMPANY_STORE", franchiseId } });
  const stock = opts.stock ?? 5;
  await inTx(async (tx) => {
    for (const v of variants) {
      await moveStock(tx, { variantId: v.id, locationId: wh.id, quantity: 50, type: "GOODS_RECEIPT", unitCost: product.costPrice, userId: null });
      if (stock > 0) await moveStock(tx, { variantId: v.id, locationId: store.id, quantity: stock, type: "GOODS_RECEIPT", unitCost: product.costPrice, userId: null });
    }
  });
  return { product, variants, wh, store, tax, cat, franchiseId };
}

export async function onHand(variantId: string, locationId: string) {
  const l = await db.stockLevel.findUnique({ where: { variantId_locationId: { variantId, locationId } } });
  return l ?? { onHand: 0, reserved: 0, damaged: 0, quarantine: 0 };
}

export async function ledgerSum(variantId: string, locationId: string, bucket = "ON_HAND") {
  const a = await db.inventoryTransaction.aggregate({ where: { variantId, locationId, bucket }, _sum: { quantity: true } });
  return a._sum.quantity ?? 0;
}

export async function trialIsBalanced() {
  const a = await db.journalLine.aggregate({ _sum: { debit: true, credit: true } });
  return (a._sum.debit ?? 0) === (a._sum.credit ?? 0);
}

export const key = () => `test-${uid()}-${Math.random().toString(36).slice(2)}`;
