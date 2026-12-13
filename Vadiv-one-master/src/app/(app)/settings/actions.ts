"use server";
import { db } from "@/server/db";
import { requirePermission, hashPassword, validatePasswordStrength } from "@/server/auth";
import { run, str, optStr, int, bool, type ActionState } from "@/server/action";
import { UserError } from "@/server/errors";
import { audit } from "@/server/audit";
import { DEFAULT_SETTINGS } from "@/server/settings";
import { runRule, runDailyChecks } from "@/server/services/automation";
import { MODULES, ACTIONS, hasPermission } from "@/lib/permissions";

const EDITABLE = Object.keys(DEFAULT_SETTINGS).filter((k) => k !== "books.lockedUntil");

export async function saveSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("settings.manage");
    const changed: string[] = [];
    for (const key of EDITABLE) {
      if (!fd.has(key)) continue;
      const value = str(fd, key);
      if (/^(payroll|pos|returns|loyalty|lowstock)\./.test(key) && !["pos.allowNegativeStock"].includes(key) && (value === "" || !Number.isFinite(Number(value)) || Number(value) < 0)) throw new UserError(`${key} must be a non-negative number`);
      if (key === "pos.allowNegativeStock" && value !== "false") throw new UserError("Negative stock cannot be enabled: it would break stock integrity");
      if (key === "company.gstin" && value && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value)) throw new UserError("GSTIN format looks invalid");
      const old = await db.systemSetting.findUnique({ where: { key } });
      if ((old?.value ?? DEFAULT_SETTINGS[key]) === value) continue;
      await db.systemSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
      changed.push(`${key}: ${old?.value ?? DEFAULT_SETTINGS[key]} → ${value}`);
    }
    if (changed.length) await audit(db, user.id, "UPDATE", "SystemSetting", "settings", changed.join("; "));
    return changed.length ? `Saved ${changed.length} setting(s)` : "No changes";
  }, "/settings");
}

async function roleGuard(actor: { id: string; permissions: string[] }, roleId: string) {
  const role = await db.role.findUniqueOrThrow({ where: { id: roleId } });
  const perms = JSON.parse(role.permissions) as string[];
  if (perms.includes("*") && !actor.permissions.includes("*")) throw new UserError("Only a Super Admin can assign the Super Admin role");
  // No one may grant a permission they do not hold themselves.
  for (const p of perms) if (p !== "*" && !hasPermission(actor.permissions, p)) throw new UserError(`You cannot assign a role with ${p} that you do not hold`);
  return role;
}

export async function saveUserAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const actor = await requirePermission("settings.manage");
    const id = str(fd, "id");
    const role = await roleGuard(actor, str(fd, "roleId"));
    const email = str(fd, "email").toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new UserError("Enter a valid email");
    const locationId = optStr(fd, "locationId"), regionId = optStr(fd, "regionId");
    if (role.scope === "LOCATION" && !locationId) throw new UserError(`${role.name} is location-scoped: choose a location`);
    if (role.scope === "REGION" && !regionId) throw new UserError(`${role.name} is region-scoped: choose a region`);
    const data = { name: str(fd, "name"), email, roleId: role.id, locationId, regionId, active: bool(fd, "active") };
    if (!data.name) throw new UserError("Name is required");
    const password = str(fd, "password");
    if (id) {
      if (id === actor.id && (data.roleId !== (await db.user.findUniqueOrThrow({ where: { id } })).roleId || !data.active)) throw new UserError("You cannot change your own role or deactivate yourself");
      const target = await db.user.findUniqueOrThrow({ where: { id }, include: { role: true } });
      if (target.role.permissions.includes('"*"') && !actor.permissions.includes("*")) throw new UserError("Only a Super Admin can edit a Super Admin");
      if (password) validatePasswordStrength(password);
      await db.user.update({ where: { id }, data: { ...data, ...(password ? { passwordHash: await hashPassword(password), failedLogins: 0, lockedUntil: null } : {}) } });
      if (!data.active || password) await db.session.deleteMany({ where: { userId: id } }); // force re-login
      await audit(db, actor.id, "UPDATE", "User", id, `Updated ${email} (role ${role.name}${password ? ", password reset" : ""}${data.active ? "" : ", deactivated"})`);
      return "User saved";
    }
    validatePasswordStrength(password);
    if (await db.user.findUnique({ where: { email } })) throw new UserError("A user with this email already exists");
    const u = await db.user.create({ data: { ...data, passwordHash: await hashPassword(password) } });
    await audit(db, actor.id, "CREATE", "User", u.id, `Created user ${email} as ${role.name}`);
    return "User created. Share the initial password privately and ask them to change it under My account.";
  }, "/settings");
}

