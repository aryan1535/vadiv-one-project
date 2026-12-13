import { describe, it, expect } from "vitest";
import { rupeesToPaise, taxFromInclusive, slabRate, allocate, formatINR, financialYear } from "@/lib/money";
import { priceCart, settlePayments, type PriceLineInput } from "@/lib/pricing";

const TAX = { rateLow: 5, rateHigh: 18, threshold: 250000 };
const line = (o: Partial<PriceLineInput> = {}): PriceLineInput => ({ variantId: "v1", productId: "p1", categoryId: "c1", qty: 1, unitPrice: 199900, unitCost: 80000, discountEligible: true, tax: TAX, ...o });

describe("money", () => {
  it("parses rupees to integer paise without float drift", () => {
    expect(rupeesToPaise("1,299.50")).toBe(129950);
    expect(rupeesToPaise("₹ 0.1")).toBe(10);
    expect(rupeesToPaise("19.99")).toBe(1999);
    expect(rupeesToPaise("")).toBe(0);
    expect(() => rupeesToPaise("12.345")).toThrow();
    expect(() => rupeesToPaise("abc")).toThrow();
  });
  it("extracts GST from tax-inclusive prices", () => {
    expect(taxFromInclusive(105000, 5)).toBe(5000);
    expect(taxFromInclusive(118000, 18)).toBe(18000);
    expect(taxFromInclusive(100000, 0)).toBe(0);
  });
  it("applies the footwear price slab at the threshold", () => {
    expect(slabRate(250000, TAX)).toBe(5);
    expect(slabRate(250001, TAX)).toBe(18);
  });
  it("allocates without losing a paisa", () => {
    const parts = allocate(1000, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(allocate(0, [0, 0])).toEqual([0, 0]);
  });
  it("formats INR and financial years", () => {
    expect(formatINR(12345678, { compact: true })).toBe("₹1.23 L");
    expect(financialYear(new Date("2026-03-31T12:00:00+05:30"))).toBe("2025-26");
    expect(financialYear(new Date("2026-04-01T12:00:00+05:30"))).toBe("2026-27");
  });
});

describe("priceCart", () => {
  it("computes GST per line with the post-discount slab", () => {
    // ₹2,699 shoe: 18% slab; after 10% off it is ₹2,429.10 → 5% slab.
    const full = priceCart([line({ unitPrice: 269900 })]);
    expect(full.lines[0].taxRate).toBe(18);
    const disc = priceCart([line({ unitPrice: 269900 })], { manualDiscountPct: 10 });
    expect(disc.lines[0].taxRate).toBe(5);
    expect(disc.total).toBe(269900 - 26990);
    expect(disc.taxTotal).toBe(taxFromInclusive(disc.total, 5));
  });
  it("applies a category promotion only to eligible lines and respects caps", () => {
    const promo = { id: "pr", type: "PERCENT", value: 20, scope: "CATEGORY", categoryId: "c1", minOrder: 0, maxDiscount: 30000 };
    const r = priceCart([line(), line({ variantId: "v2", categoryId: "c2" })], { promotion: promo });
    expect(r.lines[0].promoDiscount).toBe(30000); // 20% of 1999 = 399.80, capped at 300
    expect(r.lines[1].promoDiscount).toBe(0);
    expect(r.promotionApplied).toBe(true);
  });
  it("enforces minimum order and non-discountable items", () => {
    const promo = { id: "pr", type: "FIXED", value: 50000, scope: "ALL", minOrder: 500000, maxDiscount: 0 };
    const r = priceCart([line()], { promotion: promo });
    expect(r.promotionApplied).toBe(false);
    expect(r.promotionMessage).toMatch(/Minimum/);
    const r2 = priceCart([line({ discountEligible: false })], { manualDiscountPct: 15 });
    expect(r2.discountTotal).toBe(0);
  });
  it("rejects bad quantities and discounts", () => {
    expect(() => priceCart([line({ qty: 0 })])).toThrow();
    expect(() => priceCart([line({ qty: 1.5 })])).toThrow();
    expect(() => priceCart([line()], { manualDiscountPct: 120 })).toThrow();
  });
});

describe("settlePayments", () => {
  it("allows split payments and cash change only", () => {
    expect(settlePayments(100000, [{ method: "UPI", amount: 60000 }, { method: "CASH", amount: 50000 }]).change).toBe(10000);
    expect(() => settlePayments(100000, [{ method: "UPI", amount: 110000 }])).toThrow(/Only cash/);
    expect(() => settlePayments(100000, [{ method: "CASH", amount: 90000 }])).toThrow(/do not cover/);
    expect(() => settlePayments(100000, [])).toThrow();
  });
});
