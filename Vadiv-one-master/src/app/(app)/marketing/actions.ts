"use server";
import { db } from "@/server/db";
import { requirePermission } from "@/server/auth";
import { run, str, optStr, int, date, bool, type ActionState } from "@/server/action";
import { UserError } from "@/server/errors";
import { audit } from "@/server/audit";
import { rupeesToPaise } from "@/lib/money";
import { CAMPAIGN_TYPES, EVENT_TYPES } from "@/lib/constants";

function dates(fd: FormData) {
  const startDate = date(fd, "startDate"), end = date(fd, "endDate");
  if (!startDate || !end) throw new UserError("Start and end dates are required");
  const endDate = new Date(end.getTime() + 86400000 - 1000); // inclusive end of day
  if (endDate < startDate) throw new UserError("End date is before start date");
  return { startDate, endDate };
}

export async function saveCampaignAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("marketing.create");
    const type = str(fd, "type");
    if (!CAMPAIGN_TYPES.includes(type)) throw new UserError("Choose a campaign type");
    const c = await db.campaign.create({ data: { name: str(fd, "name"), type, description: optStr(fd, "description"), audience: optStr(fd, "audience"), channel: optStr(fd, "channel"), budget: rupeesToPaise(str(fd, "budget")), ...dates(fd), status: "DRAFT", createdById: user.id } });
    if (!c.name) throw new UserError("Name is required");
    await audit(db, user.id, "CREATE", "Campaign", c.id, `Campaign ${c.name}`);
    return "Campaign created as draft";
  }, "/marketing");
}

export async function campaignStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const c = await db.campaign.findUniqueOrThrow({ where: { id: str(fd, "id") } });
    const to = str(fd, "to");
    const allowed: Record<string, string[]> = { DRAFT: ["PENDING_APPROVAL", "CANCELLED"], PENDING_APPROVAL: ["APPROVED", "DRAFT", "CANCELLED"], APPROVED: ["COMPLETED", "CANCELLED"] };
    if (!allowed[c.status]?.includes(to)) throw new UserError(`Cannot move from ${c.status} to ${to}`);
    const user = await requirePermission(to === "APPROVED" ? "marketing.approve" : "marketing.edit");
    if (to === "APPROVED" && c.createdById === user.id && user.roleName !== "Super Admin") throw new UserError("Maker-checker: another user must approve this campaign");
    await db.campaign.update({ where: { id: c.id }, data: { status: to, ...(to === "APPROVED" ? { approvedById: user.id } : {}) } });
    await audit(db, user.id, to === "APPROVED" ? "APPROVE" : "UPDATE", "Campaign", c.id, `${c.status} → ${to}`);
    return `Campaign ${to.toLowerCase().replace("_", " ")}`;
  }, "/marketing");
}

export async function savePromotionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("marketing.create");
    const type = str(fd, "type"), scope = str(fd, "scope") || "ALL";
    if (!["PERCENT", "FIXED"].includes(type)) throw new UserError("Choose percent or fixed amount");
    const value = type === "PERCENT" ? int(fd, "value") : rupeesToPaise(str(fd, "value"));
    if (value <= 0 || (type === "PERCENT" && value > 70)) throw new UserError("Percent must be 1–70");
    const code = optStr(fd, "code")?.toUpperCase() ?? null;
    if (code && !/^[A-Z0-9]{4,15}$/.test(code)) throw new UserError("Coupon code: 4–15 letters/digits");
    if (code && (await db.promotion.findUnique({ where: { code } }))) throw new UserError("Coupon code already exists");
    const categoryId = scope === "CATEGORY" ? optStr(fd, "categoryId") : null, productId = scope === "PRODUCT" ? optStr(fd, "productId") : null;
    if (scope === "CATEGORY" && !categoryId) throw new UserError("Choose a category");
    if (scope === "PRODUCT" && !productId) throw new UserError("Choose a product");
    const locs = fd.getAll("locationIds").map(String).filter(Boolean);
    const p = await db.promotion.create({ data: { name: str(fd, "name"), code, type, value, scope, categoryId, productId, minOrder: rupeesToPaise(str(fd, "minOrder")), maxDiscount: rupeesToPaise(str(fd, "maxDiscount")), locationIds: locs.length ? locs.join(",") : null, ...dates(fd), status: bool(fd, "submit") ? "PENDING_APPROVAL" : "DRAFT", campaignId: optStr(fd, "campaignId") } });
    if (!p.name) throw new UserError("Name is required");
    await audit(db, user.id, "CREATE", "Promotion", p.id, `Promotion ${p.name} (${p.status})`);
    return "Promotion saved. It applies at the POS only after approval.";
  }, "/marketing");
}

export async function promotionStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const p = await db.promotion.findUniqueOrThrow({ where: { id: str(fd, "id") } });
    const to = str(fd, "to");
    const allowed: Record<string, string[]> = { DRAFT: ["PENDING_APPROVAL", "CANCELLED"], PENDING_APPROVAL: ["APPROVED", "DRAFT", "CANCELLED"], APPROVED: ["CANCELLED"] };
    if (!allowed[p.status]?.includes(to)) throw new UserError(`Cannot move from ${p.status} to ${to}`);
    const user = await requirePermission(to === "APPROVED" ? "marketing.approve" : "marketing.edit");
    await db.promotion.update({ where: { id: p.id }, data: { status: to } });
    await audit(db, user.id, to === "APPROVED" ? "APPROVE" : "UPDATE", "Promotion", p.id, `${p.status} → ${to}`);
    return `Promotion ${to.toLowerCase().replace("_", " ")}`;
  }, "/marketing");
}

export async function saveEventAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("marketing.create");
    const type = str(fd, "type");
    if (!EVENT_TYPES.includes(type)) throw new UserError("Choose an event type");
    const startDate = date(fd, "startDate");
    if (!startDate) throw new UserError("Start date is required");
    const endDate = date(fd, "endDate");
    const data = { title: str(fd, "title"), type, startDate, endDate, locationId: optStr(fd, "locationId"), description: optStr(fd, "description"), recurring: bool(fd, "recurring") };
    if (!data.title) throw new UserError("Title is required");
    const id = str(fd, "id");
    if (id) await db.event.update({ where: { id }, data }); else await db.event.create({ data });
    await audit(db, user.id, id ? "UPDATE" : "CREATE", "Event", id || data.title, data.title);
    return "Event saved";
  }, "/marketing");
}

export async function deleteEventAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("marketing.delete");
    const e = await db.event.delete({ where: { id: str(fd, "id") } });
    await audit(db, user.id, "DELETE", "Event", e.id, `Deleted event ${e.title}`);
    return "Event deleted";
  }, "/marketing");
}
