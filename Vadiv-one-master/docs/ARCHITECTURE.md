# Architecture

## Principles

1. **One app, one database file.** Next.js (App Router) renders pages on the server and handles
   form submissions with Server Actions. There is no separate API server, cache server or queue.
2. **Plain code over frameworks.** Business rules are ordinary TypeScript functions in
   `src/server/services` and `src/lib`; pages only read data and call those functions.
3. **The database is the source of truth.** Stock, money and documents change only inside a
   database transaction, together with their ledger and audit rows.

## Folder map

```
prisma/
  schema.prisma          data model (one file, commented)
  migrations/            SQL migrations (apply with npm run db:deploy)
  seed.ts                demo data generator (deterministic, clearly labelled)
src/
  middleware.ts          cheap "is there a session cookie" gate
  lib/                   PURE functions, no database (unit tested)
    money.ts             paise, GST-inclusive tax, IST dates, financial year
    pricing.ts           cart pricing: promotions, discounts, GST slabs, split payments
    forecast.ts          forecasting methods, backtesting, reorder maths
    payroll.ts           payslip calculation
    rfm.ts               RFM segments, churn risk, CLV
    sku.ts               SKU and barcode conventions
    permissions.ts       modules, actions, system roles
    constants.ts         allowed values for status/type columns, account codes
  server/                server-only code
    db.ts                Prisma client + inTx() transaction helper
    auth.ts              login, sessions, lockout, guard()/requirePermission(), location scope
    action.ts            run() wrapper for server actions (errors → friendly messages)
    audit.ts, numbering.ts (gap-free document numbers), settings.ts, errors.ts, csv.ts
    analytics.ts, crm.ts, franchise.ts, queries.ts   read-side helpers for pages
    services/            WRITE-side business logic, each function takes a transaction `tx`
      inventory.ts       moveStock() — the only way stock changes
      ledger.ts          postJournal() — the only way money is booked
      sales.ts returns.ts transfers.ts purchasing.ts manufacturing.ts hr.ts finance.ts
      forecasting.ts automation.ts notifications.ts channels.ts
  components/            UI building blocks (ui.tsx) and client components (POS, charts…)
  app/
    (auth)/              login, forgot/reset password
    (app)/<module>/      one folder per module: page.tsx files + actions.ts (server actions)
    api/                 small JSON/CSV endpoints (search, reports, jobs, health)
tests/
  unit/                  pure function tests
  integration/           workflow tests against prisma/test.db
scripts/                 backup, daily-checks, sync-accounts
```

**Adding a feature** usually means: a field in `schema.prisma` → `npx prisma migrate dev --name x`
→ a function in `services/` → an action in the module's `actions.ts` → a form on its page.

## Key rules (and where they are enforced)

| Rule | Where |
|---|---|
| Permissions checked on the server for every page and action | `guard()` in pages, `requirePermission()` in actions, both in `server/auth.ts` |
| Store/franchise users see only their locations | `allowedLocationIds()` / `assertLocationAccess()` in `server/auth.ts` |
| No negative stock, no overselling under concurrency | guarded `UPDATE … WHERE onHand - reserved >= qty` in `moveStock()` |
| Every stock change is an immutable ledger row | `InventoryTransaction`, written only by `moveStock()` |
| Every financial event posts a balanced journal | `postJournal()` → `assertBalanced()`; books lock date |
| No double billing on retry | `Sale.idempotencyKey` unique + check in `createSaleTx()` |
| Money is never a float | integer **paise** everywhere; `rupeesToPaise()` parses input |
| Maker-checker | PO approval, payroll approval, campaign approval, stock adjustments > 20 pairs |
| History is never hard-deleted | sales, stock, journals, payroll have no delete actions; customers are anonymised |
| Card numbers are never stored | POS rejects card-number-like references; only method + last digits/UTR |
| Salary and bank details | visible/editable only with `payroll.view` / `payroll.edit` |
| Formula injection in CSV exports | `toCsv()` prefixes dangerous cells |

