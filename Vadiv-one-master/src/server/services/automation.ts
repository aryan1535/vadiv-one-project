// Automation rules engine. Runs from the "Run now" button in Settings, from
// GET /api/jobs/daily-checks (token protected) and from `npm run daily-checks`
// (schedule it with Windows Task Scheduler or cron). Every rule is idempotent:
// notifications use per-day dedupe keys and draft requests are not duplicated.
import { db, inTx } from "../db";
import { notify } from "./notifications";
import { createTransferTx } from "./transfers";
import { minLevelFor } from "./inventory";
import { istDateKey, addDays, formatINR } from "@/lib/money";

type Result = { rule: string; result: string };

async function lowStockRule(action: string): Promise<string> {
  const stores = await db.location.findMany({ where: { type: { in: ["COMPANY_STORE", "FRANCHISE_STORE"] }, status: "ACTIVE" } });
  const wh = await db.location.findFirst({ where: { type: "CENTRAL_WAREHOUSE", status: "ACTIVE" } });
  const levels = await db.stockLevel.findMany({ where: { locationId: { in: stores.map((s) => s.id) } }, include: { variant: { include: { product: true } } } });
  const low = levels.map((l) => ({ ...l, available: l.onHand - l.reserved, min: minLevelFor(l, l.variant.product) })).filter((l) => l.available <= l.min && l.variant.active && l.variant.product.status === "ACTIVE");
  const today = istDateKey();
  let drafts = 0;
  for (const s of stores) {
    const rows = low.filter((l) => l.locationId === s.id);
    if (!rows.length) continue;
    await notify(db, { type: "LOW_STOCK", severity: rows.some((r) => r.available <= 0) ? "CRITICAL" : "WARNING", title: `${s.name}: ${rows.length} SKUs at or below minimum`, body: rows.slice(0, 5).map((r) => `${r.variant.sku} (${r.available})`).join(", "), link: `/inventory?location=${s.id}&low=1`, permission: "inventory.view", locationId: s.id, dedupeKey: `AUTO_LOW/${s.id}/${today}` });
    if (action === "DRAFT_REPLENISHMENT" && wh) {
      const open = await db.stockTransfer.findFirst({ where: { toLocationId: s.id, type: "REPLENISHMENT", status: "REQUESTED", notes: { startsWith: "Auto" } } });
      if (open) continue; // one open automatic request per store at a time
      const items = rows.map((r) => ({ variantId: r.variantId, qty: Math.max(1, r.min * 2 - r.available) }));
      await inTx((tx) => createTransferTx(tx, { fromLocationId: wh.id, toLocationId: s.id, type: "REPLENISHMENT", items, notes: "Auto: low-stock rule (needs approval)", userId: null }));
      drafts++;
    }
  }
  return `${low.length} low SKU-store rows; ${drafts} replenishment requests drafted`;
}

async function agreementRule(days: number) {
  const soon = await db.franchise.findMany({ where: { stage: "ACTIVE", agreementEnd: { lte: addDays(new Date(), days || 60) } } });
  for (const f of soon) await notify(db, { type: "AGREEMENT_EXPIRY", severity: "WARNING", title: `Agreement for ${f.name} expires ${istDateKey(f.agreementEnd!)}`, link: `/franchise/${f.id}`, permission: "franchise.edit", dedupeKey: `AUTO_AGR/${f.id}/${istDateKey().slice(0, 7)}` });
  return `${soon.length} agreements expiring within ${days || 60} days`;
}

async function poOverdueRule() {
  const pos = await db.purchaseOrder.findMany({ where: { status: { in: ["APPROVED", "PARTIALLY_RECEIVED"] }, expectedDate: { lt: new Date() } }, include: { supplier: true } });
  for (const p of pos) await notify(db, { type: "PO_OVERDUE", severity: "WARNING", title: `PO ${p.number} from ${p.supplier.name} is overdue`, link: `/purchasing/orders/${p.id}`, permission: "purchasing.view", dedupeKey: `AUTO_PO/${p.id}/${istDateKey()}` });
  return `${pos.length} overdue purchase orders`;
}

