import { Field } from "@/components/ui";
import { paiseToRupeeString } from "@/lib/money";

type E = { name?: string; phone?: string | null; email?: string | null; address?: string | null; emergencyContact?: string | null; designation?: string; department?: string; locationId?: string; joiningDate?: Date; exitDate?: Date | null; employmentType?: string; shiftStart?: string; shiftEnd?: string; status?: string; userId?: string | null; basicSalary?: number; allowances?: number; commissionPct?: number; bankAccount?: string | null; ifsc?: string | null; pan?: string | null };
export function EmployeeFields({ e, locations, users, showPay }: { e?: E; locations: { id: string; name: string }[]; users: { id: string; name: string; email: string }[]; showPay: boolean }) {
  const d = (x?: Date | null) => (x ? x.toISOString().slice(0, 10) : "");
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-4">
        <Field label="Full name *"><input className="input" name="name" defaultValue={e?.name} required /></Field>
        <Field label="Designation *"><input className="input" name="designation" defaultValue={e?.designation} required placeholder="Sales Associate" /></Field>
        <Field label="Department *"><select className="input" name="department" defaultValue={e?.department ?? "Retail"}>{["Retail", "Warehouse", "Manufacturing", "Finance", "HR", "Marketing", "Management"].map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label="Location"><select className="input" name="locationId" defaultValue={e?.locationId}>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
        <Field label="Phone"><input className="input" name="phone" defaultValue={e?.phone ?? ""} /></Field>
        <Field label="Email"><input className="input" name="email" defaultValue={e?.email ?? ""} /></Field>
        <Field label="Address" className="md:col-span-2"><input className="input" name="address" defaultValue={e?.address ?? ""} /></Field>
        <Field label="Emergency contact"><input className="input" name="emergencyContact" defaultValue={e?.emergencyContact ?? ""} /></Field>
        <Field label="Joining date"><input className="input" type="date" name="joiningDate" defaultValue={d(e?.joiningDate)} /></Field>
        <Field label="Exit date"><input className="input" type="date" name="exitDate" defaultValue={d(e?.exitDate)} /></Field>
        <Field label="Employment type"><select className="input" name="employmentType" defaultValue={e?.employmentType ?? "FULL_TIME"}><option>FULL_TIME</option><option>PART_TIME</option><option>CONTRACT</option></select></Field>
        <Field label="Shift start"><input className="input" name="shiftStart" defaultValue={e?.shiftStart ?? "10:00"} /></Field>
        <Field label="Shift end"><input className="input" name="shiftEnd" defaultValue={e?.shiftEnd ?? "20:00"} /></Field>
        <Field label="Status"><select className="input" name="status" defaultValue={e?.status ?? "ACTIVE"}><option>ACTIVE</option><option>ON_LEAVE</option><option>EXITED</option></select></Field>
        <Field label="Login account" hint="links sales for commission"><select className="input" name="userId" defaultValue={e?.userId ?? ""}><option value="">— none —</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.email})</option>)}</select></Field>
      </div>
      {showPay && (
        <fieldset className="rounded-lg border border-amber-200 p-3 dark:border-amber-900">
          <legend className="px-1 text-xs font-semibold text-amber-800 dark:text-amber-300">Pay & bank (restricted to payroll users)</legend>
          <div className="grid gap-3 md:grid-cols-6">
            <Field label="Basic / month (₹)"><input className="input" name="basicSalary" defaultValue={e?.basicSalary ? paiseToRupeeString(e.basicSalary) : ""} /></Field>
            <Field label="Allowances / month (₹)"><input className="input" name="allowances" defaultValue={e?.allowances ? paiseToRupeeString(e.allowances) : ""} /></Field>
            <Field label="Commission % of own sales"><input className="input" type="number" name="commissionPct" defaultValue={e?.commissionPct ?? 0} /></Field>
            <Field label="Bank account"><input className="input" name="bankAccount" defaultValue={e?.bankAccount ?? ""} autoComplete="off" /></Field>
            <Field label="IFSC"><input className="input uppercase" name="ifsc" defaultValue={e?.ifsc ?? ""} /></Field>
            <Field label="PAN"><input className="input uppercase" name="pan" defaultValue={e?.pan ?? ""} /></Field>
          </div>
        </fieldset>
      )}
    </div>
  );
}