## Books and franchises

Vadiv's **corporate books** are journal entries with no location or a company location.
Each **franchise** has its own books (entries tagged with the franchise location): its stock is
valued at the wholesale price it paid Vadiv. A stock dispatch to a franchise posts on both sides:
Vadiv sells (Dr franchise receivable / Cr franchise sales, GST) and the franchise buys
(Dr inventory / Cr payable to Vadiv). Royalty invoices work the same way.

## Data model (main entities)

```mermaid
erDiagram
  Region ||--o{ Location : groups
  Location ||--o{ Bin : has
  Location ||--o{ StockLevel : holds
  Location ||--o| Franchise : "franchise outlet"
  Franchise ||--o{ FranchiseInvoice : billed
  FranchiseInvoice ||--o{ FranchisePayment : paid
  Category ||--o{ Product : contains
  TaxClass ||--o{ Product : taxes
  Product ||--o{ ProductVariant : "colour x size"
  Product ||--o{ BomItem : "bill of materials"
  RawMaterial ||--o{ BomItem : used
  ProductVariant ||--o{ StockLevel : stocked
  ProductVariant ||--o{ InventoryTransaction : ledger
  Location ||--o{ InventoryTransaction : ledger
  StockTransfer ||--o{ StockTransferItem : lines
  Supplier ||--o{ PurchaseOrder : supplies
  PurchaseOrder ||--o{ PurchaseOrderItem : lines
  PurchaseOrder ||--o{ GoodsReceipt : received
  PurchaseOrder ||--o{ SupplierBill : billed
  Customer ||--o{ Sale : buys
  Location ||--o{ Sale : sells
  Sale ||--o{ SaleItem : lines
  Sale ||--o{ Payment : paid
  Sale ||--o{ Return : returned
  Return ||--o{ ReturnItem : lines
  Promotion ||--o{ Sale : applied
  Campaign ||--o{ Promotion : includes
  Employee ||--o{ Attendance : marks
  Employee ||--o{ LeaveRequest : requests
  PayrollRun ||--o{ Payslip : contains
  Employee ||--o{ Payslip : paid
  ProductionOrder ||--o{ ProductionOrderItem : sizes
  ProductionOrder ||--o{ QualityInspection : checked
  JournalEntry ||--o{ JournalLine : lines
  Account ||--o{ JournalLine : posted
  ForecastRun ||--o{ ForecastItem : rows
  Role ||--o{ User : grants
  User ||--o{ Session : signs_in
  User ||--o{ AuditLog : acts
```

Full field list with comments: `prisma/schema.prisma`.

## Forecasting method (`src/lib/forecast.ts`, `src/server/services/forecasting.ts`)

For each SKU × store: rebuild daily sales from the stock ledger for the last 112 days; mark a
day as **censored** when it opened with zero stock and nothing sold (lost sales are not treated as
zero demand). Backtest four baselines — 28-day average, 14-day weighted average, exponential
smoothing (α 0.2), weekday-seasonal — over three rolling 14-day folds and keep the method with the
lowest MAE (WAPE and bias are stored too). Fewer than 42 observed days or 5 sales ⇒ **provisional**.
Suggested replenishment = demand over lead time (4 days) + review period (7 days) + safety stock
(z = 1.65 × σ × √lead time) − available − inbound. A NETWORK_SUM row per SKU at the central
warehouse drives production and purchasing suggestions. Model version: `vadiv-baseline-1.0`.
The forecast page compares an older run's 7-day forecast with what actually sold.

## Why SQLite, and when to change

SQLite handles one shop server with several POS terminals comfortably; writes are serialised,
which also makes stock updates naturally safe. If you grow to many stores writing at the same
time or need several app servers, switch the Prisma provider to PostgreSQL (`docs/DEPLOYMENT.md`).
Raw SQL in the code uses quoted identifiers that work on both.
