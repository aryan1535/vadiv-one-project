// Payroll calculation. Pure function, configurable through settings (unit tested).
// The defaults (PF 12% on basic capped at ₹15,000; ESI 0.75% when gross ≤ ₹21,000; Maharashtra
// professional tax ₹200) are common starting points. They MUST be confirmed with a payroll
// consultant / CA before live use. TDS is left at zero until employee tax declarations are captured.

export type PayrollConfig = {
  workingDays: number;
  pfPercent: number;
  pfWageCap: number; // paise
  esiPercent: number;
  esiGrossLimit: number; // paise
  professionalTax: number; // paise per month
  overtimeRatePerHour: number; // paise
};

export type PayslipInput = {
  basicSalary: number;
  allowances: number;
  lopDays: number; // unpaid absence + unpaid leave
  overtimeMinutes: number;
  commissionBase: number; // own sales in the month, paise
  commissionPct: number;
  tds?: number;
};

export function calculatePayslip(e: PayslipInput, c: PayrollConfig) {
  const lop = Math.min(Math.max(0, e.lopDays), c.workingDays);
  const paidDays = c.workingDays - lop;
  const basic = Math.round((e.basicSalary * paidDays) / c.workingDays);
  const allowances = Math.round((e.allowances * paidDays) / c.workingDays);
  const overtimePay = Math.round((e.overtimeMinutes / 60) * c.overtimeRatePerHour);
  const commission = Math.round((e.commissionBase * e.commissionPct) / 100);
  const gross = basic + allowances + overtimePay + commission;
  const pf = Math.round((Math.min(basic, c.pfWageCap) * c.pfPercent) / 100);
  const esi = gross <= c.esiGrossLimit ? Math.ceil((gross * c.esiPercent) / 100) : 0;
  const professionalTax = gross > 0 ? c.professionalTax : 0;
  const tds = e.tds ?? 0;
  const net = gross - pf - esi - professionalTax - tds;
  return { workingDays: c.workingDays, paidDays, lopDays: lop, basic, allowances, overtimePay, commission, gross, pf, esi, professionalTax, tds, net };
}
