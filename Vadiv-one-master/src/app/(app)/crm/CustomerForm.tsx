import { Field } from "@/components/ui";
import { CUSTOMER_SOURCES } from "@/lib/constants";

const d = (v: Date | null | undefined) => (v ? v.toISOString().slice(0, 10) : "");
type C = { id?: string; name?: string; phone?: string | null; email?: string | null; address?: string | null; city?: string | null; state?: string | null; pincode?: string | null; birthday?: Date | null; anniversary?: Date | null; preferredLocationId?: string | null; preferredCategory?: string | null; preferredSize?: string | null; source?: string | null; tags?: string | null; status?: string; consentSms?: boolean; consentEmail?: boolean; consentWhatsapp?: boolean };

export function CustomerFields({ c, locations }: { c?: C; locations: { id: string; name: string }[] }) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {c?.id && <input type="hidden" name="id" value={c.id} />}
      <Field label="Full name *"><input className="input" name="name" defaultValue={c?.name ?? ""} required /></Field>
      <Field label="Mobile"><input className="input" name="phone" defaultValue={c?.phone ?? ""} inputMode="tel" /></Field>
      <Field label="Email"><input className="input" name="email" type="email" defaultValue={c?.email ?? ""} /></Field>
      <Field label="Address" className="md:col-span-3"><input className="input" name="address" defaultValue={c?.address ?? ""} /></Field>
      <Field label="City"><input className="input" name="city" defaultValue={c?.city ?? ""} /></Field>
      <Field label="State"><input className="input" name="state" defaultValue={c?.state ?? "Maharashtra"} /></Field>
      <Field label="PIN code"><input className="input" name="pincode" defaultValue={c?.pincode ?? ""} /></Field>
      <Field label="Birthday"><input className="input" type="date" name="birthday" defaultValue={d(c?.birthday)} /></Field>
      <Field label="Anniversary"><input className="input" type="date" name="anniversary" defaultValue={d(c?.anniversary)} /></Field>
      <Field label="Preferred store"><select className="input" name="preferredLocationId" defaultValue={c?.preferredLocationId ?? ""}><option value="">—</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
      <Field label="Preferred size (UK)"><input className="input" name="preferredSize" defaultValue={c?.preferredSize ?? ""} /></Field>
      <Field label="Preferred category"><input className="input" name="preferredCategory" defaultValue={c?.preferredCategory ?? ""} /></Field>
      <Field label="Acquisition source"><select className="input" name="source" defaultValue={c?.source ?? "WALK_IN"}>{CUSTOMER_SOURCES.map((s) => <option key={s}>{s}</option>)}</select></Field>
      <Field label="Tags (comma separated)"><input className="input" name="tags" defaultValue={c?.tags ?? ""} /></Field>
      <Field label="Status"><select className="input" name="status" defaultValue={c?.status ?? "ACTIVE"}><option>ACTIVE</option><option>VIP</option><option>INACTIVE</option></select></Field>
      <fieldset className="md:col-span-3 flex flex-wrap gap-4 rounded-lg border p-3 text-sm dark:border-stone-800">
        <legend className="px-1 text-xs font-semibold">Marketing consent (recorded only with the customer&apos;s explicit agreement)</legend>
        <label className="flex items-center gap-2"><input type="checkbox" name="consentSms" defaultChecked={c?.consentSms} />SMS</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="consentWhatsapp" defaultChecked={c?.consentWhatsapp} />WhatsApp</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="consentEmail" defaultChecked={c?.consentEmail} />Email</label>
      </fieldset>
    </div>
  );
}
