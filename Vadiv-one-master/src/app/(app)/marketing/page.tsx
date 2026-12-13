import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { salesKpis, pct } from "@/server/analytics";
import { PageHeader, Card, Table, Badge, Field } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR, formatDate } from "@/lib/money";
import { CAMPAIGN_TYPES } from "@/lib/constants";
import { saveCampaignAction, campaignStatusAction, savePromotionAction, promotionStatusAction } from "./actions";

const DAY = 86400000;
type Status = { id: string; status: string };
function StatusButtons({ item, action, canApprove, canEdit }: { item: Status; action: typeof campaignStatusAction; canApprove: boolean; canEdit: boolean }) {
  const btn = (to: string, label: string, cls = "btn-secondary btn-sm") => <ActionForm key={to} action={action} inline submitLabel={label} submitClass={cls}><input type="hidden" name="id" value={item.id} /><input type="hidden" name="to" value={to} /></ActionForm>;
  const out = [];
  if (item.status === "DRAFT" && canEdit) out.push(btn("PENDING_APPROVAL", "Submit"));
  if (item.status === "PENDING_APPROVAL" && canApprove) out.push(btn("APPROVED", "Approve", "btn-primary btn-sm"));
  if (item.status === "APPROVED" && canEdit && action === campaignStatusAction) out.push(btn("COMPLETED", "Complete"));
  if (["DRAFT", "PENDING_APPROVAL", "APPROVED"].includes(item.status) && canEdit) out.push(btn("CANCELLED", "Cancel"));
  return <div className="flex flex-wrap gap-1">{out}</div>;
}

