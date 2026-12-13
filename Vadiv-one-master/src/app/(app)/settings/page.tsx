import { guard, can } from "@/server/auth";
import { getAllSettings } from "@/server/settings";
import { PageHeader, Card, Field, Notice } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { saveSettingsAction } from "./actions";

const GROUPS: { title: string; fields: [key: string, label: string, hint?: string][] }[] = [
  { title: "Company", fields: [["company.name", "Company name"], ["company.gstin", "GSTIN", "printed on invoices"], ["company.address", "Address"], ["company.state", "State", "intra-state = CGST+SGST"]] },
  { title: "POS & returns", fields: [["pos.maxDiscountPctWithoutApproval", "Max manual discount % without manager approval"], ["returns.windowDays", "Return window (days)"], ["loyalty.pointsPer100", "Loyalty points per ₹100"], ["lowstock.popupCooldownHours", "Low-stock popup cooldown (hours)"]] },
  { title: "Payroll (paise for money values — verify with your CA)", fields: [["payroll.workingDays", "Working days / month"], ["payroll.pfPercent", "PF % of basic"], ["payroll.pfWageCap", "PF wage cap (paise)", "1500000 = ₹15,000"], ["payroll.esiPercent", "ESI employee %"], ["payroll.esiGrossLimit", "ESI gross limit (paise)"], ["payroll.professionalTax", "Professional tax / month (paise)"], ["payroll.overtimeRatePerHour", "Overtime rate / hour (paise)"]] },
];

export default async function SettingsPage() {
  const user = await guard("settings.view");
  const s = await getAllSettings();
  const edit = can(user, "settings.manage");
  return (
    <div className="space-y-4">
      <PageHeader title="System settings" subtitle="Changes are audit-logged" crumbs={[{ label: "Settings" }]} />
      <Notice>Negative stock is permanently disabled. Books lock date is set under Finance → Overview. Email, SMS, WhatsApp and payment-gateway providers need credentials in <code>.env</code> (see README); none are configured in this build, so those channels are inactive.</Notice>
      <ActionForm action={saveSettingsAction} submitLabel={edit ? "Save settings" : undefined}>
        <div className="space-y-4">{GROUPS.map((g) => <Card key={g.title} title={g.title}><div className="grid gap-3 md:grid-cols-4">{g.fields.map(([k, l, h]) => <Field key={k} label={l} hint={h}><input className="input" name={k} defaultValue={s[k]} disabled={!edit} /></Field>)}</div></Card>)}</div>
      </ActionForm>
    </div>
  );
}
