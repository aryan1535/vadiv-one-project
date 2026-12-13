import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { sp1 } from "@/server/queries";
import { PageHeader, Card, Field, Badge } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import Link from "next/link";
import { istDateKey, istStartOfDay, addDays } from "@/lib/money";
import { EVENT_TYPES } from "@/lib/constants";
import { saveEventAction, deleteEventAction } from "../actions";

const TONE: Record<string, string> = { FESTIVAL: "bg-amber-100 text-amber-900", PROMOTION: "bg-rose-100 text-rose-900", CAMPAIGN: "bg-violet-100 text-violet-900", LAUNCH: "bg-sky-100 text-sky-900", TARGET: "bg-emerald-100 text-emerald-900", DEADLINE: "bg-red-100 text-red-900" };

export default async function Calendar({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await guard("marketing.view");
  const sp = await searchParams;
  const view = sp1(sp.view) === "week" ? "week" : "month";
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(sp1(sp.d)) ? sp1(sp.d) : istDateKey();
  const monthStart = istStartOfDay(`${anchor.slice(0, 7)}-01`);
  const a = istStartOfDay(anchor);
  const weekday = (d: Date) => (new Date(d.getTime() + 5.5 * 3600000).getUTCDay() + 6) % 7; // Monday = 0
  const gridStart = view === "week" ? addDays(a, -weekday(a)) : addDays(monthStart, -weekday(monthStart));
  const days = view === "week" ? 7 : 42;
  const gridEnd = addDays(gridStart, days);
  const [events, promos, campaigns, locations] = await Promise.all([
    db.event.findMany({ where: { OR: [{ startDate: { lt: gridEnd }, endDate: { gte: gridStart } }, { startDate: { gte: gridStart, lt: gridEnd } }, { recurring: true }] } }),
    db.promotion.findMany({ where: { status: "APPROVED", startDate: { lt: gridEnd }, endDate: { gte: gridStart } } }),
    db.campaign.findMany({ where: { status: { in: ["APPROVED", "PENDING_APPROVAL"] }, startDate: { lt: gridEnd }, endDate: { gte: gridStart } } }),
    db.location.findMany({ orderBy: { name: "asc" } }),
  ]);
  type Item = { key: string; title: string; type: string; id?: string };
  const itemsFor = (d: Date): Item[] => {
    const key = istDateKey(d), end = addDays(d, 1);
    const out: Item[] = [];
    for (const e of events) {
      let s = e.startDate, f = e.endDate ?? e.startDate;
      if (e.recurring) { const y = Number(key.slice(0, 4)); const md = istDateKey(s).slice(5); s = istStartOfDay(`${y}-${md}`); f = new Date(s.getTime() + ((e.endDate ?? e.startDate).getTime() - e.startDate.getTime())); }
      if (s < end && istDateKey(f) >= key) out.push({ key: `e${e.id}`, title: e.title, type: e.type, id: e.id });
    }
    for (const p of promos) if (p.startDate < end && p.endDate >= d) out.push({ key: `p${p.id}`, title: `% ${p.name}`, type: "PROMOTION" });
    for (const c of campaigns) if (c.startDate < end && c.endDate >= d) out.push({ key: `c${c.id}`, title: c.name, type: "CAMPAIGN" });
    return out;
  };
  const step = (n: number) => istDateKey(view === "week" ? addDays(a, n * 7) : istStartOfDay(`${istDateKey(addDays(monthStart, n * 32)).slice(0, 7)}-01`));
  const title = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", month: "long", year: "numeric" }).format(view === "week" ? a : monthStart);
  const upcoming = events.filter((e) => e.startDate >= istStartOfDay(istDateKey())).sort((x, y) => +x.startDate - +y.startDate).slice(0, 12);
  return (
    <div className="space-y-4">
      <PageHeader title="Event calendar" subtitle="Festivals, launches, store events, targets and approved promotions" crumbs={[{ label: "Marketing", href: "/marketing" }, { label: "Calendar" }]}
        actions={<div className="flex gap-1"><Link className="btn-secondary btn-sm" href={`?view=${view}&d=${step(-1)}`}>‹</Link><Link className="btn-secondary btn-sm" href={`?view=${view}`}>Today</Link><Link className="btn-secondary btn-sm" href={`?view=${view}&d=${step(1)}`}>›</Link><Link className={`btn-sm ${view === "month" ? "btn-primary" : "btn-secondary"}`} href={`?view=month&d=${anchor}`}>Month</Link><Link className={`btn-sm ${view === "week" ? "btn-primary" : "btn-secondary"}`} href={`?view=week&d=${anchor}`}>Week</Link></div>} />
      <Card title={title} bodyClass="p-0">
        <div className="grid grid-cols-7 border-b text-center text-xs font-semibold text-ink-500 dark:border-stone-800">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="py-2">{d}</div>)}</div>
        <div className="grid grid-cols-7">
          {Array.from({ length: days }, (_, i) => { const d = addDays(gridStart, i); const key = istDateKey(d); const inMonth = view === "week" || key.slice(0, 7) === anchor.slice(0, 7); const its = itemsFor(d); return (
            <div key={key} className={`border-b border-r p-1.5 dark:border-stone-800 ${view === "week" ? "min-h-48" : "min-h-24"} ${inMonth ? "" : "bg-stone-50 opacity-60 dark:bg-stone-900"}`}>
              <div className={`mb-1 text-right text-xs ${key === istDateKey() ? "font-bold text-brand-700" : "text-ink-500"}`}>{Number(key.slice(8))}</div>
              <div className="space-y-0.5">{its.slice(0, view === "week" ? 12 : 3).map((it) => <div key={it.key} className={`truncate rounded px-1 text-[11px] ${TONE[it.type] ?? "bg-stone-100 text-stone-800"}`} title={`${it.type}: ${it.title}`}>{it.title}</div>)}{its.length > (view === "week" ? 12 : 3) && <div className="text-[10px] text-ink-500">+{its.length - 3} more</div>}</div>
            </div>); })}
        </div>
      </Card>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Upcoming events" bodyClass="p-0"><ul className="divide-y text-sm dark:divide-stone-800">{upcoming.map((e) => <li key={e.id} className="flex items-center justify-between gap-2 px-4 py-2"><span><Badge>{e.type}</Badge> {e.title}<span className="ml-2 text-xs text-ink-500">{istDateKey(e.startDate)}{e.locationId ? ` · ${locations.find((l) => l.id === e.locationId)?.name}` : ""}</span></span>
          {can(user, "marketing.delete") && <ActionForm action={deleteEventAction} inline submitLabel="Delete" submitClass="btn-secondary btn-sm" confirm="Delete this event?"><input type="hidden" name="id" value={e.id} /></ActionForm>}</li>)}</ul></Card>
        {can(user, "marketing.create") && <Card title="Add event"><ActionForm action={saveEventAction} submitLabel="Add event" resetOnSuccess><div className="grid gap-3 md:grid-cols-2">
          <Field label="Title"><input className="input" name="title" required /></Field>
          <Field label="Type"><select className="input" name="type">{EVENT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Start"><input className="input" type="date" name="startDate" defaultValue={anchor} required /></Field><Field label="End (optional)"><input className="input" type="date" name="endDate" /></Field>
          <Field label="Location"><select className="input" name="locationId"><option value="">All / company-wide</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <Field label="Description"><input className="input" name="description" /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="recurring" /> repeats every year</label>
        </div></ActionForm></Card>}
      </div>
    </div>
  );
}
