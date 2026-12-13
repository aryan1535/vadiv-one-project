"use server";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { requirePermission, assertLocationAccess } from "@/server/auth";
import { run, str, optStr, int, date, type ActionState } from "@/server/action";
import { UserError } from "@/server/errors";
import { audit } from "@/server/audit";
import { rupeesToPaise } from "@/lib/money";
import { LOCATION_TYPES } from "@/lib/constants";

function data(fd: FormData) {
  const type = str(fd, "type");
  if (!(type in LOCATION_TYPES)) throw new UserError("Choose a location type");
  return {
    name: str(fd, "name"), type, address: optStr(fd, "address"), city: optStr(fd, "city"), state: optStr(fd, "state"), pincode: optStr(fd, "pincode"),
    phone: optStr(fd, "phone"), email: optStr(fd, "email"), managerName: optStr(fd, "managerName"), capacity: int(fd, "capacity") || null,
    status: str(fd, "status") || "ACTIVE", openingDate: date(fd, "openingDate"), hours: optStr(fd, "hours"), monthlyTarget: rupeesToPaise(str(fd, "monthlyTarget")), regionId: optStr(fd, "regionId"),
  };
}

export async function saveLocationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let newId = "";
  const r = await run(async () => {
    const id = str(fd, "id");
    if (id) {
      const user = await requirePermission("locations.edit");
      await assertLocationAccess(user, id);
      const d = data(fd);
      if (!d.name) throw new UserError("Name is required");
      await db.location.update({ where: { id }, data: d });
      await audit(db, user.id, "UPDATE", "Location", id, `Updated ${d.name}`);
      return "Saved";
    }
    const user = await requirePermission("locations.create");
    const code = str(fd, "code").toUpperCase();
    if (!/^[A-Z0-9]{2,5}$/.test(code)) throw new UserError("Code must be 2–5 letters/digits (used in invoice numbers)");
    const d = data(fd);
    if (d.type === "FRANCHISE_STORE") throw new UserError("Franchise outlets are created by activating a franchise");
    const loc = await db.location.create({ data: { ...d, code } });
    await audit(db, user.id, "CREATE", "Location", loc.id, `Created ${loc.name}`);
    newId = loc.id;
  }, "/locations");
  if (r?.ok && newId) redirect(`/locations/${newId}`);
  return r;
}

export async function addBinsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("locations.edit");
    const locationId = str(fd, "locationId");
    await assertLocationAccess(user, locationId);
    const zone = str(fd, "zone").toUpperCase(), racks = int(fd, "racks", 1), shelves = int(fd, "shelves", 1), capacity = int(fd, "capacity", 100);
    if (!/^[A-Z]{1,3}$/.test(zone)) throw new UserError("Zone must be 1–3 letters");
    if (racks < 1 || shelves < 1 || racks * shelves > 200) throw new UserError("Between 1 and 200 bins at a time");
    let made = 0;
    for (let r = 1; r <= racks; r++) for (let s = 1; s <= shelves; s++) {
      const code = `${zone}-${String(r).padStart(2, "0")}-${String(s).padStart(2, "0")}`;
      const exists = await db.bin.findUnique({ where: { locationId_code: { locationId, code } } });
      if (!exists) { await db.bin.create({ data: { locationId, code, zone, rack: String(r), shelf: String(s), capacity } }); made++; }
    }
    await audit(db, user.id, "CREATE", "Bin", locationId, `Added ${made} bins in zone ${zone}`);
    return `Added ${made} bins`;
  }, "/locations");
}

export async function assignBinAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("inventory.edit");
    const sl = await db.stockLevel.findUniqueOrThrow({ where: { id: str(fd, "stockLevelId") } });
    await assertLocationAccess(user, sl.locationId);
    const binId = optStr(fd, "binId");
    if (binId) { const b = await db.bin.findUnique({ where: { id: binId } }); if (!b || b.locationId !== sl.locationId) throw new UserError("Bin belongs to another location"); }
    await db.stockLevel.update({ where: { id: sl.id }, data: { binId } });
    return "Bin updated";
  }, "/locations");
}
