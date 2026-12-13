"use server";
import { redirect } from "next/navigation";
import { db, inTx } from "@/server/db";
import { requirePermission, assertLocationAccess } from "@/server/auth";
import { run, str, optStr, int, date, type ActionState } from "@/server/action";
import { UserError } from "@/server/errors";
import { audit } from "@/server/audit";
import { nextNumber } from "@/server/numbering";
import { postJournal } from "@/server/services/ledger";
import { recordFranchisePaymentTx } from "@/server/services/finance";
import { rupeesToPaise, istStartOfDay } from "@/lib/money";
import { ACC, FRANCHISE_STAGES } from "@/lib/constants";

function franchiseData(fd: FormData) {
  return {
    name: str(fd, "name"), ownerName: str(fd, "ownerName"), legalEntity: optStr(fd, "legalEntity"), gstin: optStr(fd, "gstin")?.toUpperCase() ?? null, phone: optStr(fd, "phone"), email: optStr(fd, "email"),
    address: optStr(fd, "address"), city: optStr(fd, "city"), state: optStr(fd, "state"), pincode: optStr(fd, "pincode"), model: str(fd, "model") || "FOFO",
    franchiseFee: rupeesToPaise(str(fd, "franchiseFee")), securityDeposit: rupeesToPaise(str(fd, "securityDeposit")), royaltyPercent: int(fd, "royaltyPercent"),
    approvedCategories: optStr(fd, "approvedCategories"), agreementStart: date(fd, "agreementStart"), agreementEnd: date(fd, "agreementEnd"), openingDate: date(fd, "openingDate"),
    regionId: optStr(fd, "regionId"), notes: optStr(fd, "notes"),
  };
}

export async function createFranchiseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const r = await run(async () => {
    const user = await requirePermission("franchise.create");
    const code = str(fd, "code").toUpperCase();
    if (!/^FR-[A-Z0-9]{2,6}$/.test(code)) throw new UserError("Code must look like FR-NSK");
    const f = await db.franchise.create({ data: { ...franchiseData(fd), code, stage: "APPLICATION" } });
    await audit(db, user.id, "CREATE", "Franchise", f.id, `Franchise application ${f.name}`);
    id = f.id;
  }, "/franchise");
  if (r?.ok) redirect(`/franchise/${id}`);
  return r;
}

export async function updateFranchiseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("franchise.edit");
    await db.franchise.update({ where: { id: str(fd, "id") }, data: franchiseData(fd) });
    await audit(db, user.id, "UPDATE", "Franchise", str(fd, "id"), "Updated franchise details");
    return "Saved";
  }, "/franchise");
}

/** Move along the lifecycle. Opening the store creates its location so stock and sales can start. */
export async function franchiseStageAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const stage = str(fd, "stage");
    if (!FRANCHISE_STAGES.includes(stage as never)) throw new UserError("Unknown stage");
    const user = await requirePermission(["APPROVED", "SUSPENDED", "TERMINATED"].includes(stage) ? "franchise.approve" : "franchise.edit");
    const f = await db.franchise.findUniqueOrThrow({ where: { id: str(fd, "id") }, include: { location: true } });
    await inTx(async (tx) => {
      await tx.franchise.update({ where: { id: f.id }, data: { stage, ...(stage === "ACTIVE" && !f.openingDate ? { openingDate: new Date() } : {}) } });
      if (stage === "ACTIVE" && !f.location) {
        const code = f.code.replace("FR-", "").slice(0, 4);
        await tx.location.create({ data: { code, name: `${f.name} (Franchise)`, type: "FRANCHISE_STORE", city: f.city, state: f.state, address: f.address, pincode: f.pincode, phone: f.phone, regionId: f.regionId, franchiseId: f.id, openingDate: new Date() } });
      }
      if (f.location && ["SUSPENDED", "TERMINATED", "ACTIVE"].includes(stage)) await tx.location.update({ where: { id: f.location.id }, data: { status: stage === "ACTIVE" ? "ACTIVE" : "INACTIVE" } });
      await audit(tx, user.id, "UPDATE", "Franchise", f.id, `${f.name}: ${f.stage} → ${stage}`);
    });
    return `Stage set to ${stage}`;
  }, "/franchise");
}