async function targetRule() {
  const month = istDateKey().slice(0, 7);
  const stores = await db.location.findMany({ where: { type: { in: ["COMPANY_STORE", "FRANCHISE_STORE"] }, monthlyTarget: { gt: 0 } } });
  let hit = 0;
  for (const s of stores) {
    const a = await db.sale.aggregate({ where: { locationId: s.id, createdAt: { gte: new Date(`${month}-01T00:00:00+05:30`) } }, _sum: { total: true, taxTotal: true } });
    const k = { revenue: (a._sum.total ?? 0) - (a._sum.taxTotal ?? 0) };
    if (k.revenue >= s.monthlyTarget) { hit++; await notify(db, { type: "TARGET_ACHIEVED", title: `${s.name} reached its ${month} target (${formatINR(k.revenue, { compact: true })})`, link: "/", permission: "dashboard.view", locationId: s.id, dedupeKey: `AUTO_TGT/${s.id}/${month}` }); }
  }
  return `${hit} of ${stores.length} stores at or above monthly target`;
}

async function followUpRule() {
  const leads = await db.lead.findMany({ where: { nextFollowUp: { lt: new Date() }, stage: { notIn: ["CONVERTED", "LOST"] } } });
  for (const l of leads) await notify(db, { type: "FOLLOW_UP_DUE", title: `Follow up lead: ${l.name}`, link: "/crm/leads", ...(l.assignedToId ? { userId: l.assignedToId } : { permission: "crm.edit" }), dedupeKey: `AUTO_LEAD/${l.id}/${istDateKey()}` });
  const cases = await db.customerInteraction.findMany({ where: { status: "OPEN", dueDate: { lt: new Date() } }, include: { customer: true } });
  for (const c of cases) await notify(db, { type: "FOLLOW_UP_DUE", title: `Overdue ${c.type.toLowerCase()} for ${c.customer.name}`, link: `/crm/customers/${c.customerId}`, permission: "crm.edit", dedupeKey: `AUTO_CASE/${c.id}/${istDateKey()}` });
  return `${leads.length} lead and ${cases.length} customer follow-ups overdue`;
}

async function duesRule() {
  const inv = await db.franchiseInvoice.findMany({ where: { status: { not: "PAID" }, dueDate: { lt: new Date() } }, include: { franchise: { include: { location: true } } } });
  const by = new Map<string, { name: string; amt: number; loc: string | null; id: string }>();
  for (const i of inv) { const g = by.get(i.franchiseId) ?? { name: i.franchise.name, amt: 0, loc: i.franchise.location?.id ?? null, id: i.franchiseId }; g.amt += i.total - i.paid; by.set(i.franchiseId, g); }
  for (const g of by.values()) await notify(db, { type: "FRANCHISE_DUES_OVERDUE", severity: "WARNING", title: `${g.name}: ${formatINR(g.amt, { compact: true })} overdue`, link: `/franchise/${g.id}`, permission: "finance.view", locationId: g.loc, dedupeKey: `AUTO_DUES/${g.id}/${istDateKey()}` });
  return `${inv.length} overdue franchise invoices`;
}

export async function runRule(id: string): Promise<Result> {
  const r = await db.automationRule.findUniqueOrThrow({ where: { id } });
  let result: string;
  try {
    switch (r.trigger) {
      case "LOW_STOCK": result = await lowStockRule(r.action); break;
      case "AGREEMENT_EXPIRY": result = await agreementRule(r.param); break;
      case "PO_OVERDUE": result = await poOverdueRule(); break;
      case "TARGET_ACHIEVED": result = await targetRule(); break;
      case "FOLLOW_UP_DUE": result = await followUpRule(); break;
      case "FRANCHISE_DUES_OVERDUE": result = await duesRule(); break;
      default: result = `Unknown trigger ${r.trigger}`;
    }
  } catch (e) {
    result = `Failed: ${e instanceof Error ? e.message : String(e)}`;
  }
  await db.automationRule.update({ where: { id }, data: { lastRunAt: new Date(), lastResult: result.slice(0, 500) } });
  return { rule: r.name, result };
}

export async function runDailyChecks(): Promise<Result[]> {
  const rules = await db.automationRule.findMany({ where: { active: true } });
  const out: Result[] = [];
  for (const r of rules) out.push(await runRule(r.id)); // sequential: SQLite has one writer
  return out;
}
