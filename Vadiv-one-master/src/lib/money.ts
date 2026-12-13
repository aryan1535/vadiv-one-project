// Money helpers. All amounts are integer paise. Pure functions (unit tested).

export const IST = "Asia/Kolkata";

export function rupeesToPaise(input: string | number | null | undefined): number {
  if (input === null || input === undefined || input === "") return 0;
  const s = String(input).replace(/[,₹\s]/g, "");
  if (!/^-?\d+(\.\d{0,2})?$/.test(s)) throw new Error(`Invalid amount: ${input}`);
  const neg = s.startsWith("-");
  const [whole, frac = ""] = s.replace("-", "").split(".");
  const paise = Number(whole) * 100 + Number((frac + "00").slice(0, 2));
  return neg ? -paise : paise;
}

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inr0 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export function formatINR(paise: number, opts: { compact?: boolean; noDecimals?: boolean } = {}): string {
  const r = paise / 100;
  if (opts.compact) {
    const abs = Math.abs(r);
    if (abs >= 1e7) return `₹${(r / 1e7).toFixed(2)} Cr`;
    if (abs >= 1e5) return `₹${(r / 1e5).toFixed(2)} L`;
    if (abs >= 1e3) return `₹${(r / 1e3).toFixed(1)}K`;
  }
  return opts.noDecimals ? inr0.format(r) : inr.format(r);
}

export function paiseToRupeeString(paise: number): string {
  return (paise / 100).toFixed(2);
}

/**
 * GST contained in a tax-inclusive amount (Indian MRP is inclusive).
 * tax = amount * rate / (100 + rate), rounded to the nearest paisa.
 */
export function taxFromInclusive(amountInclusive: number, ratePct: number): number {
  if (ratePct <= 0) return 0;
  return Math.round((amountInclusive * ratePct) / (100 + ratePct));
}

/** Rate for a price-slab tax class (e.g. footwear slabs). */
export function slabRate(unitPricePaise: number, tc: { rateLow: number; rateHigh: number; threshold: number }): number {
  return unitPricePaise <= tc.threshold ? tc.rateLow : tc.rateHigh;
}

/** Split an integer amount proportionally to weights, with the remainder going to the largest weight. */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) return weights.map(() => 0);
  const parts = weights.map((w) => Math.floor((total * w) / sum));
  let rem = total - parts.reduce((a, b) => a + b, 0);
  const order = weights.map((w, i) => [w, i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; rem > 0; k = (k + 1) % order.length, rem--) parts[order[k][1]]++;
  return parts;
}

export function formatDate(d: Date | string | null | undefined, withTime = false): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleString("en-IN", {
    timeZone: IST,
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

/** YYYY-MM-DD for a Date in IST. */
export function istDateKey(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** UTC instant for 00:00 IST on the given IST date key. */
export function istStartOfDay(key: string): Date {
  return new Date(`${key}T00:00:00+05:30`);
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * 86400000);
}

/** Indian financial year label, e.g. 2026-27 for dates Apr 2026 – Mar 2027. */
export function financialYear(d: Date = new Date()): string {
  const [y, m] = istDateKey(d).split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}
