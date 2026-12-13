import Link from "next/link";
import { notFound } from "next/navigation";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { customerStats } from "@/server/crm";
import { PageHeader, Card, Table, Stat, Badge } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR, formatDate } from "@/lib/money";
import { INTERACTION_TYPES } from "@/lib/constants";
import { CustomerFields } from "../../CustomerForm";
import { saveCustomerAction, addInteractionAction, closeInteractionAction, anonymiseCustomerAction } from "../../actions";

export default async function CustomerDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await guard("crm.view");
  const { id } = await params;
  const c = await db.customer.findUnique({ where: { id }, include: { interactions: { orderBy: { createdAt: "desc" } } } });
  if (!c) notFound();
  const ids = await allowedLocationIds(user);
  const sales = await db.sale.findMany({ where: { customerId: id, ...(ids ? { locationId: { in: ids } } : {}) }, include: { location: true, items: { include: { variant: { include: { product: true } } } } }, orderBy: { createdAt: "desc" } });
  const s = (await customerStats(null)).get(id);
  const locations = await db.location.findMany({ where: { type: { in: ["COMPANY_STORE", "FRANCHISE_STORE"] } } });
  // Recommendations: popular products in the customer's favourite category they haven't bought, in their size.
  const bought = new Set(sales.flatMap((x) => x.items.map((i) => i.variant.productId)));
  const favCat = (() => { const m = new Map<string, number>(); sales.forEach((x) => x.items.forEach((i) => m.set(i.variant.product.categoryId, (m.get(i.variant.product.categoryId) ?? 0) + i.qty))); return [...m].sort((a, b) => b[1] - a[1])[0]?.[0]; })();
  const recs = await db.saleItem.groupBy({ by: ["variantId"], where: { variant: { productId: { notIn: [...bought] }, ...(favCat ? { product: { categoryId: favCat } } : {}), ...(c.preferredSize ? { size: c.preferredSize } : {}) } }, _sum: { qty: true }, orderBy: { _sum: { qty: "desc" } }, take: 4 });
  const recVariants = await db.productVariant.findMany({ where: { id: { in: recs.map((r) => r.variantId) } }, include: { product: true } });
  return (
    <div className="space-y-4">
      <PageHeader title={c.name} subtitle={`${c.code} · ${c.phone ?? "no phone"} · customer since ${formatDate(c.createdAt)}`} crumbs={[{ label: "CRM", href: "/crm" }, { label: "Customers", href: "/crm/customers" }, { label: c.name }]}
        actions={<>{s && <Badge tone="tan">{s.segment}</Badge>}{can(user, "sales.create") && <Link className="btn-primary" href={`/pos?customer=${c.id}`}>New sale</Link>}</>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <Stat label="Lifetime spend" value={formatINR(s?.spend ?? 0, { noDecimals: true })} />
        <Stat label="Orders" value={s?.orders ?? 0} />
        <Stat label="Avg order" value={formatINR(s?.orders ? s.spend / s.orders : 0, { noDecimals: true })} />
        <Stat label="Last purchase" value={s ? `${s.recencyDays}d ago` : "—"} hint={s ? `typical gap ${s.avgGapDays}d` : undefined} />
        <Stat label="Est. CLV / churn" value={formatINR(s?.clv ?? 0, { compact: true })} hint={s ? `RFM ${s.score} · churn ${s.churn}` : "No purchases yet"} />
        <Stat label="Store credit / points" value={formatINR(c.storeCredit)} hint={`${c.loyaltyPoints} loyalty points`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Purchase history" className="lg:col-span-2" bodyClass="p-0">
          <Table head={["Invoice", "Date", "Store", "Items", "Total"]}>
            {sales.map((x) => <tr key={x.id}><td><Link className="link font-mono text-xs" href={`/sales/${x.id}`}>{x.number}</Link></td><td className="text-xs">{formatDate(x.createdAt)}</td><td className="text-xs">{x.location.name}</td><td className="text-xs">{x.items.map((i) => `${i.variant.product.name} ${i.variant.colour} UK${i.variant.size}`).join(", ")}</td><td className="num">{formatINR(x.total)}</td></tr>)}
          </Table>
        </Card>
        <Card title="Recommended for this customer">
          {recVariants.length ? <ul className="space-y-2 text-sm">{recVariants.map((v) => <li key={v.id}><Link className="link" href={`/products/${v.productId}`}>{v.product.name}</Link><div className="text-xs text-ink-500">{v.colour} · UK {v.size} · {formatINR(v.product.sellingPrice, { noDecimals: true })}</div></li>)}</ul> : <p className="text-sm text-ink-500">Not enough history yet.</p>}
          <p className="mt-3 text-[11px] text-ink-500">Best sellers in their most-bought category and preferred size that they haven&apos;t purchased.</p>
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Notes, cases & communication">
          {can(user, "crm.create") && <ActionForm action={addInteractionAction} submitLabel="Add" resetOnSuccess>
            <input type="hidden" name="customerId" value={c.id} />
            <div className="grid grid-cols-3 gap-2">
              <select className="input" name="type">{INTERACTION_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
              <input className="input col-span-2" name="subject" placeholder="Subject" required />
              <textarea className="input col-span-3" name="body" rows={2} placeholder="Details" />
              <label><span className="label">Follow-up due</span><input className="input" type="date" name="dueDate" /></label>
              <label><span className="label">Rating (feedback)</span><select className="input" name="rating"><option value="">—</option>{[5, 4, 3, 2, 1].map((n) => <option key={n}>{n}</option>)}</select></label>
              <label><span className="label">Invoice (warranty)</span><select className="input" name="saleId"><option value="">—</option>{sales.slice(0, 10).map((x) => <option key={x.id} value={x.id}>{x.number}</option>)}</select></label>
            </div>
          </ActionForm>}
          <ul className="mt-4 space-y-3">
            {c.interactions.map((i) => (
              <li key={i.id} className="rounded-lg border p-3 text-sm dark:border-stone-800">
                <div className="flex items-center justify-between"><span className="font-medium">{i.subject}</span><span className="flex gap-1"><Badge>{i.type}</Badge><Badge>{i.status}</Badge></span></div>
                {i.body && <p className="mt-1 text-xs">{i.body}</p>}
                <div className="mt-1 flex items-center justify-between text-[11px] text-ink-500"><span>{formatDate(i.createdAt, true)}{i.dueDate ? ` · due ${formatDate(i.dueDate)}` : ""}{i.rating ? ` · ${i.rating}★` : ""}</span>
                  {i.status === "OPEN" && can(user, "crm.edit") && <ActionForm action={closeInteractionAction} inline submitLabel="Close" submitClass="btn-secondary btn-sm"><input type="hidden" name="id" value={i.id} /></ActionForm>}</div>
              </li>
            ))}
          </ul>
        </Card>
        {can(user, "crm.edit") && <Card title="Profile & consent">
          <ActionForm action={saveCustomerAction} submitLabel="Save profile"><CustomerFields c={c} locations={locations} /></ActionForm>
          {can(user, "crm.delete") && <div className="mt-4 border-t pt-3 dark:border-stone-800"><ActionForm action={anonymiseCustomerAction} submitLabel="Erase personal data" submitClass="btn-danger btn-sm" confirm="Erase this customer's personal data? Sales history is kept anonymously."><input type="hidden" name="id" value={c.id} /></ActionForm></div>}
        </Card>}
      </div>
    </div>
  );
}
