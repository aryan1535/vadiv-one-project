import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { trialBalance, profitAndLoss } from "@/server/services/finance";
import { getSetting } from "@/server/settings";
import { PageHeader, Card, Table, Stat, Field, Notice } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR } from "@/lib/money";
import { ACC } from "@/lib/constants";
import { pct } from "@/server/analytics";
import { booksScope, BooksFilter } from "./shared";
import { lockBooksAction } from "./actions";

export default async function FinanceOverview({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await guard("finance.view");
  const sp = await searchParams;
  const { scope, r, books, options, ids } = await booksScope(user, sp);
  const [pl, tbAll, lock] = await Promise.all([profitAndLoss(scope), trialBalance({ ...scope, from: undefined, to: r.to }), getSetting("books.lockedUntil")]);
  const tbPeriod = await trialBalance(scope);
  // Balance sheet as at the end date: asset/liability/equity balances plus retained earnings (all income − expense to date).
  const bal = (t: string, sign: 1 | -1) => tbAll.filter((a) => a.type === t).map((a) => ({ ...a, amount: a.balance * sign })).filter((a) => a.amount !== 0);
  const assets = bal("ASSET", 1), liabilities = bal("LIABILITY", -1), equity = bal("EQUITY", -1);
  const retained = tbAll.filter((a) => a.type === "INCOME").reduce((s, a) => s + a.credit - a.debit, 0) - tbAll.filter((a) => a.type === "EXPENSE").reduce((s, a) => s + a.debit - a.credit, 0);
  const sum = (xs: { amount: number }[]) => xs.reduce((s, a) => s + a.amount, 0);
  // GST summary for the period (from invoices) and input credit (from the ledger).
  const saleItems = await db.saleItem.groupBy({ by: ["taxRate"], where: { sale: { createdAt: { gte: r.from, lt: r.to }, ...(scope.locationIds ? { locationId: { in: scope.locationIds } } : {}) } }, _sum: { lineTotal: true, taxAmount: true } });
  const returns = await db.return.aggregate({ where: { createdAt: { gte: r.from, lt: r.to }, ...(scope.locationIds ? { locationId: { in: scope.locationIds } } : {}) }, _sum: { taxAmount: true } });
  const outputGst = tbPeriod.find((a) => a.code === ACC.GST_OUTPUT), inputGst = tbPeriod.find((a) => a.code === ACC.GST_INPUT);
  // Profitability per location (from the ledger, so it includes expenses and payroll).
  const locs = ids ? await db.location.findMany({ where: { id: { in: ids } } }) : await db.location.findMany({ where: { type: { in: ["COMPANY_STORE", "FRANCHISE_STORE"] } } });
  const perLoc = await Promise.all(locs.map(async (l) => ({ l, p: await profitAndLoss({ locationIds: [l.id], from: r.from, to: r.to }) })));
  const unbalanced = tbPeriod.reduce((s, a) => s + a.debit - a.credit, 0);
  return (
    <div className="space-y-4">
      <PageHeader title="Finance" subtitle="Double-entry books. Every sale, return, receipt, transfer, payroll and expense posts a balanced journal." crumbs={[{ label: "Finance" }]} />
      <BooksFilter books={books} options={options} r={r} />
      {books === "ALL" && <Notice tone="warn">Combined view adds corporate and franchise books together. Inter-company sales (stock to franchises) are not eliminated, so this is not a consolidated statement.</Notice>}
      {unbalanced !== 0 && <Notice tone="error">Trial balance is out by {formatINR(unbalanced)} — investigate.</Notice>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Income" value={formatINR(pl.totalIncome, { compact: true })} />
        <Stat label="Gross profit" value={formatINR(pl.grossProfit, { compact: true })} hint={pct(pl.totalIncome ? pl.grossProfit / pl.totalIncome : null)} />
        <Stat label="Net profit" value={formatINR(pl.netProfit, { compact: true })} tone={pl.netProfit >= 0 ? "good" : "bad"} />
        <Stat label="GST payable (period)" value={formatINR((outputGst ? outputGst.credit - outputGst.debit : 0) - (inputGst ? inputGst.debit - inputGst.credit : 0), { compact: true })} hint="output − input credit" />
        <Stat label="Books locked until" value={lock || "open"} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={`Profit & loss · ${r.fromKey} to ${r.toKey}`} bodyClass="p-0">
          <Table head={["Account", "Amount"]}>
            <tr className="bg-stone-50 font-semibold dark:bg-stone-900"><td>Income</td><td /></tr>
            {pl.income.filter((a) => a.amount).map((a) => <tr key={a.code}><td className="pl-6">{a.code} {a.name}</td><td className="num">{formatINR(a.amount)}</td></tr>)}
            <tr className="font-semibold"><td>Total income</td><td className="num">{formatINR(pl.totalIncome)}</td></tr>
            <tr className="bg-stone-50 font-semibold dark:bg-stone-900"><td>Expenses</td><td /></tr>
            {pl.expense.filter((a) => a.amount).map((a) => <tr key={a.code}><td className="pl-6">{a.code} {a.name}</td><td className="num">{formatINR(a.amount)}</td></tr>)}
            <tr className="font-semibold"><td>Total expenses</td><td className="num">{formatINR(pl.totalExpense)}</td></tr>
            <tr className="text-base font-bold"><td>Net profit</td><td className="num">{formatINR(pl.netProfit)}</td></tr>
          </Table>
        </Card>
        <Card title={`Balance sheet as at ${r.toKey}`} bodyClass="p-0">
          <Table head={["", "Amount"]}>
            <tr className="bg-stone-50 font-semibold dark:bg-stone-900"><td>Assets</td><td /></tr>
            {assets.map((a) => <tr key={a.code}><td className="pl-6">{a.code} {a.name}</td><td className="num">{formatINR(a.amount)}</td></tr>)}
            <tr className="font-semibold"><td>Total assets</td><td className="num">{formatINR(sum(assets))}</td></tr>
            <tr className="bg-stone-50 font-semibold dark:bg-stone-900"><td>Liabilities</td><td /></tr>
            {liabilities.map((a) => <tr key={a.code}><td className="pl-6">{a.code} {a.name}</td><td className="num">{formatINR(a.amount)}</td></tr>)}
            <tr className="bg-stone-50 font-semibold dark:bg-stone-900"><td>Equity</td><td /></tr>
            {equity.map((a) => <tr key={a.code}><td className="pl-6">{a.code} {a.name}</td><td className="num">{formatINR(a.amount)}</td></tr>)}
            <tr><td className="pl-6">Retained earnings (profit to date)</td><td className="num">{formatINR(retained)}</td></tr>
            <tr className="font-semibold"><td>Total liabilities + equity</td><td className="num">{formatINR(sum(liabilities) + sum(equity) + retained)}</td></tr>
          </Table>
        </Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Store & franchise profitability (own books, period)" bodyClass="p-0">
          <Table head={["Location", "Income", "Gross profit", "Expenses (excl. COGS)", "Net profit", "Net margin"]}>
            {perLoc.sort((a, b) => b.p.netProfit - a.p.netProfit).map(({ l, p }) => { const cogs = p.expense.find((e) => e.code === ACC.COGS)?.amount ?? 0; return <tr key={l.id}><td>{l.name}</td><td className="num">{formatINR(p.totalIncome, { compact: true })}</td><td className="num">{formatINR(p.grossProfit, { compact: true })}</td><td className="num">{formatINR(p.totalExpense - cogs, { compact: true })}</td><td className="num">{formatINR(p.netProfit, { compact: true })}</td><td className="num">{pct(p.totalIncome ? p.netProfit / p.totalIncome : null)}</td></tr>; })}
          </Table>
          <p className="px-4 py-2 text-[11px] text-ink-500">Company stores show store-level contribution (head-office costs are in corporate books without a location).</p>
        </Card>
        <Card title="GST summary (period)" bodyClass="p-0">
          <Table head={["Rate", "Taxable value", "CGST", "SGST", "Total GST"]}>
            {saleItems.sort((a, b) => a.taxRate - b.taxRate).map((g) => { const tax = g._sum.taxAmount ?? 0; return <tr key={g.taxRate}><td>{g.taxRate}%</td><td className="num">{formatINR((g._sum.lineTotal ?? 0) - tax)}</td><td className="num">{formatINR(Math.floor(tax / 2))}</td><td className="num">{formatINR(tax - Math.floor(tax / 2))}</td><td className="num">{formatINR(tax)}</td></tr>; })}
            <tr><td colSpan={4}>Less: GST on returns (credit notes)</td><td className="num">−{formatINR(returns._sum.taxAmount ?? 0)}</td></tr>
            <tr><td colSpan={4}>Input tax credit (purchases, per ledger)</td><td className="num">−{formatINR(inputGst ? inputGst.debit - inputGst.credit : 0)}</td></tr>
          </Table>
          <p className="px-4 py-2 text-[11px] text-ink-500">Intra-state supply assumed (CGST + SGST). This is a working summary for your accountant, not a GSTR filing. Verify rates and HSN with your CA.</p>
        </Card>
      </div>
      <Card title="Trial balance (period)" bodyClass="p-0">
        <Table head={["Code", "Account", "Type", "Debit", "Credit", "Balance"]}>
          {tbPeriod.filter((a) => a.debit || a.credit).map((a) => <tr key={a.code}><td className="font-mono text-xs">{a.code}</td><td>{a.name}</td><td className="text-xs">{a.type}</td><td className="num">{formatINR(a.debit)}</td><td className="num">{formatINR(a.credit)}</td><td className="num">{formatINR(a.balance)}</td></tr>)}
          <tr className="font-semibold"><td colSpan={3}>Total</td><td className="num">{formatINR(tbPeriod.reduce((s, a) => s + a.debit, 0))}</td><td className="num">{formatINR(tbPeriod.reduce((s, a) => s + a.credit, 0))}</td><td /></tr>
        </Table>
      </Card>
      {can(user, "finance.manage") && <Card title="Period close"><ActionForm action={lockBooksAction} inline submitLabel="Save lock date" confirm="Change the books lock date?"><Field label="No postings on or before" hint="blank = open"><input className="input w-44" type="date" name="lockedUntil" defaultValue={lock} /></Field></ActionForm></Card>}
    </div>
  );
}
