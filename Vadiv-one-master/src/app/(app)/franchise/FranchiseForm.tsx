import { Field } from "@/components/ui";
import { paiseToRupeeString } from "@/lib/money";

const d = (v: Date | null | undefined) => (v ? v.toISOString().slice(0, 10) : "");
type F = Record<string, unknown>;
export function FranchiseFields({ f, regions, isNew }: { f?: F; regions: { id: string; name: string }[]; isNew?: boolean }) {
  const v = (k: string) => ((f?.[k] as string) ?? "");
  return (
    <div className="grid gap-3 md:grid-cols-4">
      {isNew && <Field label="Code *" hint="e.g. FR-NSK"><input className="input uppercase" name="code" required /></Field>}
      <Field label="Franchise name *"><input className="input" name="name" defaultValue={v("name")} required /></Field>
      <Field label="Owner *"><input className="input" name="ownerName" defaultValue={v("ownerName")} required /></Field>
      <Field label="Legal entity"><input className="input" name="legalEntity" defaultValue={v("legalEntity")} /></Field>
      <Field label="GSTIN"><input className="input uppercase" name="gstin" defaultValue={v("gstin")} /></Field>
      <Field label="Phone"><input className="input" name="phone" defaultValue={v("phone")} /></Field>
      <Field label="Email"><input className="input" name="email" defaultValue={v("email")} /></Field>
      <Field label="Address" className="md:col-span-2"><input className="input" name="address" defaultValue={v("address")} /></Field>
      <Field label="City"><input className="input" name="city" defaultValue={v("city")} /></Field>
      <Field label="State"><input className="input" name="state" defaultValue={v("state") || "Maharashtra"} /></Field>
      <Field label="PIN"><input className="input" name="pincode" defaultValue={v("pincode")} /></Field>
      <Field label="Region"><select className="input" name="regionId" defaultValue={v("regionId")}><option value="">—</option>{regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
      <Field label="Model"><select className="input" name="model" defaultValue={v("model") || "FOFO"}><option value="FOFO">FOFO (franchise owned & operated)</option><option value="FOCO">FOCO (company operated)</option></select></Field>
      <Field label="Franchise fee (₹)"><input className="input" name="franchiseFee" defaultValue={f ? paiseToRupeeString(f.franchiseFee as number) : ""} /></Field>
      <Field label="Security deposit (₹)"><input className="input" name="securityDeposit" defaultValue={f ? paiseToRupeeString(f.securityDeposit as number) : ""} /></Field>
      <Field label="Royalty % of net sales"><input className="input" type="number" name="royaltyPercent" defaultValue={(f?.royaltyPercent as number) ?? 4} /></Field>
      <Field label="Approved categories (codes)"><input className="input" name="approvedCategories" defaultValue={v("approvedCategories")} placeholder="LOA,KOL,SAN" /></Field>
      <Field label="Agreement start"><input className="input" type="date" name="agreementStart" defaultValue={d(f?.agreementStart as Date)} /></Field>
      <Field label="Agreement expiry"><input className="input" type="date" name="agreementEnd" defaultValue={d(f?.agreementEnd as Date)} /></Field>
      <Field label="Store opening"><input className="input" type="date" name="openingDate" defaultValue={d(f?.openingDate as Date)} /></Field>
      <Field label="Notes" className="md:col-span-4"><input className="input" name="notes" defaultValue={v("notes")} /></Field>
    </div>
  );
}
