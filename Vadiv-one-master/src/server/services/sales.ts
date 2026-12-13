import type { Tx } from "../db";
import { inTx } from "../db";
import { UserError } from "../errors";
import { nextNumber } from "../numbering";
import { audit } from "../audit";
import { moveStock } from "./inventory";
import { postJournal, accountForPayment } from "./ledger";
import { priceCart, settlePayments, type PromotionRule, type PriceLineInput } from "@/lib/pricing";
import { ACC, SELLING_TYPES } from "@/lib/constants";

export type SaleInput = {
  locationId: string;
  customerId?: string | null;
  lines: { variantId: string; qty: number }[];
  couponCode?: string | null;
  manualDiscountPct?: number;
  payments: { method: string; amount: number; reference?: string | null }[];
  idempotencyKey: string;
  userId: string | null;
  channel?: "POS" | "ONLINE";
  notes?: string;
  at?: Date; // demo seed only
  discountApproved?: boolean; // set by caller after manager approval check
  maxDiscountPct?: number;
};

export function variantPrice(v: { sellingPrice: number | null; costPrice: number | null; product: { sellingPrice: number; costPrice: number; wholesalePrice: number } }, locationType: string) {
  const price = v.sellingPrice ?? v.product.sellingPrice;
  // Franchise stock is bought from Vadiv at the wholesale price; that is their cost.
  const cost = locationType === "FRANCHISE_STORE" ? v.product.wholesalePrice : v.costPrice ?? v.product.costPrice;
  return { price, cost };
}

export async function loadPricingLines(tx: Tx, locationType: string, lines: { variantId: string; qty: number }[]): Promise<PriceLineInput[]> {
  const merged = new Map<string, number>();
  for (const l of lines) merged.set(l.variantId, (merged.get(l.variantId) ?? 0) + l.qty);
  const variants = await tx.productVariant.findMany({
    where: { id: { in: [...merged.keys()] } },
    include: { product: { include: { taxClass: true } } },
  });
  if (variants.length !== merged.size) throw new UserError("One or more items no longer exist");
  return variants.map((v) => {
    if (!v.active || v.product.status !== "ACTIVE") throw new UserError(`${v.sku} is not active for sale`);
    const { price, cost } = variantPrice(v, locationType);
    return {
      variantId: v.id,
      productId: v.productId,
      categoryId: v.product.categoryId,
      qty: merged.get(v.id)!,
      unitPrice: price,
      unitCost: cost,
      discountEligible: v.product.discountEligible,
      tax: v.product.taxClass,
    };
  });
}

/** Active approved promotions at a location on a date. */
export async function activePromotions(tx: Tx, locationId: string, at: Date) {
  const promos = await tx.promotion.findMany({ where: { status: "APPROVED", startDate: { lte: at }, endDate: { gte: at } } });
  return promos.filter((p) => !p.locationIds || p.locationIds.split(",").includes(locationId));
}

/** Pick the promotion: the coupon if given (must be valid), else the best automatic one. No stacking. */
export async function choosePromotion(tx: Tx, locationId: string, at: Date, couponCode: string | null | undefined, lines: PriceLineInput[]) {
  const promos = await activePromotions(tx, locationId, at);
  if (couponCode) {
    const p = promos.find((x) => x.code && x.code.toUpperCase() === couponCode.trim().toUpperCase());
    if (!p) throw new UserError("Coupon is invalid, expired, or not valid at this store");
    return p;
  }
  let best: (typeof promos)[number] | null = null;
  let bestDisc = 0;
  for (const p of promos.filter((x) => !x.code)) {
    const d = priceCart(lines, { promotion: p as PromotionRule }).discountTotal;
    if (d > bestDisc) { best = p; bestDisc = d; }
  }
  return best;
}

export async function createSale(input: SaleInput) {
  return inTx((tx) => createSaleTx(tx, input));
}

