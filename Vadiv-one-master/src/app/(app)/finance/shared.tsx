import { db } from "@/server/db";
import type { CurrentUser } from "@/server/auth";
import { allowedLocationIds } from "@/server/auth";
import { sp1 } from "@/server/queries";
import { rangeFromParams } from "@/server/analytics";
import type { LedgerScope } from "@/server/services/finance";

/** Resolves the "books" selector: corporate books, one location's books, or everything (scoped users get only their own). */
export async function booksScope(user: CurrentUser, sp: Record<string, string | string[] | undefined>, defaultDays = 365) {
  const ids = await allowedLocationIds(user);
  const r = rangeFromParams({ from: sp1(sp.from), to: sp1(sp.to) }, defaultDays);
  const books = sp1(sp.books) || (ids ? ids[0] : "CORPORATE");
  const scope: LedgerScope = { from: r.from, to: r.to };
  if (ids) scope.locationIds = ids.includes(books) ? [books] : ids;
  else if (books === "CORPORATE") scope.books = "CORPORATE";
  else if (books !== "ALL") scope.locationIds = [books];
  const options = ids
    ? await db.location.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
    : [{ id: "CORPORATE", name: "Vadiv corporate books (company + company stores)" }, { id: "ALL", name: "All books combined (not consolidated)" }, ...(await db.location.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }))];
  return { scope, r, books, options, ids };
}

export function BooksFilter({ books, options, r }: { books: string; options: { id: string; name: string }[]; r: { fromKey: string; toKey: string } }) {
  return (
    <form className="flex flex-wrap items-end gap-2">
      <label className="text-xs">Books<select className="input mt-1 w-72" name="books" defaultValue={books}>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
      <label className="text-xs">From<input className="input mt-1 w-40" type="date" name="from" defaultValue={r.fromKey} /></label>
      <label className="text-xs">To<input className="input mt-1 w-40" type="date" name="to" defaultValue={r.toKey} /></label>
      <button className="btn-secondary">Apply</button>
    </form>
  );
}
