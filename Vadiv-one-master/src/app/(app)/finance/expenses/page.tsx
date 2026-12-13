import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { userLocations, sp1, pageParams } from "@/server/queries";
import { rangeFromParams } from "@/server/analytics";
import { PageHeader, Card, Table, Field, Filters, Pager } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR, formatDate, istDateKey } from "@/lib/money";
import { EXPENSE_CATEGORIES } from "@/lib/constants";
import { expenseAction } from "../actions";

export default async function Expenses({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await guard("finance.view");
  const sp = await searchParams;
  const ids = await allowedLocationIds(user);
  const r = rangeFromParams({ from: sp1(sp.from), to: sp1(sp.to) }, 90);
  const loc = sp1(sp.location), cat = sp1(sp.category);
  const { page, skip, take } = pageParams(sp);
  const where = { date: { gte: r.from, lt: r.to }, ...(ids ? { locationId: { in: ids } } : {}), ...(loc ? { locationId: loc } : {}), ...(cat ? { category: cat } : {}) };
  const [rows, total, byCat, locations] = await Promise.all([
    db.expense.findMany({ where, include: { location: true }, orderBy: { date: "desc" }, skip, take }), db.expense.count({ where }),
    db.expense.groupBy({ by: ["category"], where, _sum: { amount: true } }), userLocations(user),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader title="Expenses" subtitle="Each expense posts Dr Operating expense / Cr Cash or Bank" crumbs={[{ label: "Finance", href: "/finance" }, { label: "Expenses" }]} />
      {can(user, "finance.create") && <Card title="Record expense"><ActionForm action={expenseAction} inline submitLabel="Record" resetOnSuccess>
        <Field label="Location"><select className="input w-48" name="locationId">{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
        <Field label="Category"><select className="input w-36" name="category">{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Description"><input className="input w-64" name="description" required /></Field>
        <Field label="Amount (₹)"><input className="input w-28" name="amount" required /></Field>
        <Field label="Paid via"><select className="input w-28" name="paidVia"><option>BANK</option><option>CASH</option></select></Field>
        <Field label="Date"><input className="input w-40" type="date" name="date" defaultValue={istDateKey()} max={istDateKey()} /></Field>
      </ActionForm></Card>}
      <Filters>
        <input className="input w-40" type="date" name="from" defaultValue={r.fromKey} /><input className="input w-40" type="date" name="to" defaultValue={r.toKey} />
        <select className="input w-48" name="location" defaultValue={loc}><option value="">All locations</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        <select className="input w-36" name="category" defaultValue={cat}><option value="">All categories</option>{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
      </Filters>
      <div className="flex flex-wrap gap-2 text-sm">{byCat.map((c) => <span key={c.category} className="rounded-full bg-stone-100 px-3 py-1 dark:bg-stone-800">{c.category}: <b>{formatINR(c._sum.amount ?? 0, { compact: true })}</b></span>)}</div>
      <Card bodyClass="p-0">
        <Table head={["Number", "Date", "Location", "Category", "Description", "Paid via", "Amount"]}>
          {rows.map((e) => <tr key={e.id}><td className="font-mono text-xs">{e.number}</td><td className="text-xs">{formatDate(e.date)}</td><td className="text-xs">{e.location.name}</td><td>{e.category}</td><td>{e.description}</td><td>{e.paidVia}</td><td className="num">{formatINR(e.amount)}</td></tr>)}
        </Table>
        <Pager page={page} pageSize={take} total={total} params={{ from: r.fromKey, to: r.toKey, location: loc, category: cat }} />
      </Card>
    </div>
  );
}
