import Link from "next/link";
import { guard, can } from "@/server/auth";
import { userLocations, sp1 } from "@/server/queries";
import { rangeFromParams } from "@/server/analytics";
import { PageHeader, Card, Notice } from "@/components/ui";

const GROUPS: { title: string; items: [type: string, label: string, perm: string, hint: string][] }[] = [
  { title: "Sales", items: [["sales", "Sales invoices", "sales", "One row per bill with payments"], ["sales-items", "Sales line items", "sales", "SKU-level detail for pivot tables"], ["returns", "Returns & exchanges", "sales", "Credit notes and refunds"]] },
  { title: "Inventory", items: [["inventory", "Stock on hand & valuation", "inventory", "Per SKU per location"], ["transactions", "Inventory ledger", "inventory", "Every stock movement"]] },
  { title: "Customers", items: [["customers", "Customers with RFM & consent", "crm", "Segment, CLV, consent flags"]] },
  { title: "Purchasing & finance", items: [["purchase-orders", "Purchase orders", "purchasing", "Corporate only"], ["payables", "Supplier bills (payables)", "finance", "Corporate only"], ["receivables", "Franchise invoices (receivables)", "finance", ""], ["expenses", "Expenses", "finance", ""], ["journal", "Journal lines", "finance", "For your accountant"], ["trial-balance", "Trial balance", "finance", ""], ["gst", "GST output by invoice & rate", "finance", "Working file for GSTR-1 preparation"]] },
  { title: "People", items: [["attendance", "Attendance", "hr", ""], ["payroll", "Payroll payslips", "payroll", "Restricted"]] },
  { title: "Governance", items: [["audit", "Audit log", "audit", ""]] },
];

export default async function Reports({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await guard("reports.view");
  const sp = await searchParams;
  const r = rangeFromParams({ from: sp1(sp.from), to: sp1(sp.to) }, 30);
  const loc = sp1(sp.location);
  const locations = await userLocations(user);
  const q = `from=${r.fromKey}&to=${r.toKey}${loc ? `&location=${loc}` : ""}`;
  return (
    <div className="space-y-4">
      <PageHeader title="Reports & exports" subtitle="Live data as CSV (opens in Excel or Google Sheets). Every export is recorded in the audit log." crumbs={[{ label: "Reports" }]} />
      <form className="flex flex-wrap items-end gap-2">
        <label className="text-xs">From<input className="input mt-1 w-40" type="date" name="from" defaultValue={r.fromKey} /></label>
        <label className="text-xs">To<input className="input mt-1 w-40" type="date" name="to" defaultValue={r.toKey} /></label>
        <label className="text-xs">Location<select className="input mt-1 w-52" name="location" defaultValue={loc}><option value="">All in my scope</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <button className="btn-secondary">Apply</button>
      </form>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {GROUPS.map((g) => { const items = g.items.filter(([, , m]) => can(user, `${m}.view`) && (can(user, `${m}.export`) || can(user, "reports.export"))); if (!items.length) return null; return (
          <Card key={g.title} title={g.title}><ul className="space-y-2 text-sm">{items.map(([t, label, , hint]) => <li key={t} className="flex items-center justify-between gap-2"><span>{label}{hint && <span className="block text-[11px] text-ink-500">{hint}</span>}</span><Link className="btn-secondary btn-sm" href={`/api/reports/${t}?${q}`}>CSV</Link></li>)}</ul></Card>); })}
      </div>
      <Notice>PDF: open any invoice, payslip, picking list, P&L or dashboard and use <b>Print → Save as PDF</b>; pages have print-friendly layouts. Native .xlsx export is not included (CSV keeps this simple and opens directly in Excel).</Notice>
    </div>
  );
}
