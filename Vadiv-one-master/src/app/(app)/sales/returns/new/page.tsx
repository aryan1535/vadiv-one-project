import Link from "next/link";
import { guard, allowedLocationIds, can } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Notice, Field } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR, formatDate } from "@/lib/money";
import { RETURN_REASONS, RETURN_CONDITIONS, PAYMENT_METHODS } from "@/lib/constants";
import { getNumberSetting } from "@/server/settings";
import { createReturnAction } from "../../actions";

export default async function NewReturn({ searchParams }: { searchParams: Promise<{ sale?: string; number?: string }> }) {
  const user = await guard("sales.create");
  const sp = await searchParams;
  const ids = await allowedLocationIds(user);
  const sale = await db.sale.findFirst({ where: { ...(sp.sale ? { id: sp.sale } : { number: sp.number?.trim() ?? "-" }), ...(ids ? { locationId: { in: ids } } : {}) }, include: { customer: true, items: { include: { variant: { include: { product: true } } } } } });
  if (!sale) return <div><PageHeader title="Return" crumbs={[{ label: "Returns", href: "/sales/returns" }, { label: "New" }]} /><Notice tone="error">Invoice not found in your stores. <Link className="link" href="/sales/returns">Search again</Link></Notice></div>;
  const window = await getNumberSetting("returns.windowDays");
  const age = Math.floor((Date.now() - sale.createdAt.getTime()) / 86400000);
  return (
    <div className="space-y-4">
      <PageHeader title={`Return against ${sale.number}`} subtitle={`${formatDate(sale.createdAt, true)} · ${sale.customer?.name ?? "Walk-in"} · paid ${formatINR(sale.total)}`} crumbs={[{ label: "Sales", href: "/sales" }, { label: "Returns", href: "/sales/returns" }, { label: "New" }]} />
      {age > window && <Notice tone="warn">This invoice is {age} days old (window {window} days). {can(user, "sales.approve") ? "You can override as a manager." : "A manager must process it."}</Notice>}
      <Card>
        <ActionForm action={createReturnAction} submitLabel="Authorise return" confirm="Process this return? Stock and accounts will be updated.">
          <input type="hidden" name="saleId" value={sale.id} />
          <Table head={["Item", "Sold", "Returned", "Paid / pair", "Return qty", "Condition after inspection"]}>
            {sale.items.map((i) => (
              <tr key={i.id}>
                <td>{i.variant.product.name}<div className="text-xs text-ink-500">{i.variant.colour} · UK {i.variant.size} · {i.variant.sku}</div></td>
                <td className="num">{i.qty}</td><td className="num">{i.qtyReturned}</td><td className="num">{formatINR(Math.round(i.lineTotal / i.qty))}</td>
                <td><input className="input w-20" type="number" min={0} max={i.qty - i.qtyReturned} name={`qty_${i.id}`} defaultValue={0} disabled={i.qty === i.qtyReturned} /></td>
                <td><select className="input" name={`cond_${i.id}`}>{Object.entries(RETURN_CONDITIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
              </tr>
            ))}
          </Table>
          <div className="grid gap-3 md:grid-cols-4">
            <Field label="Reason"><select className="input" name="reason">{RETURN_REASONS.map((r) => <option key={r}>{r}</option>)}</select></Field>
            <Field label="Resolution"><select className="input" name="resolution"><option value="STORE_CREDIT">Store credit</option><option value="EXCHANGE">Exchange (credit → new bill)</option><option value="REFUND">Refund (manager)</option></select></Field>
            <Field label="Refund method"><select className="input" name="refundMethod">{Object.entries(PAYMENT_METHODS).filter(([k]) => !["STORE_CREDIT", "GIFT_CARD"].includes(k)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Notes"><input className="input" name="notes" /></Field>
          </div>
          <p className="text-xs text-ink-500">Size/colour exchanges: choose &ldquo;Exchange&rdquo;; the value becomes store credit and the POS opens with the customer selected so the new pair can be billed.</p>
        </ActionForm>
      </Card>
    </div>
  );
}
