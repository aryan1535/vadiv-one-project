import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Notice } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR, paiseToRupeeString } from "@/lib/money";
import { saveCategoryAction, saveTaxClassAction } from "../actions";

export default async function Categories() {
  const user = await guard("products.view");
  const [cats, taxes] = await Promise.all([db.category.findMany({ include: { _count: { select: { products: true } } }, orderBy: { name: "asc" } }), db.taxClass.findMany({ include: { _count: { select: { products: true } } } })]);
  const manage = can(user, "products.manage");
  return (
    <div className="space-y-4">
      <PageHeader title="Categories & tax classes" crumbs={[{ label: "Products", href: "/products" }, { label: "Categories & tax" }]} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Categories" bodyClass="p-0">
          <Table head={["Code", "Name", "Products"]}>{cats.map((c) => <tr key={c.id}><td className="font-mono">{c.code}</td><td>{c.name}</td><td className="num">{c._count.products}</td></tr>)}</Table>
          {manage && <div className="border-t p-4 dark:border-stone-800"><ActionForm action={saveCategoryAction} submitLabel="Add category" resetOnSuccess inline><input className="input w-24" name="code" placeholder="ABC" required /><input className="input" name="name" placeholder="Name" required /></ActionForm></div>}
        </Card>
        <Card title="GST tax classes">
          <Notice tone="warn">Rates are configuration, not legal advice. Confirm the current GST notification for footwear (slab by per-pair value) with your CA.</Notice>
          <div className="mt-3 space-y-4">
            {taxes.map((t) => (
              <ActionForm key={t.id} action={saveTaxClassAction} submitLabel={manage ? "Save" : undefined} className="rounded-lg border p-3 dark:border-stone-800">
                <input type="hidden" name="id" value={t.id} />
                <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                  <input className="input md:col-span-2" name="name" defaultValue={t.name} disabled={!manage} />
                  <input className="input" name="hsnCode" defaultValue={t.hsnCode ?? ""} placeholder="HSN" disabled={!manage} />
                  <input className="input" name="rateLow" type="number" defaultValue={t.rateLow} title="Rate ≤ threshold (%)" disabled={!manage} />
                  <input className="input" name="rateHigh" type="number" defaultValue={t.rateHigh} title="Rate > threshold (%)" disabled={!manage} />
                  <label className="md:col-span-2"><span className="label">Threshold per pair (₹)</span><input className="input" name="threshold" defaultValue={paiseToRupeeString(t.threshold)} disabled={!manage} /></label>
                  <input className="input md:col-span-3 self-end" name="note" defaultValue={t.note ?? ""} disabled={!manage} />
                </div>
                <p className="text-xs text-ink-500">{t.rateLow}% up to {formatINR(t.threshold, { noDecimals: true })}, {t.rateHigh}% above · {t._count.products} products</p>
              </ActionForm>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
