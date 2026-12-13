import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { sp1, pageParams, userLocations } from "@/server/queries";
import { rangeFromParams } from "@/server/analytics";
import { PageHeader, Card, Field, Filters, Pager } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR, formatDate, istDateKey } from "@/lib/money";
import { manualJournalAction } from "../actions";

export default async function Journal({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await guard("finance.view");
  const sp = await searchParams;
  const ids = await allowedLocationIds(user);
  const r = rangeFromParams({ from: sp1(sp.from), to: sp1(sp.to) }, 30);
  const ref = sp1(sp.ref), account = sp1(sp.account), q = sp1(sp.q);
  const { page, skip, take } = pageParams(sp, 30);
  const where = { date: { gte: r.from, lt: r.to }, ...(ids ? { locationId: { in: ids } } : {}), ...(ref ? { refType: ref } : {}), ...(account ? { lines: { some: { account: { code: account } } } } : {}), ...(q ? { OR: [{ memo: { contains: q } }, { number: { contains: q } }] } : {}) };
  const [entries, total, accounts, refTypes, locations] = await Promise.all([
    db.journalEntry.findMany({ where, include: { lines: { include: { account: true } }, location: true }, orderBy: [{ date: "desc" }, { number: "desc" }], skip, take }),
    db.journalEntry.count({ where }), db.account.findMany({ orderBy: { code: "asc" } }),
    db.journalEntry.groupBy({ by: ["refType"], _count: true }), userLocations(user),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader title="Journal" subtitle="Every posting, with its source document. Entries are never edited; corrections are new entries." crumbs={[{ label: "Finance", href: "/finance" }, { label: "Journal" }]} />
      <Filters>
        <input className="input w-40" type="date" name="from" defaultValue={r.fromKey} /><input className="input w-40" type="date" name="to" defaultValue={r.toKey} />
        <select className="input w-40" name="ref" defaultValue={ref}><option value="">All sources</option>{refTypes.map((t) => <option key={t.refType ?? ""} value={t.refType ?? ""}>{t.refType} ({t._count})</option>)}</select>
        <select className="input w-56" name="account" defaultValue={account}><option value="">All accounts</option>{accounts.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select>
        <input className="input w-48" name="q" defaultValue={q} placeholder="Number or narration" />
      </Filters>
      <Card bodyClass="p-0">
        <div className="divide-y text-sm dark:divide-stone-800">
          {entries.map((e) => (
            <div key={e.id} className="px-4 py-2">
              <div className="flex flex-wrap justify-between gap-2"><span><span className="font-mono text-xs">{e.number}</span> · {formatDate(e.date)} · {e.memo}</span><span className="text-xs text-ink-500">{e.refType}{e.location ? ` · ${e.location.name}` : " · head office"}</span></div>
              <table className="mt-1 w-full max-w-3xl text-xs"><tbody>{e.lines.map((l) => <tr key={l.id}><td className={l.credit ? "pl-8" : ""}>{l.account.code} {l.account.name}</td><td className="w-32 text-right tabular-nums">{l.debit ? formatINR(l.debit) : ""}</td><td className="w-32 text-right tabular-nums">{l.credit ? formatINR(l.credit) : ""}</td></tr>)}</tbody></table>
            </div>
          ))}
        </div>
        <Pager page={page} pageSize={take} total={total} params={{ from: r.fromKey, to: r.toKey, ref, account, q }} />
      </Card>
      {can(user, "finance.manage") && <Card title="Manual journal entry (accountant use)">
        <ActionForm action={manualJournalAction} submitLabel="Post entry" confirm="Post this journal entry? It cannot be edited afterwards." resetOnSuccess>
          <div className="mb-3 grid gap-3 md:grid-cols-3"><Field label="Date"><input className="input" type="date" name="date" defaultValue={istDateKey()} /></Field><Field label="Location (optional)"><select className="input" name="locationId"><option value="">Head office</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field><Field label="Narration"><input className="input" name="memo" required /></Field></div>
          {[0, 1, 2, 3].map((i) => <div key={i} className="mb-2 grid grid-cols-3 gap-2"><select className="input" name={`code${i}`}><option value="">— account —</option>{accounts.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select><input className="input" name={`debit${i}`} placeholder="Debit ₹" /><input className="input" name={`credit${i}`} placeholder="Credit ₹" /></div>)}
          <p className="text-xs text-ink-500">Debits must equal credits; posting into a locked period is refused.</p>
        </ActionForm>
      </Card>}
    </div>
  );
}
