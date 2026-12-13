import { describe, it, expect } from "vitest";
import { sma, ses, forecastDaily, accuracy, selectMethod, reorderSuggestion, stockoutRisk, buildSeries, weeklyIndices } from "@/lib/forecast";

describe("baseline forecasting", () => {
  it("ignores censored (stock-out) days instead of counting them as zero demand", () => {
    const s = [2, 2, null, null, 2, 2];
    expect(sma(s, 28)).toBe(2);
    expect(ses([1, null, 1, 1])).toBeCloseTo(1, 5);
  });
  it("captures weekly seasonality", () => {
    const weeks = Array.from({ length: 8 }, () => [1, 1, 1, 1, 1, 5, 5]).flat();
    const idx = weeklyIndices(weeks, 0)!;
    expect(idx[5]).toBeGreaterThan(idx[0] * 3);
    const f = forecastDaily(weeks, "SEASONAL_WEEKLY", 7, 0);
    expect(f[5]).toBeGreaterThan(f[0]);
  });
  it("backtests and picks the method with the lowest error", () => {
    const weeks = Array.from({ length: 10 }, () => [0, 1, 0, 1, 1, 6, 7]).flat();
    const best = selectMethod(weeks, 0);
    expect(best.validated).toBe(true);
    expect(best.method).toBe("SEASONAL_WEEKLY");
  });
  it("reports MAE, WAPE and bias", () => {
    const a = accuracy([2, 2, null, 4], [1, 3, 9, 4]);
    expect(a.mae).toBeCloseTo(2 / 3, 5);
    expect(a.wape).toBeCloseTo(2 / 8, 5);
    expect(a.bias).toBeCloseTo(0, 5);
  });
  it("suggests reorders net of available and inbound stock", () => {
    const r = reorderSuggestion({ dailyRate: 1, dailyStd: 0, leadTimeDays: 4, reviewDays: 7, available: 3, inbound: 2, minStock: 0 });
    expect(r.suggested).toBe(6);
    expect(reorderSuggestion({ dailyRate: 0, dailyStd: 0, leadTimeDays: 4, reviewDays: 7, available: 0, inbound: 0, minStock: 2 }).suggested).toBe(2);
    expect(stockoutRisk(2, 4)).toBe("HIGH");
    expect(stockoutRisk(6, 4)).toBe("MEDIUM");
    expect(stockoutRisk(null, 4)).toBe("LOW");
  });
  it("rebuilds daily sales from the stock ledger and marks stock-out days", () => {
    const d = (k: string) => new Date(`${k}T12:00:00+05:30`);
    const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
    const s = buildSeries([{ createdAt: d("2026-12-01"), quantity: -1, type: "POS_SALE" }, { createdAt: d("2026-12-03"), quantity: 4, type: "TRANSFER_IN" }], days, (x) => x.toISOString().slice(0, 10), 1);
    // Day 3 opens with zero stock (refill arrives during the day) → still censored; day 4 has stock but no sale → a real 0.
    expect(s).toEqual([1, null, null, 0]);
  });
});
