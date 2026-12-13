import type { Tx } from "../db";
import { UserError } from "../errors";
import { nextNumber } from "../numbering";
import { ACC, type PaymentMethod } from "@/lib/constants";

export type JournalLineInput = { code: string; debit?: number; credit?: number };

/** Validate that journal lines balance. Pure, exported for tests. */
export function assertBalanced(lines: JournalLineInput[]) {
  let dr = 0, cr = 0;
  for (const l of lines) {
    const d = l.debit ?? 0, c = l.credit ?? 0;
    if (!Number.isInteger(d) || !Number.isInteger(c) || d < 0 || c < 0) throw new UserError("Journal amounts must be non-negative whole paise");
    dr += d; cr += c;
  }
  if (dr !== cr) throw new UserError(`Journal does not balance: debits ${dr} ≠ credits ${cr}`);
  if (dr === 0) throw new UserError("Journal entry has no amount");
}

/** Post a balanced double-entry journal. Throws when unbalanced or when the period is closed. */
export async function postJournal(
  tx: Tx,
  e: { date?: Date; memo: string; refType?: string; refId?: string; locationId?: string | null; userId?: string | null; lines: JournalLineInput[] },
) {
  const lines = e.lines.filter((l) => (l.debit ?? 0) !== 0 || (l.credit ?? 0) !== 0);
  assertBalanced(lines);
  const date = e.date ?? new Date();
  const lock = await tx.systemSetting.findUnique({ where: { key: "books.lockedUntil" } });
  if (lock?.value && date <= new Date(`${lock.value}T23:59:59+05:30`)) throw new UserError(`Books are closed up to ${lock.value}; cannot post into a closed period`);

  const codes = [...new Set(lines.map((l) => l.code))];
  const accounts = await tx.account.findMany({ where: { code: { in: codes } } });
  const byCode = new Map(accounts.map((a) => [a.code, a.id]));
  for (const c of codes) if (!byCode.has(c)) throw new Error(`Account ${c} missing from chart of accounts`);

  return tx.journalEntry.create({
    data: {
      number: await nextNumber(tx, "JV", { date }),
      date,
      memo: e.memo,
      refType: e.refType,
      refId: e.refId,
      locationId: e.locationId ?? null,
      createdById: e.userId ?? null,
      lines: { create: lines.map((l) => ({ accountId: byCode.get(l.code)!, debit: l.debit ?? 0, credit: l.credit ?? 0 })) },
    },
  });
}

export function accountForPayment(method: PaymentMethod | string): string {
  switch (method) {
    case "CASH": return ACC.CASH;
    case "BANK_TRANSFER": return ACC.BANK;
    case "STORE_CREDIT":
    case "GIFT_CARD": return ACC.STORE_CREDIT;
    default: return ACC.CARD_UPI_CLEARING; // UPI, cards settle to bank later
  }
}

export const CHART_OF_ACCOUNTS: { code: string; name: string; type: string }[] = [
  { code: ACC.CASH, name: "Cash in hand", type: "ASSET" },
  { code: ACC.BANK, name: "Bank account", type: "ASSET" },
  { code: ACC.CARD_UPI_CLEARING, name: "UPI / card settlement clearing", type: "ASSET" },
  { code: ACC.AR_CUSTOMERS, name: "Accounts receivable - customers", type: "ASSET" },
  { code: ACC.AR_FRANCHISE, name: "Accounts receivable - franchises", type: "ASSET" },
  { code: ACC.INVENTORY, name: "Inventory - finished goods", type: "ASSET" },
  { code: ACC.RAW_MATERIALS, name: "Inventory - raw materials", type: "ASSET" },
  { code: ACC.WIP, name: "Work in progress", type: "ASSET" },
  { code: ACC.GST_INPUT, name: "GST input credit", type: "ASSET" },
  { code: ACC.AP_SUPPLIERS, name: "Accounts payable - suppliers", type: "LIABILITY" },
  { code: ACC.AP_VADIV, name: "Payable to Vadiv (franchise books)", type: "LIABILITY" },
  { code: ACC.GRNI, name: "Goods received not invoiced", type: "LIABILITY" },
  { code: ACC.GST_OUTPUT, name: "GST output payable", type: "LIABILITY" },
  { code: ACC.SALARY_PAYABLE, name: "Salaries payable", type: "LIABILITY" },
  { code: ACC.STATUTORY_PAYABLE, name: "PF / ESI / PT / TDS payable", type: "LIABILITY" },
  { code: ACC.STORE_CREDIT, name: "Customer store credit & gift cards", type: "LIABILITY" },
  { code: ACC.EQUITY, name: "Owner's equity", type: "EQUITY" },
  { code: ACC.SALES, name: "Retail sales", type: "INCOME" },
  { code: ACC.SALES_RETURNS, name: "Sales returns", type: "INCOME" },
  { code: ACC.FRANCHISE_SALES, name: "Franchise wholesale sales", type: "INCOME" },
  { code: ACC.ROYALTY_INCOME, name: "Franchise royalty & fees", type: "INCOME" },
  { code: ACC.COGS, name: "Cost of goods sold", type: "EXPENSE" },
  { code: ACC.SALARY_EXPENSE, name: "Salaries & wages", type: "EXPENSE" },
  { code: ACC.OPERATING_EXPENSE, name: "Operating expenses", type: "EXPENSE" },
  { code: ACC.INVENTORY_LOSS, name: "Inventory loss / damage / shrinkage", type: "EXPENSE" },
  { code: ACC.PRODUCTION_VARIANCE, name: "Production absorption / variance", type: "EXPENSE" },
];