export async function unlockUserAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const actor = await requirePermission("settings.manage");
    const u = await db.user.update({ where: { id: str(fd, "id") }, data: { failedLogins: 0, lockedUntil: null } });
    await audit(db, actor.id, "UPDATE", "User", u.id, `Unlocked ${u.email}`);
    return "Account unlocked";
  }, "/settings");
}

export async function saveRoleAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const actor = await requirePermission("settings.manage");
    const id = str(fd, "id");
    const scope = str(fd, "scope");
    if (!["ALL", "REGION", "LOCATION"].includes(scope)) throw new UserError("Choose a scope");
    const perms: string[] = [];
    for (const m of Object.keys(MODULES)) for (const a of ACTIONS) if (fd.get(`p_${m}_${a}`) === "on") perms.push(`${m}.${a}`);
    for (const p of perms) if (!hasPermission(actor.permissions, p)) throw new UserError(`You cannot grant ${p}, which you do not hold`);
    // "view" is implied by any other action on a module.
    for (const m of Object.keys(MODULES)) if (perms.some((p) => p.startsWith(`${m}.`)) && !perms.includes(`${m}.view`)) perms.push(`${m}.view`);
    const data = { name: str(fd, "name"), description: optStr(fd, "description"), scope, permissions: JSON.stringify(perms.sort()) };
    if (!data.name) throw new UserError("Role name is required");
    if (id) {
      const role = await db.role.findUniqueOrThrow({ where: { id } });
      if (role.permissions.includes('"*"')) throw new UserError("The Super Admin role cannot be edited");
      const before = JSON.parse(role.permissions) as string[];
      await db.role.update({ where: { id }, data: role.isSystem ? { permissions: data.permissions, description: data.description } : data });
      await audit(db, actor.id, "UPDATE", "Role", id, `Role ${role.name}: +[${perms.filter((p) => !before.includes(p)).join(", ")}] −[${before.filter((p) => !perms.includes(p)).join(", ")}]`);
      return "Role saved. Users get the new permissions on their next page load.";
    }
    if (await db.role.findUnique({ where: { name: data.name } })) throw new UserError("A role with this name exists");
    const r = await db.role.create({ data });
    await audit(db, actor.id, "CREATE", "Role", r.id, `Created role ${r.name} with ${perms.length} permissions`);
    return "Role created";
  }, "/settings");
}

export async function automationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const actor = await requirePermission("settings.manage");
    const op = str(fd, "op");
    if (op === "RUN_ALL") { const r = await runDailyChecks(); await audit(db, actor.id, "RUN", "AutomationRule", "all", `Ran ${r.length} rules`); return r.map((x) => `${x.rule}: ${x.result}`).join(" · "); }
    const id = str(fd, "id");
    if (op === "RUN") { const r = await runRule(id); return `${r.rule}: ${r.result}`; }
    if (op === "SAVE") {
      const r = await db.automationRule.update({ where: { id }, data: { active: bool(fd, "active"), param: int(fd, "param"), action: str(fd, "action") === "DRAFT_REPLENISHMENT" ? "DRAFT_REPLENISHMENT" : "NOTIFY" } });
      await audit(db, actor.id, "UPDATE", "AutomationRule", id, `${r.name}: active=${r.active}, param=${r.param}, action=${r.action}`);
      return "Rule saved";
    }
    throw new UserError("Unknown operation");
  }, "/settings");
}
