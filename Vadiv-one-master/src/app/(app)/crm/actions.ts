"use server";
import { redirect } from "next/navigation";
import { db, inTx } from "@/server/db";
import { requirePermission } from "@/server/auth";
import { run, str, optStr, bool, date, type ActionState } from "@/server/action";
import { UserError } from "@/server/errors";
import { audit } from "@/server/audit";
import { rupeesToPaise } from "@/lib/money";
import { LEAD_STAGES } from "@/lib/constants";

function customerData(fd: FormData) {
  const phone = str(fd, "phone").replace(/\D/g, "");
  if (phone && !/^[6-9]\d{9}$/.test(phone)) throw new UserError("Enter a valid 10-digit Indian mobile number");
  const email = optStr(fd, "email");
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new UserError("Invalid email");
  const pin = optStr(fd, "pincode");
  if (pin && !/^\d{6}$/.test(pin)) throw new UserError("PIN code must be 6 digits");
  return {
    name: str(fd, "name"), phone: phone || null, email, address: optStr(fd, "address"), city: optStr(fd, "city"), state: optStr(fd, "state"), pincode: pin,
    birthday: date(fd, "birthday"), anniversary: date(fd, "anniversary"), preferredLocationId: optStr(fd, "preferredLocationId"), preferredCategory: optStr(fd, "preferredCategory"),
    preferredSize: optStr(fd, "preferredSize"), source: optStr(fd, "source"), tags: optStr(fd, "tags"), status: str(fd, "status") || "ACTIVE",
    consentSms: bool(fd, "consentSms"), consentEmail: bool(fd, "consentEmail"), consentWhatsapp: bool(fd, "consentWhatsapp"),
  };
}

export async function saveCustomerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = str(fd, "id");
  const r = await run(async () => {
    const user = await requirePermission(id ? "crm.edit" : "crm.create");
    const data = customerData(fd);
    if (data.name.length < 2) throw new UserError("Name is required");
    if (data.phone) {
      const dup = await db.customer.findUnique({ where: { phone: data.phone } });
      if (dup && dup.id !== id) throw new UserError(`Duplicate: ${dup.name} (${dup.code}) already uses this phone`);
    }
    if (id) {
      await db.customer.update({ where: { id }, data });
      await audit(db, user.id, "UPDATE", "Customer", id, `Updated customer ${data.name}`);
    } else {
      const c = await inTx(async (tx) => {
        const n = await tx.counter.upsert({ where: { key: "CUSTOMER" }, create: { key: "CUSTOMER", value: (await tx.customer.count()) + 1 }, update: { value: { increment: 1 } } });
        return tx.customer.create({ data: { ...data, code: `CUS-${String(n.value).padStart(5, "0")}` } });
      });
      id = c.id;
      await audit(db, user.id, "CREATE", "Customer", id, `Created customer ${data.name}`);
    }
  }, "/crm");
  if (r?.ok && !str(fd, "id")) redirect(`/crm/customers/${id}`);
  return r;
}

/** Soft delete + anonymise personal data (data-minimisation request). Sales history is kept. */
export async function anonymiseCustomerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("crm.delete");
    const id = str(fd, "id");
    await db.customer.update({ where: { id }, data: { name: "Deleted customer", phone: null, email: null, address: null, birthday: null, anniversary: null, consentSms: false, consentEmail: false, consentWhatsapp: false, status: "DELETED", deletedAt: new Date() } });
    await audit(db, user.id, "DELETE", "Customer", id, "Customer personal data erased on request");
    return "Customer personal data erased";
  }, "/crm");
}

export async function addInteractionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("crm.create");
    const rating = str(fd, "rating");
    await db.customerInteraction.create({ data: { customerId: str(fd, "customerId"), type: str(fd, "type"), subject: str(fd, "subject"), body: optStr(fd, "body"), dueDate: date(fd, "dueDate"), rating: rating ? Number(rating) : null, saleId: optStr(fd, "saleId"), status: ["NOTE", "FEEDBACK"].includes(str(fd, "type")) ? "CLOSED" : "OPEN", userId: user.id } });
    return "Saved";
  }, "/crm");
}

export async function closeInteractionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("crm.edit");
    await db.customerInteraction.update({ where: { id: str(fd, "id") }, data: { status: "CLOSED", body: optStr(fd, "resolution") ?? undefined } });
    await audit(db, user.id, "UPDATE", "CustomerInteraction", str(fd, "id"), "Closed case");
    return "Closed";
  }, "/crm");
}

export async function saveLeadAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("crm.create");
    const n = await db.lead.count();
    await db.lead.create({ data: { number: `LEAD-${String(n + 1).padStart(4, "0")}`, name: str(fd, "name"), company: optStr(fd, "company"), phone: optStr(fd, "phone"), email: optStr(fd, "email"), city: optStr(fd, "city"), source: str(fd, "source"), type: str(fd, "type"), requirement: optStr(fd, "requirement"), expectedValue: rupeesToPaise(str(fd, "expectedValue")), assignedToId: optStr(fd, "assignedToId") ?? user.id, nextFollowUp: date(fd, "nextFollowUp") } });
    await audit(db, user.id, "CREATE", "Lead", null, `New lead ${str(fd, "name")}`);
    return "Lead created";
  }, "/crm/leads");
}

export async function moveLeadAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("crm.edit");
    const lead = await db.lead.findUniqueOrThrow({ where: { id: str(fd, "id") } });
    const stage = str(fd, "stage");
    if (!(stage in LEAD_STAGES)) throw new UserError("Unknown stage");
    if (stage === "LOST" && !str(fd, "note")) throw new UserError("Give a reason when marking a lead lost");
    let convertedRef = lead.convertedRef;
    await inTx(async (tx) => {
      if (stage === "CONVERTED" && lead.type === "FRANCHISE" && !lead.convertedRef) {
        const f = await tx.franchise.create({ data: { code: `FR-${lead.number.slice(-4)}`, name: lead.company ?? `${lead.name} franchise`, ownerName: lead.name, phone: lead.phone, email: lead.email, city: lead.city, stage: "APPLICATION", notes: `Converted from ${lead.number}` } });
        convertedRef = `Franchise:${f.id}`;
      }
      await tx.lead.update({ where: { id: lead.id }, data: { stage, convertedRef, nextFollowUp: date(fd, "nextFollowUp") ?? lead.nextFollowUp, lostReason: stage === "LOST" ? str(fd, "note") : lead.lostReason } });
      await tx.leadActivity.create({ data: { leadId: lead.id, fromStage: lead.stage, toStage: stage, note: str(fd, "note") || `Moved to ${LEAD_STAGES[stage as keyof typeof LEAD_STAGES]}`, userId: user.id } });
    });
    await audit(db, user.id, "UPDATE", "Lead", lead.id, `${lead.number}: ${lead.stage} → ${stage}`);
    return convertedRef && !lead.convertedRef ? "Converted — franchise application created" : "Lead updated";
  }, "/crm/leads");
}
