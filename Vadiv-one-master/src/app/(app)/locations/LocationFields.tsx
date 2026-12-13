import { Field } from "@/components/ui";
import { LOCATION_TYPES } from "@/lib/constants";
import { paiseToRupeeString } from "@/lib/money";

type L = { name?: string; type?: string; address?: string | null; city?: string | null; state?: string | null; pincode?: string | null; phone?: string | null; email?: string | null; managerName?: string | null; capacity?: number | null; status?: string; openingDate?: Date | null; hours?: string | null; monthlyTarget?: number; regionId?: string | null };
export function LocationFields({ l, regions, isNew }: { l?: L; regions: { id: string; name: string }[]; isNew?: boolean }) {
  return (
    <div className="grid gap-3 md:grid-cols-4">
      {isNew && <Field label="Code *" hint="2–5 chars, used in invoice numbers"><input className="input uppercase" name="code" required /></Field>}
      <Field label="Name *"><input className="input" name="name" defaultValue={l?.name} required /></Field>
      <Field label="Type"><select className="input" name="type" defaultValue={l?.type ?? "COMPANY_STORE"} disabled={l?.type === "FRANCHISE_STORE"}>{Object.entries(LOCATION_TYPES).filter(([k]) => k !== "FRANCHISE_STORE" || l?.type === k).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>{l?.type === "FRANCHISE_STORE" && <input type="hidden" name="type" value="FRANCHISE_STORE" />}</Field>
      <Field label="Region"><select className="input" name="regionId" defaultValue={l?.regionId ?? ""}><option value="">—</option>{regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
      <Field label="Status"><select className="input" name="status" defaultValue={l?.status ?? "ACTIVE"}><option>ACTIVE</option><option>INACTIVE</option></select></Field>
      <Field label="Address" className="md:col-span-2"><input className="input" name="address" defaultValue={l?.address ?? ""} /></Field>
      <Field label="City"><input className="input" name="city" defaultValue={l?.city ?? ""} /></Field>
      <Field label="State"><input className="input" name="state" defaultValue={l?.state ?? "Maharashtra"} /></Field>
      <Field label="PIN"><input className="input" name="pincode" defaultValue={l?.pincode ?? ""} /></Field>
      <Field label="Phone"><input className="input" name="phone" defaultValue={l?.phone ?? ""} /></Field>
      <Field label="Email"><input className="input" name="email" defaultValue={l?.email ?? ""} /></Field>
      <Field label="Manager"><input className="input" name="managerName" defaultValue={l?.managerName ?? ""} /></Field>
      <Field label="Capacity (pairs)"><input className="input" type="number" name="capacity" defaultValue={l?.capacity ?? ""} /></Field>
      <Field label="Monthly sales target (₹)"><input className="input" name="monthlyTarget" defaultValue={l?.monthlyTarget ? paiseToRupeeString(l.monthlyTarget) : ""} /></Field>
      <Field label="Opening date"><input className="input" type="date" name="openingDate" defaultValue={l?.openingDate?.toISOString().slice(0, 10) ?? ""} /></Field>
      <Field label="Operating hours"><input className="input" name="hours" defaultValue={l?.hours ?? ""} placeholder="10:00–21:00" /></Field>
    </div>
  );
}
