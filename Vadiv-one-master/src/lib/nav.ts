// Main navigation. Each entry is shown only to users holding its permission.
export type NavItem = { label: string; href: string; icon: string; permission: string; children?: { label: string; href: string; permission?: string }[] };

export const NAV: NavItem[] = [
  { label: "Dashboard", href: "/", icon: "LayoutDashboard", permission: "dashboard.view" },
  { label: "CRM", href: "/crm", icon: "Users", permission: "crm.view", children: [
    { label: "Overview", href: "/crm" }, { label: "Customers", href: "/crm/customers" }, { label: "Lead pipeline", href: "/crm/leads" }, { label: "Support cases", href: "/crm/cases" },
  ] },
  { label: "Sales & POS", href: "/sales", icon: "ShoppingCart", permission: "sales.view", children: [
    { label: "Point of sale", href: "/pos", permission: "sales.create" }, { label: "Sales history", href: "/sales" }, { label: "Returns & exchanges", href: "/sales/returns" }, { label: "Cash shifts", href: "/sales/shifts" },
  ] },
  { label: "Products", href: "/products", icon: "Footprints", permission: "products.view", children: [
    { label: "Catalogue", href: "/products" }, { label: "Barcodes & labels", href: "/products/barcodes" }, { label: "Categories & tax", href: "/products/categories" },
  ] },
  { label: "Inventory", href: "/inventory", icon: "Boxes", permission: "inventory.view", children: [
    { label: "Stock overview", href: "/inventory" }, { label: "Transactions", href: "/inventory/transactions" }, { label: "Transfers & replenishment", href: "/inventory/transfers" }, { label: "Stock counts", href: "/inventory/counts" }, { label: "Adjust / inspect", href: "/inventory/adjust" },
  ] },
  { label: "Purchasing", href: "/purchasing", icon: "Truck", permission: "purchasing.view", children: [
    { label: "Purchase orders", href: "/purchasing" }, { label: "Suppliers", href: "/purchasing/suppliers" },
  ] },
  { label: "Manufacturing", href: "/manufacturing", icon: "Factory", permission: "manufacturing.view", children: [
    { label: "Production orders", href: "/manufacturing" }, { label: "Materials & BOM", href: "/manufacturing/materials" }, { label: "Quality", href: "/manufacturing/quality" },
  ] },
  { label: "Franchise", href: "/franchise", icon: "Store", permission: "franchise.view", children: [
    { label: "Corporate overview", href: "/franchise" }, { label: "Onboard franchise", href: "/franchise/new", permission: "franchise.create" },
  ] },
  { label: "Stores & Warehouses", href: "/locations", icon: "MapPin", permission: "locations.view" },
  { label: "HR & Payroll", href: "/hr", icon: "IdCard", permission: "hr.view", children: [
    { label: "Employees", href: "/hr" }, { label: "Attendance", href: "/hr/attendance" }, { label: "Leave", href: "/hr/leave" }, { label: "Payroll", href: "/hr/payroll", permission: "payroll.view" },
  ] },
  { label: "Marketing", href: "/marketing", icon: "Megaphone", permission: "marketing.view", children: [
    { label: "Campaigns & promotions", href: "/marketing" }, { label: "Event calendar", href: "/marketing/calendar" }, { label: "Segments", href: "/marketing/segments" },
  ] },
  { label: "Finance", href: "/finance", icon: "Landmark", permission: "finance.view", children: [
    { label: "Overview & P&L", href: "/finance" }, { label: "Expenses", href: "/finance/expenses" }, { label: "Payables", href: "/finance/payables" }, { label: "Receivables", href: "/finance/receivables" }, { label: "Journal", href: "/finance/journal" },
  ] },
  { label: "Analytics", href: "/analytics", icon: "ChartLine", permission: "analytics.view", children: [
    { label: "Sales analytics", href: "/analytics" }, { label: "Inventory analytics", href: "/analytics/inventory" }, { label: "Demand forecast", href: "/analytics/forecast" },
  ] },
  { label: "Reports", href: "/reports", icon: "FileSpreadsheet", permission: "reports.view" },
  { label: "Notifications", href: "/notifications", icon: "Bell", permission: "dashboard.view" },
  { label: "Settings", href: "/settings", icon: "Settings", permission: "settings.view", children: [
    { label: "System", href: "/settings" }, { label: "Users", href: "/settings/users" }, { label: "Roles & permissions", href: "/settings/roles" }, { label: "Automation rules", href: "/settings/automation" }, { label: "Audit log", href: "/settings/audit", permission: "audit.view" }, { label: "Login history", href: "/settings/logins" },
  ] },
];
