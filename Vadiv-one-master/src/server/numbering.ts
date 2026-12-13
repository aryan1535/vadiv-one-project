import type { Tx } from "./db";
import { financialYear } from "@/lib/money";

/** Gap-free sequential document numbers, e.g. INV/JLN/2026-27/000042. Must run inside the same transaction as the document insert. */
export async function nextNumber(tx: Tx, prefix: string, opts: { location?: string; date?: Date; pad?: number } = {}): Promise<string> {
  const fy = financialYear(opts.date ?? new Date());
  const key = [prefix, opts.location, fy].filter(Boolean).join("/");
  const c = await tx.counter.upsert({ where: { key }, create: { key, value: 1 }, update: { value: { increment: 1 } } });
  return `${key}/${String(c.value).padStart(opts.pad ?? 5, "0")}`;
}
