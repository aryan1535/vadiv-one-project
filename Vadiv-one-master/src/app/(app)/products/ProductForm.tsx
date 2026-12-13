import { Field } from "@/components/ui";
import { paiseToRupeeString } from "@/lib/money";
import { PRODUCT_STATUS, COLOURS, UK_SIZES } from "@/lib/constants";

type P = Record<string, unknown> & { id?: string };
const d = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : "");
const r = (v: unknown) => (typeof v === "number" ? paiseToRupeeString(v) : "");

export function ProductFields({ p, categories, taxClasses, suppliers, isNew }: { p?: P; categories: { id: string; name: string }[]; taxClasses: { id: string; name: string }[]; suppliers: { id: string; name: string }[]; isNew?: boolean }) {
  const v = (k: string) => (p?.[k] ?? "") as string;
  return (
    <div className="space-y-6">
      <fieldset className="grid gap-3 md:grid-cols-3">
        <legend className="mb-2 text-sm font-semibold">Identity</legend>
        <Field label="Product name *"><input className="input" name="name" defaultValue={v("name")} required /></Field>
        {isNew ? <Field label="Design code (in SKU) *" hint="2–6 letters, e.g. SIG"><input className="input uppercase" name="code" required pattern="[A-Za-z0-9]{2,6}" /></Field>
          : <Field label="Design code"><input className="input" value={v("code")} disabled /></Field>}
        <Field label="Category *"><select className="input" name="categoryId" defaultValue={v("categoryId")} required>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Design name"><input className="input" name="designName" defaultValue={v("designName")} /></Field>
        <Field label="Model number"><input className="input" name="modelNumber" defaultValue={v("modelNumber")} /></Field>
        <Field label="Subcategory"><input className="input" name="subcategory" defaultValue={v("subcategory")} /></Field>
        <Field label="Material"><input className="input" name="material" defaultValue={v("material")} /></Field>
        <Field label="Collection"><input className="input" name="collection" defaultValue={v("collection")} /></Field>
        <Field label="Season"><input className="input" name="season" defaultValue={v("season")} /></Field>
        <Field label="Style"><input className="input" name="style" defaultValue={v("style")} /></Field>
        <Field label="Gender"><select className="input" name="gender" defaultValue={v("gender") || "MEN"}><option>MEN</option><option>WOMEN</option><option>UNISEX</option></select></Field>
        <Field label="Status"><select className="input" name="status" defaultValue={v("status") || "ACTIVE"}>{PRODUCT_STATUS.map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Description" className="md:col-span-3"><textarea className="input" name="description" rows={2} defaultValue={v("description")} /></Field>
      </fieldset>
      {isNew && (
        <fieldset className="grid gap-3 md:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">Variants — one SKU and barcode per colour × size</legend>
          <Field label="Colours (comma separated) *" hint={`e.g. ${COLOURS.slice(0, 3).join(", ")}`}><input className="input" name="colours" required placeholder="Brown, Black" /></Field>
          <Field label="UK sizes (comma separated) *"><input className="input" name="sizes" required defaultValue={UK_SIZES.slice(1, 7).join(", ")} /></Field>
        </fieldset>
      )}
      <fieldset className="grid gap-3 md:grid-cols-5">
        <legend className="mb-2 text-sm font-semibold">Pricing (₹ per pair, GST inclusive for retail)</legend>
        <Field label="Cost price *"><input className="input" name="costPrice" inputMode="decimal" defaultValue={r(p?.costPrice)} required /></Field>
        <Field label="MRP *"><input className="input" name="mrp" inputMode="decimal" defaultValue={r(p?.mrp)} required /></Field>
        <Field label="Selling price *"><input className="input" name="sellingPrice" inputMode="decimal" defaultValue={r(p?.sellingPrice)} required /></Field>
        <Field label="Franchise wholesale *" hint="ex-GST"><input className="input" name="wholesalePrice" inputMode="decimal" defaultValue={r(p?.wholesalePrice)} required /></Field>
        <Field label="Dealer price"><input className="input" name="dealerPrice" inputMode="decimal" defaultValue={r(p?.dealerPrice)} /></Field>
        <Field label="Tax class *"><select className="input" name="taxClassId" defaultValue={v("taxClassId")} required>{taxClasses.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="discountEligible" defaultChecked={p ? !!p.discountEligible : true} /> Discount eligible</label>
      </fieldset>
      <fieldset className="grid gap-3 md:grid-cols-4">
        <legend className="mb-2 text-sm font-semibold">Supply & replenishment</legend>
        <Field label="Supplier"><select className="input" name="supplierId" defaultValue={v("supplierId")}><option value="">In-house manufactured</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Manufacturer"><input className="input" name="manufacturer" defaultValue={v("manufacturer") || "Vadiv Footwear (in-house)"} /></Field>
        <Field label="Min stock per store"><input className="input" type="number" min={0} name="minStock" defaultValue={(p?.minStock as number) ?? 2} /></Field>
        <Field label="Reorder quantity"><input className="input" type="number" min={0} name="reorderQty" defaultValue={(p?.reorderQty as number) ?? 6} /></Field>
        <Field label="Lead time (days)"><input className="input" type="number" min={0} name="leadTimeDays" defaultValue={(p?.leadTimeDays as number) ?? 14} /></Field>
        <Field label="Launch date"><input className="input" type="date" name="launchDate" defaultValue={d(p?.launchDate)} /></Field>
        <Field label="Discontinuation date"><input className="input" type="date" name="discontinueDate" defaultValue={d(p?.discontinueDate)} /></Field>
        <Field label="Weight (g)"><input className="input" type="number" name="weightGrams" defaultValue={(p?.weightGrams as number) ?? ""} /></Field>
        <Field label="Dimensions"><input className="input" name="dimensions" defaultValue={v("dimensions")} placeholder="33 × 21 × 12 cm box" /></Field>
        <Field label="Warranty"><input className="input" name="warranty" defaultValue={v("warranty")} /></Field>
        <Field label="Product image (JPG/PNG/WebP, ≤2 MB)" className="md:col-span-2"><input className="input" type="file" name="image" accept="image/jpeg,image/png,image/webp" /></Field>
      </fieldset>
    </div>
  );
}
