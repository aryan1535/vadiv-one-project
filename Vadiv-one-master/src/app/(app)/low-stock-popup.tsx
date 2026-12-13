import { db } from "@/server/db";
import { can, type CurrentUser } from "@/server/auth";
import { lowStock, latestForecastMap } from "@/server/queries";
import { getNumberSetting } from "@/server/settings";
import { LowStockPopup } from "@/components/client/LowStockPopup";

/** Shown to store-level users when SKUs at their store are at/below minimum, with a cooldown after dismissal. */
export async function LowStockPopupLoader({ user }: { user: CurrentUser }) {
  if (!user.locationId || !["COMPANY_STORE", "FRANCHISE_STORE"].includes(user.locationType ?? "") || !can(user, "inventory.create")) return null;
  const me = await db.user.findUnique({ where: { id: user.id }, select: { lowStockAckAt: true } });
  const cooldown = (await getNumberSetting("lowstock.popupCooldownHours")) * 3600000;
  if (me?.lowStockAckAt && Date.now() - me.lowStockAckAt.getTime() < cooldown) return null;
  const rows = await lowStock([user.locationId]);
  if (!rows.length) return null;
  const wh = await db.location.findFirst({ where: { type: "CENTRAL_WAREHOUSE" } });
  const whStock = wh ? await db.stockLevel.findMany({ where: { locationId: wh.id, variantId: { in: rows.map((r) => r.variantId) } } }) : [];
  const fc = await latestForecastMap(user.locationId);
  const items = rows.slice(0, 40).map((r) => {
    const f = fc.get(r.variantId);
    const w = whStock.find((s) => s.variantId === r.variantId);
    return {
      variantId: r.variantId, product: r.variant.product.name, design: r.variant.product.designName ?? "", colour: r.variant.colour, size: r.variant.size, sku: r.variant.sku,
      available: r.available, min: r.min, expected7: f ? Math.round(f.d7 * 10) / 10 : null,
      suggested: Math.max(f?.suggestedQty ?? 0, r.min - r.available + 1, r.variant.product.reorderQty > 0 ? Math.min(r.variant.product.reorderQty, Math.max(1, r.min * 2 - r.available)) : 1),
      warehouse: w ? w.onHand - w.reserved : 0,
    };
  });
  return <LowStockPopup items={items} total={rows.length} locationName={user.locationName ?? ""} />;
}
