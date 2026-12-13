import { getCurrentUser, can } from "@/server/auth";
import { db } from "@/server/db";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !can(user, "crm.view")) return Response.json({ error: "Forbidden" }, { status: 403 });
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return Response.json({ items: [] });
  const items = await db.customer.findMany({ where: { deletedAt: null, OR: [{ phone: { contains: q } }, { name: { contains: q } }, { code: q.toUpperCase() }] }, take: 8, select: { id: true, name: true, phone: true, storeCredit: true, loyaltyPoints: true } });
  return Response.json({ items });
}
