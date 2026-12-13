// Demand forecasting: transparent statistical baselines, chosen per series by rolling back-testing.
// Pure functions (unit tested). No random numbers anywhere.
//
// Series values are daily unit sales. A value of `null` means the day is CENSORED: the item was
// out of stock, so zero sales do not mean zero demand. Censored days are excluded from fitting.

export type Series = (number | null)[];
export type Method = "SMA28" | "WMA14" | "SES" | "SEASONAL_WEEKLY";
export const MODEL_VERSION = "vadiv-baseline-1.0";

const observed = (s: Series) => s.filter((v): v is number => v !== null);
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

export function sma(s: Series, window = 28): number {
  return mean(observed(s.slice(-window)));
}

export function wma(s: Series, window = 14): number {
  const tail = s.slice(-window);
  let num = 0, den = 0;
  tail.forEach((v, i) => {
    if (v === null) return;
    const w = i + 1;
    num += v * w;
    den += w;
  });
  return den ? num / den : 0;
}

export function ses(s: Series, alpha = 0.2): number {
  const obs = observed(s);
  if (!obs.length) return 0;
  let level = mean(obs.slice(0, Math.min(7, obs.length)));
  for (const v of obs) level = alpha * v + (1 - alpha) * level;
  return level;
}

/** Day-of-week indices (mean of weekday / overall mean); requires >= 8 observed weeks. `startDow` = weekday of s[0]. */
export function weeklyIndices(s: Series, startDow: number): number[] | null {
  const buckets: number[][] = Array.from({ length: 7 }, () => []);
  s.forEach((v, i) => v !== null && buckets[(startDow + i) % 7].push(v));
  if (buckets.some((b) => b.length < 8)) return null;
  const overall = mean(observed(s));
  if (overall === 0) return null;
  return buckets.map((b) => mean(b) / overall);
}

/** Per-day forecast for the next `h` days. */
export function forecastDaily(s: Series, method: Method, h: number, startDow = 0): number[] {
  switch (method) {
    case "SMA28": return Array(h).fill(sma(s, 28));
    case "WMA14": return Array(h).fill(wma(s, 14));
    case "SES": return Array(h).fill(ses(s, 0.2));
    case "SEASONAL_WEEKLY": {
      const idx = weeklyIndices(s, startDow);
      const base = sma(s, 28);
      if (!idx) return Array(h).fill(base);
      const nextDow = (startDow + s.length) % 7;
      return Array.from({ length: h }, (_, i) => base * idx[(nextDow + i) % 7]);
    }
  }
}

export type Accuracy = { mae: number; wape: number | null; bias: number };

/** MAE, WAPE (Σ|e| / Σ actual) and bias (Σ(f − a) / Σ a) over observed days only. */
export function accuracy(actual: Series, predicted: number[]): Accuracy {
  let absErr = 0, err = 0, sumA = 0, n = 0;
  actual.forEach((a, i) => {
    if (a === null) return;
    absErr += Math.abs(predicted[i] - a);
    err += predicted[i] - a;
    sumA += a;
    n++;
  });
  return { mae: n ? absErr / n : 0, wape: sumA > 0 ? absErr / sumA : null, bias: sumA > 0 ? err / sumA : 0 };
}

/** Rolling-origin back-test: several 14-day holdouts; pick the method with the lowest total absolute error. */
export function selectMethod(s: Series, startDow = 0, holdout = 14, folds = 3) {
  const methods: Method[] = ["SMA28", "WMA14", "SES", "SEASONAL_WEEKLY"];
  const results = methods.map((m) => {
    let absErr = 0, err = 0, sumA = 0, n = 0;
    for (let f = folds; f >= 1; f--) {
      const cut = s.length - f * holdout;
      if (cut < 28) continue;
      const train = s.slice(0, cut);
      const test = s.slice(cut, cut + holdout);
      const pred = forecastDaily(train, m, test.length, startDow);
      test.forEach((a, i) => {
        if (a === null) return;
        absErr += Math.abs(pred[i] - a);
        err += pred[i] - a;
        sumA += a;
        n++;
      });
    }
    return { method: m, mae: n ? absErr / n : null, wape: sumA > 0 ? absErr / sumA : null, bias: sumA > 0 ? err / sumA : null, n };
  });
  const scored = results.filter((r) => r.n > 0 && r.mae !== null);
  if (!scored.length) return { method: "SMA28" as Method, mae: null, wape: null, bias: null, validated: false };
  scored.sort((a, b) => a.mae! - b.mae!);
  return { ...scored[0], validated: true };
}

/** Lead-time-aware reorder suggestion with safety stock (service level ≈ 95%, z = 1.65). */
export function reorderSuggestion(p: { dailyRate: number; dailyStd: number; leadTimeDays: number; reviewDays: number; available: number; inbound: number; minStock: number }) {
  const cover = p.leadTimeDays + p.reviewDays;
  const safety = 1.65 * p.dailyStd * Math.sqrt(p.leadTimeDays);
  const target = Math.max(p.dailyRate * cover + safety, p.minStock);
  const position = p.available + p.inbound;
  return { target, suggested: Math.max(0, Math.ceil(target - position)), safety };
}

export function stdDev(s: Series): number {
  const obs = observed(s);
  if (obs.length < 2) return 0;
  const m = mean(obs);
  return Math.sqrt(obs.reduce((a, v) => a + (v - m) ** 2, 0) / (obs.length - 1));
}

/** Stockout risk from days of cover vs lead time. */
export function stockoutRisk(daysOfCover: number | null, leadTimeDays: number): "HIGH" | "MEDIUM" | "LOW" {
  if (daysOfCover === null) return "LOW";
  if (daysOfCover < leadTimeDays) return "HIGH";
  if (daysOfCover < leadTimeDays * 2) return "MEDIUM";
  return "LOW";
}

/**
 * Rebuild daily sales and censoring flags for one SKU-location from the ledger.
 * `txns` are ledger rows (oldest first) with ON_HAND bucket; `currentOnHand` is today's balance.
 * A day is censored when it starts with zero stock and nothing was sold.
 */
export function buildSeries(
  txns: { createdAt: Date; quantity: number; type: string }[],
  dayKeys: string[],
  dayOf: (d: Date) => string,
  openingBalance: number,
): Series {
  const sales = new Map<string, number>();
  const delta = new Map<string, number>();
  for (const t of txns) {
    const k = dayOf(t.createdAt);
    delta.set(k, (delta.get(k) ?? 0) + t.quantity);
    if (t.type === "POS_SALE" || t.type === "ONLINE_SALE") sales.set(k, (sales.get(k) ?? 0) - t.quantity);
  }
  let balance = openingBalance;
  return dayKeys.map((k) => {
    const start = balance;
    balance += delta.get(k) ?? 0;
    const sold = sales.get(k) ?? 0;
    return start <= 0 && sold === 0 ? null : sold;
  });
}
