import Link from "next/link";
import { notFound } from "next/navigation";
import { guard, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { getAllSettings } from "@/server/settings";
import { Badge, Notice } from "@/components/ui";
import { Barcode, PrintButton } from "@/components/client/Barcode";
import { formatINR, formatDate } from "@/lib/money";
import { PAYMENT_METHODS } from "@/lib/constants";

export default async function Invoice({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ print?: string }> }) {
  const user = await guard("sales.view");
  const { id } = await params;
  const { print } = await searchParams;
  const s = await db.sale.findUnique({ where: { id }, include: { location: { include: { franchise: true } }, customer: true, payments: true, promotion: true, returns: true, items: { include: { variant: { include: { product: { include: { taxClass: true } } } } } } } });
  if (!s) notFound();
  const ids = await allowedLocationIds(user);
  if (ids && !ids.includes(s.locationId)) notFound();
  const settings = await getAllSettings();
  const cashier = s.cashierId ? await db.user.findUnique({ where: { id: s.cashierId }, select: { name: true } }) : null;
  const seller = s.location.franchise ? { name: s.location.franchise.legalEntity ?? s.location.franchise.name, gstin: s.location.franchise.gstin } : { name: settings["company.name"], gstin: settings["company.gstin"] };
  const byRate = new Map<number, { taxable: number; tax: number }>();
  for (const i of s.items) { const g = byRate.get(i.taxRate) ?? { taxable: 0, tax: 0 }; g.taxable += i.lineTotal - i.taxAmount; g.tax += i.taxAmount; byRate.set(i.taxRate, g); }
  return (
    <div className="mx-auto max-w-3xl">
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <Link href="/sales" className="btn-ghost">← Sales</Link>
        <PrintButton label="Print invoice" />
        {can(user, "sales.create") && s.status !== "RETURNED" && <Link className="btn-secondary" href={`/sales/returns/new?sale=${s.id}`}>Return / exchange</Link>}
        {can(user, "sales.create") && <Link className="btn-secondary" href="/pos">New sale</Link>}
        {print && <span className="text-sm text-brand-700">Sale completed.</span>}
      </div>
      <div className="card p-8 text-sm print:p-0">
        <div className="flex justify-between border-b pb-4 dark:border-stone-800">
          <div><div className="text-xl font-bold text-brand-800 dark:text-brand-300">{seller.name}</div><div className="text-xs text-ink-500">{s.location.name}<br />{s.location.address}{s.location.pincode ? ` - ${s.location.pincode}` : ""}<br />{s.location.state} · GSTIN: {seller.gstin || "not configured"}</div></div>
          <div className="text-right"><div className="text-lg font-semibold">TAX INVOICE</div><div className="font-mono">{s.number}</div><div className="text-xs">{formatDate(s.createdAt, true)}</div><div className="mt-1"><Badge>{s.status}</Badge></div></div>
        </div>
        <div className="flex justify-between py-3 text-xs">
          <div><b>Bill to:</b> {s.customer ? `${s.customer.name} · ${s.customer.phone ?? ""}` : "Walk-in customer"}</div>
          <div>Cashier: {cashier?.name ?? "—"} · Place of supply: {s.location.state}</div>
        </div>
        <table className="table">
          <thead><tr><th>#</th><th>Item</th><th>HSN</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Disc.</th><th className="num">GST</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {s.items.map((i, n) => (
              <tr key={i.id}>
                <td>{n + 1}</td><td>{i.variant.product.name}<div className="text-[11px] text-ink-500">{i.variant.colour} · UK {i.variant.size} · {i.variant.sku}{i.qtyReturned ? ` · ${i.qtyReturned} returned` : ""}</div></td>
                <td className="text-xs">{i.variant.product.taxClass.hsnCode}</td><td className="num">{i.qty}</td><td className="num">{formatINR(i.unitPrice)}</td><td className="num">{i.discount ? formatINR(i.discount) : ""}</td><td className="num">{i.taxRate}%</td><td className="num">{formatINR(i.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-4 grid grid-cols-2 gap-6">
          <table className="text-xs">
            <thead><tr className="text-left text-ink-500"><th>GST %</th><th className="text-right">Taxable</th><th className="text-right">CGST</th><th className="text-right">SGST</th></tr></thead>
            <tbody>{[...byRate].map(([rate, g]) => <tr key={rate}><td>{rate}%</td><td className="text-right">{formatINR(g.taxable)}</td><td className="text-right">{formatINR(Math.floor(g.tax / 2))}</td><td className="text-right">{formatINR(g.tax - Math.floor(g.tax / 2))}</td></tr>)}</tbody>
          </table>
          <dl className="space-y-1">
            <div className="flex justify-between"><dt>Gross</dt><dd>{formatINR(s.subtotal)}</dd></div>
            <div className="flex justify-between"><dt>Discount{s.promotion ? ` (${s.promotion.name})` : ""}{s.couponCode ? ` [${s.couponCode}]` : ""}</dt><dd>−{formatINR(s.discountTotal)}</dd></div>
            <div className="flex justify-between text-xs text-ink-500"><dt>GST included</dt><dd>{formatINR(s.taxTotal)}</dd></div>
            <div className="flex justify-between border-t pt-1 text-base font-bold dark:border-stone-800"><dt>Total</dt><dd>{formatINR(s.total)}</dd></div>
            {s.payments.map((p) => <div key={p.id} className="flex justify-between text-xs"><dt>{PAYMENT_METHODS[p.method as keyof typeof PAYMENT_METHODS] ?? p.method}{p.reference ? ` (${p.reference})` : ""}</dt><dd>{formatINR(p.amount)}</dd></div>)}
          </dl>
        </div>
        <div className="mt-6 flex items-end justify-between border-t pt-4 text-[11px] text-ink-500 dark:border-stone-800">
          <div>Exchange/returns within {settings["returns.windowDays"]} days with this invoice. Prices inclusive of GST.<br />Thank you for choosing Vadiv.</div>
          <Barcode value={s.number.replace(/\//g, "-")} height={30} width={1} fontSize={9} />
        </div>
      </div>
      {s.returns.length > 0 && <div className="no-print mt-4"><Notice>Returns against this invoice: {s.returns.map((r) => `${r.number} (${formatINR(r.amount)}, ${r.resolution})`).join(", ")}</Notice></div>}
    </div>
  );
}
