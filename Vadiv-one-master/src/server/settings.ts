import { db } from "./db";

export const DEFAULT_SETTINGS: Record<string, string> = {
  "company.name": "Vadiv Footwear",
  "company.gstin": "",
  "company.address": "Jalna, Maharashtra",
  "company.state": "Maharashtra",
  "pos.maxDiscountPctWithoutApproval": "10",
  "pos.allowNegativeStock": "false",
  "returns.windowDays": "15",
  "loyalty.pointsPer100": "1",
  "payroll.pfPercent": "12",
  "payroll.pfWageCap": "1500000",
  "payroll.esiPercent": "0.75",
  "payroll.esiGrossLimit": "2100000",
  "payroll.professionalTax": "20000",
  "payroll.overtimeRatePerHour": "10000",
  "payroll.workingDays": "26",
  "books.lockedUntil": "",
  "lowstock.popupCooldownHours": "12",
};

export async function getSetting(key: string): Promise<string> {
  const row = await db.systemSetting.findUnique({ where: { key } });
  return row?.value ?? DEFAULT_SETTINGS[key] ?? "";
}
export async function getNumberSetting(key: string): Promise<number> {
  const n = Number(await getSetting(key));
  return Number.isFinite(n) ? n : 0;
}
export async function getAllSettings(): Promise<Record<string, string>> {
  const rows = await db.systemSetting.findMany();
  return { ...DEFAULT_SETTINGS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
}
