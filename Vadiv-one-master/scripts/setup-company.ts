// First-time setup for a REAL (non-demo) database: company, system roles, chart of accounts,
// a default footwear tax class, the head-office location and the first Super Admin.
// Usage (after npm run db:deploy on an empty database):
//   npx tsx scripts/setup-company.ts "Admin Name" admin@yourcompany.in "a-strong-password1"
import bcrypt from "bcryptjs";
import { db } from "../src/server/db";
import { SYSTEM_ROLES } from "../src/lib/permissions";
import { CHART_OF_ACCOUNTS } from "../src/server/services/ledger";

(async () => {
  const [name, email, password] = process.argv.slice(2);
  if (!name || !email || !password) { console.error('Usage: npx tsx scripts/setup-company.ts "Name" email password'); process.exit(1); }
  if (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) { console.error("Password: at least 10 characters with letters and digits"); process.exit(1); }
  if (await db.user.count()) { console.error("This database already has users; setup is only for an empty database."); process.exit(1); }
  await db.organization.create({ data: { name: "Vadiv Footwear" } });
  for (const a of CHART_OF_ACCOUNTS) await db.account.upsert({ where: { code: a.code }, create: a, update: {} });
  const roles: Record<string, string> = {};
  for (const r of SYSTEM_ROLES) roles[r.name] = (await db.role.upsert({ where: { name: r.name }, create: { name: r.name, description: r.description, scope: r.scope, permissions: JSON.stringify(r.permissions), isSystem: true }, update: {} })).id;
  await db.taxClass.upsert({ where: { name: "Footwear (price slab)" }, create: { name: "Footwear (price slab)", hsnCode: "6403", rateLow: 5, rateHigh: 18, threshold: 250000, note: "Verify current GST rates and threshold with your CA before use" }, update: {} });
  const hq = await db.location.create({ data: { code: "HQ", name: "Head Office", type: "CORPORATE_OFFICE" } });
  await db.user.create({ data: { name, email: email.toLowerCase(), passwordHash: await bcrypt.hash(password, 12), roleId: roles["Super Admin"], locationId: hq.id } });
  console.log(`Setup complete. Sign in as ${email}, then add locations, categories, products and users.`);
  await db.$disconnect();
})();
