import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/server/db";
import { getCurrentUser, can, allowedLocationIds } from "@/server/auth";
import { audit } from "@/server/audit";
import { rangeFromParams } from "@/server/analytics";
import { customerStats } from "@/server/crm";
import { trialBalance } from "@/server/services/finance";
import { toCsv, rupees } from "@/server/csv";
import { istDateKey } from "@/lib/money";

type Ctx = { ids: string[] | null; loc: string | null; from: Date; to: Date; sp: URLSearchParams };
type Report = { permission: string; title: string; build: (c: Ctx) => Promise<{ headers: string[]; rows: (string | number | null | undefined | boolean)[][] }> };
const lw = (c: Ctx) => (c.loc ? { locationId: c.loc } : c.ids ? { locationId: { in: c.ids } } : {});
const d = (x: Date | null | undefined) => (x ? istDateKey(x) : "");

const REPORTS: Record<string, Report> = {
  sales: { permission: "sales.export", title: "Sales invoices", build: async (c) => {
    const s = await db.sale.findMany({ where: { ...lw(c), createdAt: { gte: c.from, lt: c.to } }, include: { location: true, customer: true, payments: true }, orderBy: { createdAt: "asc" } });
    return { headers: ["Invoice", "Date", "Store", "Customer", "Subtotal", "Discount", "Taxable", "GST", "Total", "Cost", "Payments", "Status"],
      rows: s.map((x) => [x.number, d(x.createdAt), x.location.name, x.customer?.code ?? "Walk-in", rupees(x.subtotal), rupees(x.discountTotal), rupees(x.total - x.taxTotal), rupees(x.taxTotal), rupees(x.total), rupees(x.costTotal), x.payments.map((p) => `${p.method}:${rupees(p.amount)}`).join(" "), x.status]) };
  } },
  "sales-items": { permission: "sales.export", title: "Sales line items", build: async (c) => {
    const s = await db.saleItem.findMany({ where: { sale: { ...lw(c), createdAt: { gte: c.from, lt: c.to } } }, include: { sale: { include: { location: true } }, variant: { include: { product: { include: { category: true } } } } } });
    return { headers: ["Invoice", "Date", "Store", "SKU", "Product", "Category", "Colour", "Size", "Qty", "Unit price", "Discount", "GST %", "GST", "Line total", "Unit cost", "Returned"],
      rows: s.map((i) => [i.sale.number, d(i.sale.createdAt), i.sale.location.name, i.variant.sku, i.variant.product.name, i.variant.product.category.name, i.variant.colour, i.variant.size, i.qty, rupees(i.unitPrice), rupees(i.discount), i.taxRate, rupees(i.taxAmount), rupees(i.lineTotal), rupees(i.unitCost), i.qtyReturned]) };
  } },
  returns: { permission: "sales.export", title: "Returns & exchanges", build: async (c) => {
    const r = await db.return.findMany({ where: { ...lw(c), createdAt: { gte: c.from, lt: c.to } }, include: { sale: { include: { location: true } } } });
    return { headers: ["Return", "Date", "Store", "Original invoice", "Resolution", "Reason", "Refund method", "Amount", "GST"], rows: r.map((x) => [x.number, d(x.createdAt), x.sale.location.name, x.sale.number, x.resolution, x.reason, x.refundMethod, rupees(x.amount), rupees(x.taxAmount)]) };
  } },
  inventory: { permission: "inventory.export", title: "Stock on hand", build: async (c) => {
    const l = await db.stockLevel.findMany({ where: lw(c), include: { location: true, bin: true, variant: { include: { product: { include: { category: true } } } } }, orderBy: [{ locationId: "asc" }] });
    return { headers: ["Location", "SKU", "Barcode", "Product", "Category", "Colour", "Size", "On hand", "Reserved", "Available", "Damaged", "Quarantine", "Min level", "Bin", "Unit cost", "Value"],
      rows: l.map((x) => { const u = x.location.type === "FRANCHISE_STORE" ? x.variant.product.wholesalePrice : x.variant.costPrice ?? x.variant.product.costPrice; return [x.location.name, x.variant.sku, x.variant.barcode, x.variant.product.name, x.variant.product.category.name, x.variant.colour, x.variant.size, x.onHand, x.reserved, x.onHand - x.reserved, x.damaged, x.quarantine, x.minLevel, x.bin?.code, rupees(u), rupees(u * x.onHand)]; }) };
  } },
  transactions: { permission: "inventory.export", title: "Inventory ledger", build: async (c) => {
    const t = await db.inventoryTransaction.findMany({ where: { ...lw(c), createdAt: { gte: c.from, lt: c.to } }, include: { location: true, variant: true }, orderBy: { createdAt: "asc" }, take: 50000 });
    return { headers: ["Date", "Location", "SKU", "Type", "Bucket", "Qty", "Balance after", "Unit cost", "Reference", "Reason"], rows: t.map((x) => [x.createdAt.toISOString(), x.location.name, x.variant.sku, x.type, x.bucket, x.quantity, x.balanceAfter, rupees(x.unitCost), `${x.refType ?? ""} ${x.refId ?? ""}`.trim(), x.reason]) };
  } },
  customers: { permission: "crm.export", title: "Customers", build: async (c) => {
    const stats = await customerStats(c.ids);
    const seg = c.sp.get("segment");
    const cs = await db.customer.findMany({ where: { deletedAt: null }, orderBy: { code: "asc" } });
    return { headers: ["Code", "Name", "Phone", "Email", "City", "Segment", "Orders", "Spend", "Last purchase", "Churn risk", "CLV", "Loyalty points", "Store credit", "SMS consent", "Email consent", "WhatsApp consent", "Demo"],
      rows: cs.filter((x) => (c.ids ? stats.has(x.id) : true)).map((x) => ({ x, s: stats.get(x.id) })).filter(({ s }) => !seg || s?.segment === seg).map(({ x, s }) => [x.code, x.name, x.phone, x.email, x.city, s?.segment ?? "No purchases", s?.orders ?? 0, rupees(s?.spend ?? 0), d(s?.lastPurchase), s?.churn, rupees(s?.clv ?? 0), x.loyaltyPoints, rupees(x.storeCredit), x.consentSms, x.consentEmail, x.consentWhatsapp, x.isDemo]) };
  } },
  "purchase-orders": { permission: "purchasing.export", title: "Purchase orders", build: async (c) => {
    const p = await db.purchaseOrder.findMany({ where: { createdAt: { gte: c.from, lt: c.to } }, include: { supplier: true } });
    return { headers: ["PO", "Date", "Supplier", "Status", "Expected", "Subtotal", "Tax", "Total"], rows: p.map((x) => [x.number, d(x.createdAt), x.supplier.name, x.status, d(x.expectedDate), rupees(x.subtotal), rupees(x.taxTotal), rupees(x.total)]) };
  } },
  payables: { permission: "finance.export", title: "Supplier bills", build: async () => {
    const b = await db.supplierBill.findMany({ include: { supplier: true }, orderBy: { dueDate: "asc" } });
    return { headers: ["Bill", "Supplier", "Supplier bill no", "Bill date", "Due", "Total", "Paid", "Balance", "Status"], rows: b.map((x) => [x.number, x.supplier.name, x.billNo, d(x.billDate), d(x.dueDate), rupees(x.total), rupees(x.paid), rupees(x.total - x.paid), x.status]) };
  } },
  receivables: { permission: "finance.export", title: "Franchise invoices", build: async (c) => {
    const i = await db.franchiseInvoice.findMany({ where: c.ids ? { franchise: { location: { id: { in: c.ids } } } } : {}, include: { franchise: true }, orderBy: { createdAt: "asc" } });
    return { headers: ["Invoice", "Franchise", "Type", "Date", "Due", "Subtotal", "GST", "Total", "Paid", "Balance", "Status"], rows: i.map((x) => [x.number, x.franchise.name, x.type, d(x.createdAt), d(x.dueDate), rupees(x.subtotal), rupees(x.tax), rupees(x.total), rupees(x.paid), rupees(x.total - x.paid), x.status]) };
  } },
  expenses: { permission: "finance.export", title: "Expenses", build: async (c) => {
    const e = await db.expense.findMany({ where: { ...lw(c), date: { gte: c.from, lt: c.to } }, include: { location: true } });
    return { headers: ["Number", "Date", "Location", "Category", "Description", "Paid via", "Amount"], rows: e.map((x) => [x.number, d(x.date), x.location.name, x.category, x.description, x.paidVia, rupees(x.amount)]) };
  } },
  journal: { permission: "finance.export", title: "Journal", build: async (c) => {
    const l = await db.journalLine.findMany({ where: { entry: { date: { gte: c.from, lt: c.to }, ...(c.ids ? { locationId: { in: c.ids } } : {}) } }, include: { account: true, entry: { include: { location: true } } }, take: 100000 });
    return { headers: ["Entry", "Date", "Location", "Memo", "Source", "Account code", "Account", "Debit", "Credit"], rows: l.map((x) => [x.entry.number, d(x.entry.date), x.entry.location?.name ?? "Head office", x.entry.memo, x.entry.refType, x.account.code, x.account.name, rupees(x.debit), rupees(x.credit)]) };
  } },
  "trial-balance": { permission: "finance.export", title: "Trial balance", build: async (c) => {
    const tb = await trialBalance({ from: c.from, to: c.to, ...(c.ids ? { locationIds: c.ids } : { books: "CORPORATE" as const }) });
    return { headers: ["Code", "Account", "Type", "Debit", "Credit", "Balance"], rows: tb.filter((a) => a.debit || a.credit).map((a) => [a.code, a.name, a.type, rupees(a.debit), rupees(a.credit), rupees(a.balance)]) };
  } },
  gst: { permission: "finance.export", title: "GST output by invoice and rate", build: async (c) => {
    const items = await db.saleItem.findMany({ where: { sale: { ...lw(c), createdAt: { gte: c.from, lt: c.to } } }, include: { sale: { include: { location: true } }, variant: { include: { product: { include: { taxClass: true } } } } } });
    const g = new Map<string, { inv: string; date: string; store: string; rate: number; hsn: string; taxable: number; tax: number }>();
    for (const i of items) { const k = `${i.sale.number}|${i.taxRate}`; const x = g.get(k) ?? { inv: i.sale.number, date: d(i.sale.createdAt), store: i.sale.location.name, rate: i.taxRate, hsn: i.variant.product.taxClass.hsnCode ?? "", taxable: 0, tax: 0 }; x.taxable += i.lineTotal - i.taxAmount; x.tax += i.taxAmount; g.set(k, x); }
    return { headers: ["Invoice", "Date", "Store", "HSN", "GST %", "Taxable value", "CGST", "SGST", "Total GST"], rows: [...g.values()].map((x) => [x.inv, x.date, x.store, x.hsn, x.rate, rupees(x.taxable), rupees(Math.floor(x.tax / 2)), rupees(x.tax - Math.floor(x.tax / 2)), rupees(x.tax)]) };
  } },
  payroll: { permission: "payroll.export", title: "Payroll (payslips)", build: async (c) => {
    const p = await db.payslip.findMany({ where: { ...(c.sp.get("month") ? { run: { month: c.sp.get("month")! } } : {}), ...(c.ids ? { employee: { locationId: { in: c.ids } } } : {}) }, include: { run: true, employee: { include: { location: true } } } });
    return { headers: ["Month", "Run status", "Employee code", "Name", "Location", "Paid days", "LOP", "Basic", "Allowances", "OT", "Commission", "Gross", "PF", "ESI", "PT", "TDS", "Net"], rows: p.map((x) => [x.run.month, x.run.status, x.employee.code, x.employee.name, x.employee.location.name, x.paidDays, x.lopDays, rupees(x.basic), rupees(x.allowances), rupees(x.overtimePay), rupees(x.commission), rupees(x.gross), rupees(x.pf), rupees(x.esi), rupees(x.professionalTax), rupees(x.tds), rupees(x.net)]) };
  } },
  attendance: { permission: "hr.export", title: "Attendance", build: async (c) => {
    const a = await db.attendance.findMany({ where: { date: { gte: istDateKey(c.from), lt: istDateKey(c.to) }, ...(c.ids ? { employee: { locationId: { in: c.ids } } } : {}) }, include: { employee: { include: { location: true } } }, orderBy: { date: "asc" } });
    return { headers: ["Date", "Employee", "Location", "Status", "Check in", "Check out", "Late min", "OT min"], rows: a.map((x) => [x.date, x.employee.name, x.employee.location.name, x.status, x.checkIn?.toISOString(), x.checkOut?.toISOString(), x.lateMinutes, x.overtimeMinutes]) };
  } },
  audit: { permission: "audit.export", title: "Audit log", build: async (c) => {
    const a = await db.auditLog.findMany({ where: { createdAt: { gte: c.from, lt: c.to } }, include: { user: { select: { email: true } } }, orderBy: { createdAt: "asc" }, take: 100000 });
    return { headers: ["Time", "User", "Action", "Entity", "Entity id", "Summary"], rows: a.map((x) => [x.createdAt.toISOString(), x.user?.email ?? "system", x.action, x.entity, x.entityId, x.summary]) };
  } },
};

export async function GET(req: NextRequest, { params }: { params: Promise<{ type: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { type } = await params;
  const rep = REPORTS[type];
  if (!rep) return NextResponse.json({ error: "Unknown report" }, { status: 404 });
  if (!can(user, rep.permission) && !can(user, "reports.export")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  if (!can(user, rep.permission.replace(/\.export$/, ".view"))) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const ids = await allowedLocationIds(user);
  const loc = sp.get("location");
  if (loc && ids && !ids.includes(loc)) return NextResponse.json({ error: "Not allowed for this location" }, { status: 403 });
  if (["payables", "purchase-orders"].includes(type) && user.scope !== "ALL") return NextResponse.json({ error: "Corporate users only" }, { status: 403 });
  const r = rangeFromParams({ from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined }, 90);
  const { headers, rows } = await rep.build({ ids, loc, from: r.from, to: r.to, sp });
  await audit(db, user.id, "EXPORT", "Report", type, `Exported ${rep.title} (${rows.length} rows)`);
  return new NextResponse(toCsv(headers, rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="vadiv-${type}-${r.fromKey}-to-${r.toKey}.csv"`, "Cache-Control": "no-store" } });
}
