// RFM scoring, segments, churn risk and simple CLV. Pure (unit tested).

export type CustomerStats = { id: string; lastPurchase: Date | null; orders: number; spend: number; firstPurchase: Date | null };

/** Quintile score 1..5 of value within sorted array (higher value → higher score unless `invert`). */
export function quintile(value: number, sorted: number[], invert = false): number {
  if (!sorted.length) return 3;
  const idx = sorted.filter((v) => v <= value).length / sorted.length; // percentile 0..1
  const s = Math.min(5, Math.max(1, Math.ceil(idx * 5)));
  return invert ? 6 - s : s;
}

export function segmentOf(r: number, f: number, m: number): string {
  if (r >= 4 && f >= 4 && m >= 4) return "Champions";
  if (r >= 3 && f >= 3) return "Loyal";
  if (r >= 4 && f <= 2) return "New / promising";
  if (r <= 2 && f >= 3) return "At risk";
  if (r <= 2 && f <= 2 && m >= 4) return "Can't lose";
  if (r <= 1) return "Hibernating";
  return "Needs attention";
}

export function computeRfm(stats: CustomerStats[], now = new Date()) {
  const buyers = stats.filter((s) => s.orders > 0 && s.lastPurchase);
  const rec = buyers.map((s) => (now.getTime() - s.lastPurchase!.getTime()) / 86400000).sort((a, b) => a - b);
  const freq = buyers.map((s) => s.orders).sort((a, b) => a - b);
  const mon = buyers.map((s) => s.spend).sort((a, b) => a - b);
  return new Map(buyers.map((s) => {
    const days = (now.getTime() - s.lastPurchase!.getTime()) / 86400000;
    const r = quintile(days, rec, true), f = quintile(s.orders, freq), m = quintile(s.spend, mon);
    // Churn risk: time since last purchase relative to the customer's own average gap.
    const spanDays = s.firstPurchase ? (s.lastPurchase!.getTime() - s.firstPurchase.getTime()) / 86400000 : 0;
    const gap = s.orders > 1 ? spanDays / (s.orders - 1) : 90;
    const ratio = days / Math.max(gap, 14);
    const churn = ratio > 3 ? "HIGH" : ratio > 1.5 ? "MEDIUM" : "LOW";
    return [s.id, { r, f, m, score: `${r}${f}${m}`, segment: segmentOf(r, f, m), recencyDays: Math.round(days), churn, avgGapDays: Math.round(gap) }];
  }));
}

/** Simple historic CLV: average order value × orders per year × expected lifespan × gross margin. */
export function estimateClv(p: { spend: number; orders: number; firstPurchase: Date | null; marginPct: number; lifespanYears?: number }, now = new Date()) {
  if (!p.orders || !p.firstPurchase) return 0;
  const years = Math.max((now.getTime() - p.firstPurchase.getTime()) / (365 * 86400000), 0.25);
  const perYear = p.orders / years;
  const aov = p.spend / p.orders;
  return Math.round(aov * perYear * (p.lifespanYears ?? 3) * p.marginPct);
}