/** Monthly royalty invoice = royalty % × franchise net sales (ex-GST) for the month, + 18% GST on the royalty. */
export async function royaltyInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("finance.create");
    const f = await db.franchise.findUniqueOrThrow({ where: { id: str(fd, "id") }, include: { location: true, invoices: true } });
    const month = str(fd, "month");
    if (!/^\d{4}-\d{2}$/.test(month)) throw new UserError("Month must be YYYY-MM");
    if (!f.location) throw new UserError("Franchise has no store yet");
    if (await db.counter.findUnique({ where: { key: `ROYALTY/${f.id}/${month}` } })) throw new UserError("Royalty for this month is already invoiced");
    const [y, m] = month.split("-").map(Number);
    const from = istStartOfDay(`${month}-01`), to = istStartOfDay(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`);
    const agg = await db.sale.aggregate({ where: { locationId: f.location.id, createdAt: { gte: from, lt: to } }, _sum: { total: true, taxTotal: true } });
    const net = (agg._sum.total ?? 0) - (agg._sum.taxTotal ?? 0);
    const subtotal = Math.round((net * f.royaltyPercent) / 100);
    if (subtotal <= 0) throw new UserError("No royalty due for that month");
    const tax = Math.round(subtotal * 0.18);
    await inTx(async (tx) => {
      await tx.counter.create({ data: { key: `ROYALTY/${f.id}/${month}`, value: 1 } });
      const inv = await tx.franchiseInvoice.create({ data: { number: await nextNumber(tx, "FROY"), franchiseId: f.id, type: "ROYALTY", subtotal, tax, total: subtotal + tax, dueDate: new Date(Date.now() + 15 * 86400000) } });
      await postJournal(tx, { memo: `Royalty ${month} ${f.name}`, refType: "FranchiseInvoice", refId: inv.id, userId: user.id, lines: [{ code: ACC.AR_FRANCHISE, debit: subtotal + tax }, { code: ACC.ROYALTY_INCOME, credit: subtotal }, { code: ACC.GST_OUTPUT, credit: tax }] });
      await postJournal(tx, { memo: `Royalty payable to Vadiv ${month}`, refType: "FranchiseInvoice", refId: inv.id, locationId: f.location!.id, userId: user.id, lines: [{ code: ACC.OPERATING_EXPENSE, debit: subtotal }, { code: ACC.GST_INPUT, debit: tax }, { code: ACC.AP_VADIV, credit: subtotal + tax }] });
      await audit(tx, user.id, "CREATE", "FranchiseInvoice", inv.id, `Royalty ${month}: ₹${(subtotal / 100).toFixed(2)} on sales ₹${(net / 100).toFixed(2)}`);
    });
    return `Royalty invoice raised: ₹${((subtotal + tax) / 100).toFixed(2)}`;
  }, "/franchise");
}

export async function franchisePaymentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("finance.create");
    const inv = await db.franchiseInvoice.findUniqueOrThrow({ where: { id: str(fd, "invoiceId") }, include: { franchise: { include: { location: true } } } });
    if (inv.franchise.location) await assertLocationAccess(user, inv.franchise.location.id).catch(async () => { await requirePermission("finance.approve"); });
    await inTx((tx) => recordFranchisePaymentTx(tx, { invoiceId: inv.id, amount: rupeesToPaise(str(fd, "amount")), method: str(fd, "method") || "BANK_TRANSFER", reference: optStr(fd, "reference") ?? undefined, userId: user.id }));
    return "Payment recorded";
  }, ["/franchise", "/finance"]);
}