export async function createSaleTx(tx: Tx, input: SaleInput) {
  if (!input.idempotencyKey) throw new UserError("Missing idempotency key");
  // Idempotency: a retried submission returns the original sale instead of deducting stock twice.
  const existing = await tx.sale.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) return existing;
  if (input.lines.length === 0) throw new UserError("Cart is empty");

  const at = input.at ?? new Date();
  const location = await tx.location.findUniqueOrThrow({ where: { id: input.locationId } });
  if (!SELLING_TYPES.includes(location.type as never) || location.status !== "ACTIVE") throw new UserError("Sales can only be made at an active store");

  const priceLines = await loadPricingLines(tx, location.type, input.lines);
  const promo = await choosePromotion(tx, location.id, at, input.couponCode, priceLines);
  const pct = input.manualDiscountPct ?? 0;
  if (pct > (input.maxDiscountPct ?? 100) && !input.discountApproved) throw new UserError("Manager approval is required for this discount");
  const priced = priceCart(priceLines, { promotion: promo as PromotionRule | null, manualDiscountPct: pct });
  if (input.couponCode && !priced.promotionApplied) throw new UserError(priced.promotionMessage ?? "Coupon does not apply to this cart");
  const { change } = settlePayments(priced.total, input.payments);

  let customer = null;
  if (input.customerId) customer = await tx.customer.findUniqueOrThrow({ where: { id: input.customerId } });
  const creditUsed = input.payments.filter((p) => p.method === "STORE_CREDIT").reduce((a, p) => a + p.amount, 0);
  if (creditUsed > 0) {
    if (!customer) throw new UserError("Select the customer to pay with store credit");
    const r = await tx.customer.updateMany({ where: { id: customer.id, storeCredit: { gte: creditUsed } }, data: { storeCredit: { decrement: creditUsed } } });
    if (r.count !== 1) throw new UserError("Customer does not have enough store credit");
  }

  const number = await nextNumber(tx, "INV", { location: location.code, date: at });
  // Change is given back from cash, so record the net cash actually retained.
  let changeLeft = change;
  const payments = input.payments.map((p) => {
    let amount = p.amount;
    if (p.method === "CASH" && changeLeft > 0) {
      const d = Math.min(changeLeft, amount);
      amount -= d; changeLeft -= d;
    }
    return { method: p.method, amount, reference: p.reference?.slice(0, 40) || null, createdAt: at };
  }).filter((p) => p.amount > 0);

  const sale = await tx.sale.create({
    data: {
      number,
      idempotencyKey: input.idempotencyKey,
      locationId: location.id,
      customerId: customer?.id,
      cashierId: input.userId,
      channel: input.channel ?? "POS",
      subtotal: priced.subtotal,
      discountTotal: priced.discountTotal,
      taxTotal: priced.taxTotal,
      total: priced.total,
      costTotal: priced.costTotal,
      promotionId: priced.promotionApplied ? promo?.id : null,
      couponCode: input.couponCode?.toUpperCase() || null,
      notes: input.notes,
      createdAt: at,
      items: {
        create: priced.lines.map((l) => ({
          variantId: l.variantId, qty: l.qty, unitPrice: l.unitPrice, discount: l.discount,
          taxRate: l.taxRate, taxAmount: l.taxAmount, lineTotal: l.net, unitCost: l.unitCost,
        })),
      },
      payments: { create: payments },
    },
  });

  for (const l of priced.lines) {
    await moveStock(tx, {
      variantId: l.variantId, locationId: location.id, quantity: -l.qty,
      type: input.channel === "ONLINE" ? "ONLINE_SALE" : "POS_SALE",
      unitCost: l.unitCost, refType: "Sale", refId: sale.id, userId: input.userId, at: input.at,
    });
  }

  if (customer) {
    const points = Math.floor(priced.total / 10000); // 1 point per ₹100
    await tx.customer.update({ where: { id: customer.id }, data: { loyaltyPoints: { increment: points } } });
  }

  const paymentByAccount = new Map<string, number>();
  for (const p of payments) {
    const acc = accountForPayment(p.method);
    paymentByAccount.set(acc, (paymentByAccount.get(acc) ?? 0) + p.amount);
  }
  await postJournal(tx, {
    date: at,
    memo: `Sale ${number}`,
    refType: "Sale",
    refId: sale.id,
    locationId: location.id,
    userId: input.userId,
    lines: [
      ...[...paymentByAccount].map(([code, debit]) => ({ code, debit })),
      { code: ACC.SALES, credit: priced.total - priced.taxTotal },
      { code: ACC.GST_OUTPUT, credit: priced.taxTotal },
      { code: ACC.COGS, debit: priced.costTotal },
      { code: ACC.INVENTORY, credit: priced.costTotal },
    ],
  });
  if (!input.at) await audit(tx, input.userId, "CREATE", "Sale", sale.id, `Sale ${number} for ₹${(priced.total / 100).toFixed(2)}`);
  return sale;
}

/** Preview totals for the POS without writing anything. */
export async function quoteCart(tx: Tx, locationId: string, lines: { variantId: string; qty: number }[], couponCode?: string | null, manualDiscountPct = 0) {
  const location = await tx.location.findUniqueOrThrow({ where: { id: locationId } });
  const priceLines = await loadPricingLines(tx, location.type, lines);
  let promo = null;
  let couponError: string | undefined;
  try {
    promo = await choosePromotion(tx, locationId, new Date(), couponCode, priceLines);
  } catch (e) {
    couponError = (e as Error).message;
    promo = await choosePromotion(tx, locationId, new Date(), null, priceLines);
  }
  const priced = priceCart(priceLines, { promotion: promo as PromotionRule | null, manualDiscountPct });
  return { ...priced, promotionName: priced.promotionApplied ? promo?.name : undefined, couponError: couponError ?? (couponCode && !priced.promotionApplied ? priced.promotionMessage : undefined) };
}
