"use server";
import { db, inTx } from "@/server/db";
import { requirePermission, assertLocationAccess } from "@/server/auth";
import { run, str, date, type ActionState } from "@/server/action";
import { UserError } from "@/server/errors";
import { audit } from "@/server/audit";
import { recordExpenseTx } from "@/server/services/finance";
import { postJournal } from "@/server/services/ledger";
import { rupeesToPaise, istDateKey } from "@/lib/money";
import { EXPENSE_CATEGORIES } from "@/lib/constants";

export async function expenseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("finance.create");
    const locationId = str(fd, "locationId");
    await assertLocationAccess(user, locationId);
    const category = str(fd, "category");
    if (!EXPENSE_CATEGORIES.includes(category)) throw new UserError("Choose a category");
    const d = date(fd, "date") ?? new Date();
    if (d > new Date()) throw new UserError("Expense date cannot be in the future");
    const description = str(fd, "description");
    if (!description) throw new UserError("Description is required");
    const e = await inTx((tx) => recordExpenseTx(tx, { locationId, category, description, amount: rupeesToPaise(str(fd, "amount")), paidVia: str(fd, "paidVia") === "CASH" ? "CASH" : "BANK", date: d, userId: user.id }));
    return `Expense ${e.number} recorded`;
  }, "/finance");
}

export async function manualJournalAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("finance.manage");
    const memo = str(fd, "memo");
    if (memo.length < 5) throw new UserError("Give a clear narration (at least 5 characters)");
    const lines = [0, 1, 2, 3].map((i) => ({ code: str(fd, `code${i}`), debit: rupeesToPaise(str(fd, `debit${i}`)), credit: rupeesToPaise(str(fd, `credit${i}`)) })).filter((l) => l.code && (l.debit || l.credit));
    if (lines.length < 2) throw new UserError("At least two lines are needed");
    if (lines.some((l) => l.debit && l.credit)) throw new UserError("A line is either debit or credit, not both");
    const locationId = str(fd, "locationId") || null;
    if (locationId) await assertLocationAccess(user, locationId);
    const je = await inTx((tx) => postJournal(tx, { date: date(fd, "date") ?? new Date(), memo: `Manual: ${memo}`, refType: "Manual", locationId, userId: user.id, lines }));
    await audit(db, user.id, "CREATE", "JournalEntry", je.id, `Manual journal ${je.number}`);
    return `Journal ${je.number} posted`;
  }, "/finance");
}

export async function lockBooksAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("finance.manage");
    const v = str(fd, "lockedUntil");
    if (v && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v >= istDateKey())) throw new UserError("Lock date must be a past date (YYYY-MM-DD)");
    await db.systemSetting.upsert({ where: { key: "books.lockedUntil" }, create: { key: "books.lockedUntil", value: v }, update: { value: v } });
    await audit(db, user.id, "UPDATE", "SystemSetting", "books.lockedUntil", v ? `Books locked up to ${v}` : "Books unlocked");
    return v ? `No postings allowed on or before ${v}` : "Books unlocked";
  }, "/finance");
}
