import { getCurrentUser, allowedLocationIds, can } from "@/server/auth";
import { db } from "@/server/db";

/** Permission-aware global search. Exact barcode/SKU matches come first. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return Response.json({ results: [] });
  const ids = await allowedLocationIds(user);
  const results: { type: string; label: string; sub?: string; href: string }[] = [];
  const like = { contains: q };
  if (can(user, "products.view")) {
    const exact = await db.productVariant.findFirst({ where: { OR: [{ barcode: q }, { sku: q.toUpperCase() }] }, include: { product: true } });
    if (exact) results.push({ type: "Barcode", label: exact.sku, sub: `${exact.product.name} · ${exact.colour} · UK ${exact.size}`, href: `/products/${exact.productId}` });
    const products = await db.product.findMany({ where: { OR: [{ name: like }, { code: like }, { modelNumber: like }] }, take: 5 });
    products.forEach((p) => results.push({ type: "Product", label: p.name, sub: p.modelNumber ?? undefined, href: `/products/${p.id}` }));
    const skus = await db.productVariant.findMany({ where: { sku: { contains: q.toUpperCase() } }, include: { product: true }, take: 5 });
    skus.filter((s) => s.id !== exact?.id).forEach((s) => results.push({ type: "SKU", label: s.sku, sub: s.product.name, href: `/products/${s.productId}` }));
  }
  if (can(user, "crm.view")) {
    const cs = await db.customer.findMany({ where: { deletedAt: null, OR: [{ name: like }, { phone: like }, { code: like }] }, take: 5 });
    cs.forEach((c) => results.push({ type: "Customer", label: c.name, sub: c.phone ?? c.code, href: `/crm/customers/${c.id}` }));
    if (can(user, "franchise.view") || can(user, "crm.edit")) {
      const leads = await db.lead.findMany({ where: { OR: [{ name: like }, { company: like }, { number: like }] }, take: 3 });
      leads.forEach((l) => results.push({ type: "Lead", label: l.name, sub: l.company ?? l.number, href: `/crm/leads?open=${l.id}` }));
    }
  }
  if (can(user, "sales.view")) {
    const sales = await db.sale.findMany({ where: { number: like, ...(ids ? { locationId: { in: ids } } : {}) }, take: 5 });
    sales.forEach((s) => results.push({ type: "Invoice", label: s.number, href: `/sales/${s.id}` }));
  }
  if (can(user, "franchise.view")) (await db.franchise.findMany({ where: { OR: [{ name: like }, { code: like }, { city: like }] }, take: 3 })).forEach((f) => results.push({ type: "Franchise", label: f.name, sub: f.city ?? undefined, href: `/franchise/${f.id}` }));
  if (can(user, "locations.view")) (await db.location.findMany({ where: { OR: [{ name: like }, { code: like }], ...(ids ? { id: { in: ids } } : {}) }, take: 3 })).forEach((l) => results.push({ type: "Location", label: l.name, sub: l.code, href: `/locations/${l.id}` }));
  if (can(user, "hr.view")) (await db.employee.findMany({ where: { OR: [{ name: like }, { code: like }], ...(ids ? { locationId: { in: ids } } : {}) }, take: 3 })).forEach((e) => results.push({ type: "Employee", label: e.name, sub: e.designation, href: `/hr/employees/${e.id}` }));
  if (can(user, "purchasing.view")) {
    (await db.supplier.findMany({ where: { OR: [{ name: like }, { code: like }] }, take: 3 })).forEach((s) => results.push({ type: "Supplier", label: s.name, href: `/purchasing/suppliers` }));
    (await db.purchaseOrder.findMany({ where: { number: like }, take: 3 })).forEach((p) => results.push({ type: "PO", label: p.number, href: `/purchasing/orders/${p.id}` }));
  }
  if (can(user, "inventory.view")) (await db.stockTransfer.findMany({ where: { number: like, ...(ids ? { OR: [{ toLocationId: { in: ids } }, { fromLocationId: { in: ids } }] } : {}) }, take: 3 })).forEach((t) => results.push({ type: "Transfer", label: t.number, href: `/inventory/transfers/${t.id}` }));
  return Response.json({ results: results.slice(0, 20) });
}
