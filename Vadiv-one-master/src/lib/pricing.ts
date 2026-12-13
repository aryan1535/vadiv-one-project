// Cart pricing engine: promotions, manual discount and GST. Pure (unit tested).
import { allocate, slabRate, taxFromInclusive } from "./money";

export type PriceLineInput = {
  variantId: string;
  productId: string;
  categoryId: string;
  qty: number;
  unitPrice: number; // tax inclusive, paise
  unitCost: number;
  discountEligible: boolean;
  tax: { rateLow: number; rateHigh: number; threshold: number };
};

export type PromotionRule = {
  id: string;
  type: "PERCENT" | "FIXED" | string;
  value: number;
  scope: "ALL" | "CATEGORY" | "PRODUCT" | string;
  categoryId?: string | null;
  productId?: string | null;
  minOrder: number;
  maxDiscount: number;
};

export type PricedLine = PriceLineInput & {
  gross: number;
  promoDiscount: number;
  manualDiscount: number;
  discount: number;
  net: number;
  taxRate: number;
  taxAmount: number;
};

export type CartTotals = {
  lines: PricedLine[];
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  total: number;
  costTotal: number;
  promotionApplied: boolean;
  promotionMessage?: string;
};

export function promotionAppliesTo(p: PromotionRule, l: PriceLineInput): boolean {
  if (!l.discountEligible) return false;
  if (p.scope === "CATEGORY") return l.categoryId === p.categoryId;
  if (p.scope === "PRODUCT") return l.productId === p.productId;
  return true;
}

export function priceCart(input: PriceLineInput[], opts: { promotion?: PromotionRule | null; manualDiscountPct?: number } = {}): CartTotals {
  for (const l of input) {
    if (!Number.isInteger(l.qty) || l.qty <= 0) throw new Error("Quantity must be a positive whole number");
    if (l.unitPrice < 0) throw new Error("Price cannot be negative");
  }
  const lines: PricedLine[] = input.map((l) => ({
    ...l, gross: l.unitPrice * l.qty, promoDiscount: 0, manualDiscount: 0, discount: 0, net: 0, taxRate: 0, taxAmount: 0,
  }));

  let promotionApplied = false;
  let promotionMessage: string | undefined;
  const p = opts.promotion;
  if (p) {
    const eligible = lines.filter((l) => promotionAppliesTo(p, l));
    const eligibleSubtotal = eligible.reduce((a, l) => a + l.gross, 0);
    if (eligible.length === 0) promotionMessage = "No items in the cart qualify for this promotion";
    else if (eligibleSubtotal < p.minOrder) promotionMessage = "Minimum order value for this promotion not reached";
    else {
      let totalDiscount = p.type === "PERCENT" ? Math.round((eligibleSubtotal * p.value) / 100) : Math.min(p.value, eligibleSubtotal);
      if (p.maxDiscount > 0) totalDiscount = Math.min(totalDiscount, p.maxDiscount);
      const parts = allocate(totalDiscount, eligible.map((l) => l.gross));
      eligible.forEach((l, i) => (l.promoDiscount = parts[i]));
      promotionApplied = totalDiscount > 0;
    }
  }

  const pct = opts.manualDiscountPct ?? 0;
  if (pct < 0 || pct > 100) throw new Error("Discount percent must be between 0 and 100");
  for (const l of lines) {
    if (pct > 0 && l.discountEligible) l.manualDiscount = Math.round(((l.gross - l.promoDiscount) * pct) / 100);
    l.discount = l.promoDiscount + l.manualDiscount;
    l.net = l.gross - l.discount;
    // GST slab decided on the actual per-pair transaction value after discount.
    l.taxRate = slabRate(Math.round(l.net / l.qty), l.tax);
    l.taxAmount = taxFromInclusive(l.net, l.taxRate);
  }

  const sum = (f: (l: PricedLine) => number) => lines.reduce((a, l) => a + f(l), 0);
  return {
    lines,
    subtotal: sum((l) => l.gross),
    discountTotal: sum((l) => l.discount),
    taxTotal: sum((l) => l.taxAmount),
    total: sum((l) => l.net),
    costTotal: sum((l) => l.unitCost * l.qty),
    promotionApplied,
    promotionMessage,
  };
}

/** Validate a split payment against the bill total. Returns change due (cash only). */
export function settlePayments(total: number, payments: { method: string; amount: number }[]): { change: number } {
  if (payments.length === 0) throw new Error("Add at least one payment");
  for (const p of payments) if (!Number.isInteger(p.amount) || p.amount <= 0) throw new Error("Payment amounts must be positive");
  const paid = payments.reduce((a, p) => a + p.amount, 0);
  if (paid < total) throw new Error("Payments do not cover the bill total");
  const over = paid - total;
  const cash = payments.filter((p) => p.method === "CASH").reduce((a, p) => a + p.amount, 0);
  if (over > cash) throw new Error("Only cash payments can exceed the bill total (change)");
  return { change: over };
}
