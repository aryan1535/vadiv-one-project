// Permission model: "<module>.<action>". A role holds a list; "*" grants everything.
// Pure module so it can be used by server code, client navigation and tests.

export const MODULES = {
  dashboard: "Dashboard",
  crm: "CRM",
  sales: "Sales & POS",
  products: "Products",
  inventory: "Inventory",
  purchasing: "Purchasing",
  manufacturing: "Manufacturing",
  franchise: "Franchise",
  locations: "Stores & Warehouses",
  hr: "HR",
  payroll: "Payroll",
  marketing: "Marketing",
  finance: "Finance",
  analytics: "Analytics",
  reports: "Reports",
  settings: "Settings",
  audit: "Audit logs",
} as const;
export type Module = keyof typeof MODULES;

export const ACTIONS = ["view", "create", "edit", "delete", "approve", "export", "print", "manage"] as const;
export type Action = (typeof ACTIONS)[number];
export type Permission = `${Module}.${Action}` | "*";

export function hasPermission(perms: readonly string[], required: string): boolean {
  if (perms.includes("*")) return true;
  if (perms.includes(required)) return true;
  const [mod] = required.split(".");
  return perms.includes(`${mod}.*`);
}

const all = (m: Module) => `${m}.*`;
const v = (...ms: Module[]) => ms.map((m) => `${m}.view`);

export type RoleDef = { name: string; description: string; scope: "ALL" | "REGION" | "LOCATION"; permissions: string[] };

export const SYSTEM_ROLES: RoleDef[] = [
  { name: "Super Admin", description: "Full system access, configuration and audit", scope: "ALL", permissions: ["*"] },
  {
    name: "Corporate Admin",
    description: "All corporate operations",
    scope: "ALL",
    permissions: [
      ...["dashboard", "crm", "sales", "products", "inventory", "purchasing", "manufacturing", "franchise", "locations", "hr", "marketing", "analytics", "reports"].map((m) => all(m as Module)),
      ...v("finance", "payroll", "audit", "settings"),
    ],
  },
  {
    name: "Finance Manager",
    description: "Finance, accounting, settlements and reports",
    scope: "ALL",
    permissions: [all("finance"), "payroll.view", "payroll.approve", ...v("dashboard", "sales", "purchasing", "franchise", "analytics", "inventory"), "purchasing.approve", all("reports"), "audit.view"],
  },
  {
    name: "Inventory Manager",
    description: "Products, stock, warehouses, purchasing and transfers",
    scope: "ALL",
    permissions: [all("products"), all("inventory"), all("purchasing"), ...v("dashboard", "locations", "manufacturing", "analytics", "franchise", "sales"), "reports.view", "reports.export"],
  },
  {
    name: "Franchise Manager",
    description: "Franchise onboarding, performance and replenishment",
    scope: "ALL",
    permissions: [all("franchise"), ...v("dashboard", "inventory", "products", "sales", "analytics", "locations", "crm"), "inventory.create", "inventory.approve", "crm.edit", "crm.create", "reports.view", "reports.export"],
  },
  {
    name: "Regional Manager",
    description: "Assigned region's stores, staff, stock and sales",
    scope: "REGION",
    permissions: [...v("dashboard", "products", "inventory", "sales", "crm", "franchise", "locations", "hr", "analytics", "reports"), "inventory.create", "inventory.approve", "hr.approve", "reports.export"],
  },
  {
    name: "Franchise Owner",
    description: "Own franchise operations",
    scope: "LOCATION",
    permissions: [...v("dashboard", "products", "franchise", "analytics", "reports", "finance"), all("sales"), all("crm"), "inventory.view", "inventory.create", "inventory.edit", "hr.view", "hr.create", "hr.edit", "hr.approve", "payroll.view", "payroll.create", "finance.create", "reports.export"],
  },
  {
    name: "Store Manager",
    description: "Store sales, stock, staff attendance, returns",
    scope: "LOCATION",
    permissions: [...v("dashboard", "products", "analytics", "reports"), all("sales"), all("crm"), "inventory.view", "inventory.create", "inventory.edit", "hr.view", "hr.edit", "hr.approve", "finance.view", "finance.create"],
  },
  {
    name: "Sales Staff",
    description: "POS billing, customer registration, basic returns",
    scope: "LOCATION",
    permissions: ["dashboard.view", "products.view", "inventory.view", "sales.view", "sales.create", "crm.view", "crm.create"],
  },
  {
    name: "Warehouse Staff",
    description: "Goods receipt, picking, dispatch, counting",
    scope: "LOCATION",
    permissions: ["dashboard.view", "products.view", "inventory.view", "inventory.create", "inventory.edit", "purchasing.view", "purchasing.edit", "locations.view"],
  },
  {
    name: "HR Manager",
    description: "Employees, attendance, leave and payroll",
    scope: "ALL",
    permissions: [all("hr"), "payroll.view", "payroll.create", "payroll.edit", "dashboard.view", "locations.view", "reports.view", "reports.export"],
  },
  {
    name: "Marketing Manager",
    description: "Segments, campaigns, promotions, loyalty",
    scope: "ALL",
    permissions: [all("marketing"), "crm.view", "crm.export", "crm.edit", ...v("dashboard", "products", "sales", "analytics"), "reports.view", "reports.export"],
  },
  {
    name: "Auditor",
    description: "Read-only access to records, reports and audit logs",
    scope: "ALL",
    permissions: [...Object.keys(MODULES).filter((m) => m !== "settings").map((m) => `${m}.view`), "reports.export"],
  },
];

/** Every permission string, for the role editor. */
export function allPermissionStrings(): string[] {
  return Object.keys(MODULES).flatMap((m) => ACTIONS.map((a) => `${m}.${a}`));
}
