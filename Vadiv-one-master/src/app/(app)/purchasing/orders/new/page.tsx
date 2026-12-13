import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Field } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { ItemPicker } from "@/components/client/ItemPicker";
import { userLocations } from "@/server/queries";
import { createPOAction } from "../../actions";

export default async function NewPO() {
  const user = await guard("purchasing.create");
  const [suppliers, locations, materials] = await Promise.all([db.supplier.findMany({ where: { active: true }, orderBy: { name: "asc" } }), userLocations(user, ["CENTRAL_WAREHOUSE", "REGIONAL_WAREHOUSE", "MANUFACTURING"]), db.rawMaterial.findMany({ orderBy: { name: "asc" } })]);
  return (
    <div>
      <PageHeader title="New purchase requisition / order" crumbs={[{ label: "Purchasing", href: "/purchasing" }, { label: "New" }]} />
      <Card>
        <ActionForm action={createPOAction}>
          <div className="grid gap-3 md:grid-cols-4">
            <Field label="Supplier *"><select className="input" name="supplierId" required>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.leadTimeDays}d lead)</option>)}</select></Field>
            <Field label="Deliver to *"><select className="input" name="locationId" required>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
            <Field label="Expected delivery"><input className="input" type="date" name="expectedDate" /></Field>
            <Field label="GST on footwear lines (%)"><input className="input" type="number" name="taxRate" defaultValue={5} min={0} max={28} /></Field>
          </div>
          <h3 className="pt-2 text-sm font-semibold">Finished goods (scan or search SKUs, set unit cost)</h3>
          <ItemPicker withCost />
          <h3 className="pt-2 text-sm font-semibold">Raw materials (quantity)</h3>
          <div className="grid gap-2 md:grid-cols-3">{materials.map((m) => <label key={m.id} className="flex items-center gap-2 text-sm"><input className="input w-24" type="number" step="0.01" min={0} name={`m_${m.id}`} /><span>{m.name} <span className="text-xs text-ink-500">({m.unit}, stock {m.stock})</span></span></label>)}</div>
          <Field label="Raw material GST (%)"><input className="input w-32" type="number" name="materialTaxRate" defaultValue={12} /></Field>
          <Field label="Notes"><input className="input" name="notes" /></Field>
          <div className="flex gap-2"><button className="btn-secondary" name="submit" value="0">Save as requisition (draft)</button><button className="btn-primary" name="submit" value="1">Submit for approval</button></div>
        </ActionForm>
      </Card>
    </div>
  );
}
