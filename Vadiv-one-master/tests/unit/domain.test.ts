import { describe, it, expect } from "vitest";
import { makeSku, makeBarcode, colourCode, sizeCode } from "@/lib/sku";
import { calculatePayslip } from "@/lib/payroll";
import { computeRfm, segmentOf, estimateClv } from "@/lib/rfm";
import { hasPermission, allPermissionStrings, SYSTEM_ROLES } from "@/lib/permissions";
import { assertBalanced } from "@/server/services/ledger";
import { lineRefund } from "@/server/services/returns";
import { poTotals } from "@/server/services/purchasing";
import { materialRequirements } from "@/server/services/manufacturing";
import { attendanceMetrics } from "@/server/services/hr";
import { toCsv } from "@/server/csv";

const CFG = { workingDays: 26, pfPercent: 12, pfWageCap: 1500000, esiPercent: 0.75, esiGrossLimit: 2100000, professionalTax: 20000, overtimeRatePerHour: 10000 };

describe("SKU & barcode", () => {
  it("builds the documented SKU pattern", () => {
    expect(makeSku("LOA", "SIG", "Brown", "7")).toBe("VAD-LOA-SIG-BRN-07");
    expect(makeSku("for", "oxf-2", "Dark Brown", "UK 10")).toBe("VAD-FOR-OXF2-DBR-10");
    expect(colourCode("Mustard")).toHaveLength(3);
    expect(sizeCode("8")).toBe("08");
  });
  it("makes internal Code128 barcodes, never GTINs", () => {
    expect(makeBarcode(42)).toBe("VD00000042");
    expect(() => makeBarcode(0)).toThrow();
  });
});

describe("payroll", () => {
  it("prorates loss of pay and applies PF cap, ESI limit and PT", () => {
    const s = calculatePayslip({ basicSalary: 1300000, allowances: 300000, lopDays: 2, overtimeMinutes: 120, commissionBase: 10000000, commissionPct: 1 }, CFG);
    expect(s.paidDays).toBe(24);
    expect(s.basic).toBe(Math.round((1300000 * 24) / 26));
    expect(s.overtimePay).toBe(20000);
    expect(s.commission).toBe(100000);
    expect(s.pf).toBe(Math.round((s.basic * 12) / 100));
    expect(s.esi).toBe(Math.ceil((s.gross * 0.75) / 100));
    expect(s.net).toBe(s.gross - s.pf - s.esi - s.professionalTax);
  });
  it("skips ESI above the gross limit and caps PF wages", () => {
    const s = calculatePayslip({ basicSalary: 4000000, allowances: 1000000, lopDays: 0, overtimeMinutes: 0, commissionBase: 0, commissionPct: 0 }, CFG);
    expect(s.esi).toBe(0);
    expect(s.pf).toBe(180000);
  });
});

describe("RFM & CLV", () => {
  it("segments customers by recency, frequency and value", () => {
    const now = new Date("2026-12-01");
    const day = (d: number) => new Date(now.getTime() - d * 86400000);
    const stats = [
      { id: "a", orders: 9, spend: 5000000, lastPurchase: day(3), firstPurchase: day(300) },
      { id: "b", orders: 1, spend: 150000, lastPurchase: day(200), firstPurchase: day(200) },
      ...Array.from({ length: 8 }, (_, i) => ({ id: `x${i}`, orders: 2 + i % 3, spend: 300000 + i * 50000, lastPurchase: day(20 + i * 10), firstPurchase: day(250) })),
    ];
    const r = computeRfm(stats, now);
    expect(r.get("a")!.segment).toBe("Champions");
    expect(["Lost", "Hibernating", "At risk"]).toContain(r.get("b")!.segment);
    expect(segmentOf(5, 5, 5)).toBe("Champions");
    expect(estimateClv({ spend: 0, orders: 0, firstPurchase: null, marginPct: 0.4 })).toBe(0);
  });
});

describe("permissions", () => {
  it("supports exact, module wildcard and super-admin wildcard", () => {
    expect(hasPermission(["sales.view"], "sales.view")).toBe(true);
    expect(hasPermission(["sales.view"], "sales.create")).toBe(false);
    expect(hasPermission(["*"], "payroll.approve")).toBe(true);
    expect(hasPermission(["inventory.*"], "inventory.approve")).toBe(true);
    expect(allPermissionStrings().length).toBeGreaterThan(100);
  });
  it("keeps salary data away from store cashiers", () => {
    const cashier = SYSTEM_ROLES.find((r) => r.name === "Sales Staff")!;
    expect(hasPermission(cashier.permissions, "payroll.view")).toBe(false);
    expect(hasPermission(cashier.permissions, "sales.create")).toBe(true);
  });
});

describe("accounting & document math", () => {
  it("rejects unbalanced journals", () => {
    expect(() => assertBalanced([{ code: "1000", debit: 100 }, { code: "4000", credit: 99 }])).toThrow(/balance/);
    expect(() => assertBalanced([{ code: "1000", debit: -1 }, { code: "4000", credit: -1 }])).toThrow();
    expect(() => assertBalanced([{ code: "1000", debit: 100 }, { code: "4000", credit: 100 }])).not.toThrow();
  });
  it("refunds what the customer actually paid", () => {
    expect(lineRefund({ qty: 2, lineTotal: 359820, taxAmount: 17134, unitCost: 80000 }, 1)).toEqual({ amount: 179910, tax: 8567, cost: 80000 });
  });
  it("totals purchase orders and material requirements", () => {
    expect(poTotals([{ qty: 10, unitCost: 50000, taxRate: 12 }])).toEqual({ subtotal: 500000, tax: 60000, total: 560000 });
    const r = materialRequirements([{ materialId: "m", qtyPerPair: 2.5, material: { name: "Leather", unit: "sq.ft", stock: 100, costPerUnit: 12000 } }], 50);
    expect(r[0]).toMatchObject({ required: 125, shortage: 25, cost: 1500000 });
  });
  it("computes late arrival and overtime against the shift (IST)", () => {
    const at = (hhmm: string) => new Date(`2026-12-01T${hhmm}:00+05:30`);
    expect(attendanceMetrics("10:00", "20:00", at("10:25"), at("21:00"))).toEqual({ lateMinutes: 15, overtimeMinutes: 60 });
    expect(attendanceMetrics("10:00", "20:00", at("10:05"), at("20:20"))).toEqual({ lateMinutes: 0, overtimeMinutes: 0 });
  });
  it("neutralises spreadsheet formulas in CSV exports", () => {
    const csv = toCsv(["a", "b"], [["=HYPERLINK(\"x\")", "-12.5"], ["hi, there", null]]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain("-12.5");
    expect(csv).toContain(`"hi, there"`);
  });
});
