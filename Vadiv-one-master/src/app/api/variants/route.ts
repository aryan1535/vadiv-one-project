import { getCurrentUser, can, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";

/** Variant lookup for scanners and pickers: exact barcode/SKU first, then name search. Optional stock at a location. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !can(user, "products.view")) return Response.json({ error: "Forbidden" }, { status: 403 });
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const locationId = url.searchParams.get("location");
  if (!q) return Response.json({ items: [] });
  const exact = await db.productVariant.findMany({ where: { OR: [{ barcode: q }, { sku: q.toUpperCase() }] }, include: { product: true }, take: 1 });
  const items = exact.length ? exact : await db.productVariant.findMany({
    where: { active: true, OR: [{ sku: { contains: q.toUpperCase() } }, { product: { name: { contains: q } } }] },
    include: { product: true }, take: 15, orderBy: [{ sku: "asc" }],
  });
  let stock = new Map<string, { onHand: number; reserved: number }>();
  if (locationId) {
    const allowed = await allowedLocationIds(user);
    if (!allowed || allowed.includes(locationId)) {
      const lv = await db.stockLevel.findMany({ where: { locationId, variantId: { in: items.map((i) => i.id) } } });
      stock = new Map(lv.map((l) => [l.variantId, l]));
    }
  }
  return Response.json({
    exact: exact.length > 0,
    items: items.map((v) => ({
      id: v.id, sku: v.sku, barcode: v.barcode, name: v.product.name, colour: v.colour, size: v.size, productId: v.productId,
      price: v.sellingPrice ?? v.product.sellingPrice, mrp: v.mrp ?? v.product.mrp, cost: v.costPrice ?? v.product.costPrice,
      available: stock.has(v.id) ? stock.get(v.id)!.onHand - stock.get(v.id)!.reserved : null,
    })),
  });
}
