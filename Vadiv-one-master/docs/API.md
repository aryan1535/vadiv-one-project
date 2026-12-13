# HTTP endpoints and server actions

The UI uses **Server Actions** (functions in each module's `actions.ts`) for every change. They run
on the server, check permissions with `requirePermission()`, and validate input. Only a few plain
HTTP endpoints exist. All endpoints except `/api/health` and the jobs endpoint need a signed-in
session cookie and respect the user's role and location scope.

| Method & path | Purpose | Permission |
|---|---|---|
| `GET /api/health` | `{ ok, db }` liveness check for monitoring | none |
| `GET /api/search?q=` | Global search: products, SKUs/barcodes, customers, invoices, POs, transfers | per result type |
| `GET /api/variants?q=&location=` | SKU lookup with available stock (POS, pickers) | products.view |
| `GET /api/customers?q=` | Customer lookup by name/phone/code (POS) | crm.view |
| `GET /api/reports/{type}?from=&to=&location=` | CSV export. Types: `sales`, `sales-items`, `returns`, `inventory`, `transactions`, `customers` (`&segment=`), `purchase-orders`, `payables`, `receivables`, `expenses`, `journal`, `trial-balance`, `gst`, `payroll` (`&month=`), `attendance`, `audit` | `<module>.view` and `<module>.export` (or `reports.export`); every export is audit-logged |
| `POST /api/jobs/daily-checks` | Runs automation rules. Header `Authorization: Bearer $JOBS_TOKEN` | token (≥16 chars) |

Dates are `YYYY-MM-DD` in India time; ranges include both ends. Money in CSVs is rupees with two
decimals; in the database it is integer paise.

## Server actions by module

| Module file | Actions |
|---|---|
| `(auth)/actions.ts` | login, request password reset, reset password (logout is a form in the app shell) |
| `account/actions.ts` | change password |
| `products/actions.ts` | create/update product with variants, image upload, add variants, toggle, duplicate, bulk price %, categories, tax classes, CSV import |
| `inventory/actions.ts` | replenishment request, transfer create/approve/reject/dispatch/receive, adjust (approval above 20), inspection, min levels & bins, stock counts |
| `sales/actions.ts` | quote, checkout, quick customer, return/exchange, open/close cash shift |
| `crm/actions.ts` | save customer (duplicate phone blocked), anonymise, interactions, leads & stage moves |
| `purchasing/actions.ts` | PO create/submit/approve/cancel, GRN, supplier bill, payment, supplier |
| `franchise/actions.ts` | create/update franchise, stage change, royalty invoice, payment |
| `locations/actions.ts` | create/update location, add bins, assign bin |
| `hr/actions.ts` | employee, attendance, leave apply/decide, payroll generate/approve/pay |
| `marketing/actions.ts` | campaign & promotion create and status, events |
| `finance/actions.ts` | expense, manual journal, books lock |
| `manufacturing/actions.ts` | production order create/start/QC/complete, materials, adjustments, BOM |
| `analytics/actions.ts` | run forecast, replenishment request from forecast |
| `settings/actions.ts` | system settings, users, unlock, roles & permissions, automation rules |
| `notifications/actions.ts` | mark read |