export default async function Marketing() {
  const user = await guard("marketing.view");
  const [campaigns, promos, categories, products, locations] = await Promise.all([
    db.campaign.findMany({ orderBy: { startDate: "desc" }, include: { promotions: { select: { id: true } } } }),
    db.promotion.findMany({ orderBy: { startDate: "desc" }, include: { category: true, product: true, campaign: true } }),
    db.category.findMany({ orderBy: { name: "asc" } }), db.product.findMany({ where: { status: "ACTIVE" }, orderBy: { name: "asc" } }),
    db.location.findMany({ where: { type: { in: ["COMPANY_STORE", "FRANCHISE_STORE"] } }, orderBy: { name: "asc" } }),
  ]);
  const promoStats = new Map((await db.sale.groupBy({ by: ["promotionId"], where: { promotionId: { not: null } }, _count: true, _sum: { total: true, discountTotal: true, taxTotal: true } })).map((g) => [g.promotionId!, g]));
  // Campaign impact: average daily net revenue before, during and after the campaign window.
  const now = Date.now();
  const impact = await Promise.all(campaigns.slice(0, 8).map(async (c) => {
    const len = Math.max(DAY, c.endDate.getTime() - c.startDate.getTime());
    const perDay = async (from: number, to: number) => { const t = Math.min(to, now); if (t <= from) return null; const k = await salesKpis(null, { from: new Date(from), to: new Date(t) }); return k.revenue / ((t - from) / DAY); };
    const [before, during, after] = await Promise.all([perDay(c.startDate.getTime() - len, c.startDate.getTime()), perDay(c.startDate.getTime(), c.endDate.getTime()), perDay(c.endDate.getTime(), c.endDate.getTime() + len)]);
    const promoIds = c.promotions.map((p) => p.id);
    const redeemed = promoIds.reduce((a, id) => a + (promoStats.get(id)?._count ?? 0), 0);
    return { c, before, during, after, redeemed };
  }));
  const canEdit = can(user, "marketing.edit"), canApprove = can(user, "marketing.approve");
  return (
    <div className="space-y-4">
      <PageHeader title="Campaigns & promotions" subtitle="Promotions apply at the POS only once approved. Only one promotion applies per bill (the best for the customer, or the coupon entered)." crumbs={[{ label: "Marketing" }]} />
      <Card title="Campaign impact (avg. daily net revenue, all stores)" bodyClass="p-0">
        <Table head={["Campaign", "Type", "Window", "Budget", "Before", "During", "Lift", "After", "Promo bills", "Status", ""]}>
          {impact.map(({ c, before, during, after, redeemed }) => (
            <tr key={c.id}><td>{c.name}<div className="text-[11px] text-ink-500">{c.audience ?? "All"} · {c.channel ?? "In store"}</div></td><td className="text-xs">{c.type}</td><td className="text-xs">{formatDate(c.startDate)} – {formatDate(c.endDate)}</td><td className="num">{formatINR(c.budget, { compact: true })}</td>
              <td className="num">{before === null ? "—" : formatINR(before, { compact: true })}</td><td className="num">{during === null ? "not started" : formatINR(during, { compact: true })}</td>
              <td className="num">{before && during ? pct(during / before - 1) : "—"}</td><td className="num">{after === null ? "—" : formatINR(after, { compact: true })}</td><td className="num">{redeemed}</td><td><Badge>{c.status}</Badge></td>
              <td><StatusButtons item={c} action={campaignStatusAction} canApprove={canApprove} canEdit={canEdit} /></td></tr>
          ))}
        </Table>
        <p className="px-4 py-2 text-[11px] text-ink-500">Lift compares the campaign window with the same-length window before it. It is correlation, not proof of cause (seasonality and other promotions also move sales).</p>
      </Card>
      <Card title="Promotions" bodyClass="p-0">
        <Table head={["Name", "Coupon", "Offer", "Applies to", "Min bill", "Window", "Stores", "Bills", "Discount given", "Net revenue", "Status", ""]}>
          {promos.map((p) => { const s = promoStats.get(p.id); return (
            <tr key={p.id}><td>{p.name}{p.campaign && <div className="text-[11px] text-ink-500">{p.campaign.name}</div>}</td><td className="font-mono text-xs">{p.code ?? "auto"}</td><td>{p.type === "PERCENT" ? `${p.value}%` : formatINR(p.value, { noDecimals: true })}{p.maxDiscount ? <div className="text-[11px]">max {formatINR(p.maxDiscount, { noDecimals: true })}</div> : null}</td>
              <td className="text-xs">{p.scope === "ALL" ? "Everything" : p.category?.name ?? p.product?.name}</td><td className="num">{p.minOrder ? formatINR(p.minOrder, { noDecimals: true }) : "—"}</td><td className="text-xs">{formatDate(p.startDate)} – {formatDate(p.endDate)}</td>
              <td className="text-xs">{p.locationIds ? p.locationIds.split(",").map((id) => locations.find((l) => l.id === id)?.code).join(", ") : "All"}</td>
              <td className="num">{s?._count ?? 0}</td><td className="num">{formatINR(s?._sum.discountTotal ?? 0, { compact: true })}</td><td className="num">{formatINR((s?._sum.total ?? 0) - (s?._sum.taxTotal ?? 0), { compact: true })}</td>
              <td><Badge>{p.status}</Badge>{p.status === "APPROVED" && p.endDate.getTime() < now && <div className="text-[11px] text-ink-500">ended</div>}</td><td><StatusButtons item={p} action={promotionStatusAction} canApprove={canApprove} canEdit={canEdit} /></td></tr>); })}
        </Table>
      </Card>
      {can(user, "marketing.create") && <div className="grid gap-4 xl:grid-cols-2">
        <Card title="New campaign"><ActionForm action={saveCampaignAction} submitLabel="Create draft" resetOnSuccess><div className="grid gap-3 md:grid-cols-2">
          <Field label="Name"><input className="input" name="name" required /></Field>
          <Field label="Type"><select className="input" name="type">{CAMPAIGN_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Audience segment"><select className="input" name="audience"><option value="ALL">All customers</option>{["Champions", "Loyal", "Potential", "New", "At risk", "Hibernating", "Lost"].map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Channel"><select className="input" name="channel">{["IN_STORE", "SMS", "EMAIL", "WHATSAPP", "SOCIAL"].map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Start"><input className="input" type="date" name="startDate" required /></Field><Field label="End"><input className="input" type="date" name="endDate" required /></Field>
          <Field label="Budget (₹)"><input className="input" name="budget" /></Field><Field label="Description"><input className="input" name="description" /></Field>
        </div></ActionForm><p className="mt-2 text-xs text-ink-500">SMS / email / WhatsApp sending needs provider credentials (see README). Without them, campaigns are tracked but messages are not sent.</p></Card>
        <Card title="New promotion"><ActionForm action={savePromotionAction} submitLabel="Save promotion" resetOnSuccess><div className="grid gap-3 md:grid-cols-3">
          <Field label="Name"><input className="input" name="name" required /></Field>
          <Field label="Coupon code" hint="blank = automatic"><input className="input uppercase" name="code" /></Field>
          <Field label="Campaign"><select className="input" name="campaignId"><option value="">—</option>{campaigns.filter((c) => c.status !== "CANCELLED").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Type"><select className="input" name="type"><option value="PERCENT">% off</option><option value="FIXED">₹ off bill</option></select></Field>
          <Field label="Value (% or ₹)"><input className="input" name="value" required /></Field>
          <Field label="Max discount (₹)" hint="0 = no cap"><input className="input" name="maxDiscount" /></Field>
          <Field label="Applies to"><select className="input" name="scope"><option value="ALL">All products</option><option value="CATEGORY">A category</option><option value="PRODUCT">A product</option></select></Field>
          <Field label="Category"><select className="input" name="categoryId"><option value="">—</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Product"><select className="input" name="productId"><option value="">—</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Min bill (₹)"><input className="input" name="minOrder" /></Field>
          <Field label="Start"><input className="input" type="date" name="startDate" required /></Field><Field label="End"><input className="input" type="date" name="endDate" required /></Field>
          <Field label="Stores (none = all)" className="md:col-span-2"><select className="input h-20" name="locationIds" multiple>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="submit" defaultChecked /> submit for approval</label>
        </div></ActionForm></Card>
      </div>}
    </div>
  );
}
