# VADIV ONE — retail, franchise & operations platform (demo build)

One web application for Vadiv Footwear: POS & GST billing, inventory across stores and
warehouses, franchise management, purchasing, manufacturing, CRM, HR & payroll, marketing,
double-entry finance, analytics and demand forecasting.

**Built to be simple to run and maintain:** one Next.js app (UI + server in the same
codebase), one SQLite database file, no Docker, no Redis, no message queue, no separate
API server. Everything runs with Node.js on a single Windows or Linux machine.

> Status: a working, tested **demo / pilot build**. It is not certified production software.
> Read "Before going live" below.

---

## 1. Quick start (Windows or Linux)

Requirements: **Node.js 20 or newer** (https://nodejs.org). Nothing else.

```bash
npm install              # once
copy .env.example .env   # Linux/macOS: cp .env.example .env
npm run db:deploy        # creates prisma/vadiv.db from the migrations
npm run db:seed          # loads clearly-labelled demo data (~1–2 minutes)
npm run dev              # http://localhost:3000
```

For daily use on a shop server: `npm run build` once, then `npm start` (see `docs/DEPLOYMENT.md`).

### Demo accounts

All demo users share the password **`Vadiv@2026demo`** (defined in `prisma/seed.ts`).
Change or delete these accounts before real use.

| Email | Role | Sees |
|---|---|---|
| admin@vadiv.demo | Super Admin | everything |
| corporate@vadiv.demo | Corporate Admin | all operations |
| finance@vadiv.demo | Finance Manager | finance, payables, GST, payroll approval |
| inventory@vadiv.demo | Inventory Manager | stock, transfers, purchasing |
| franchise@vadiv.demo | Franchise Manager | all franchises |
| regional@vadiv.demo | Regional Manager | Western region only |
| owner.pune@vadiv.demo | Franchise Owner | Pune franchise only |
| manager.jalna@vadiv.demo | Store Manager | Jalna store only |
| cashier.jalna@vadiv.demo (also .csn, .pune, .kolhapur) | Sales Staff | POS at own store |
| warehouse@vadiv.demo | Warehouse Staff | central warehouse |
| hr@vadiv.demo | HR Manager | employees, attendance, payroll prep |
| marketing@vadiv.demo | Marketing Manager | campaigns, promotions, calendar |
| auditor@vadiv.demo | Auditor | read-only + audit log |

All demo customers, phone numbers (90000xxxxx), employees, GSTINs and bank details are fictional.
The header shows a **Demo data** badge while demo data is loaded.

---

## 2. Everyday commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server with live reload |
| `npm run build` / `npm start` | Production build / run it |
| `npm test` | Unit + integration tests (uses a separate `prisma/test.db`) |
| `npm run typecheck` | TypeScript check |
| `npm run backup` | Copies the live database to `backups/` (keeps the newest 30) |
| `npm run daily-checks` | Runs automation rules once (low stock, expiries, dues, follow-ups) |
| `npm run db:deploy` | Applies database migrations (after an upgrade) |
| `npm run db:sync-accounts` | Adds any new chart-of-accounts codes to an existing database |
| `npm run db:seed` | Loads demo data into an empty database (skips if already seeded) |
| `npm run setup:company -- "Name" email password` | First-time setup of a real (non-demo) database |

**Backups.** The whole business lives in one file: `prisma/vadiv.db`. Run `npm run backup`
daily (Task Scheduler), and copy the `backups/` folder off the machine (USB / cloud drive).
To restore: stop the app, copy a backup over `prisma/vadiv.db`, start the app.

**Daily automation.** In Windows Task Scheduler create a daily task:
Program `cmd.exe`, arguments `/c cd /d "D:\path\to\app" && npm run daily-checks`.

---

## 3. What is in the box

| Area | Highlights |
|---|---|
| POS & billing | Barcode/SKU scan, hold/resume, customer lookup & quick register with consent, split payments, coupons and automatic promotions (one per bill), manager approval above the discount limit, GST tax invoice with CGST/SGST, idempotent checkout (no double billing on retry), cash shifts |
| Returns & exchanges | Return window from settings, partial returns, sellable / quarantine / damaged buckets, refunds or store credit, exchange flow, inspections |
| Products & barcodes | Product → design → colour → size → SKU → Code 128 barcode (internal, **not GS1 GTIN**), bulk price changes, CSV import, image upload, label printing |
| Inventory | Immutable stock ledger, on-hand / reserved / damaged / quarantine, no negative stock, transfers with approval → reservation → dispatch → receipt (shortages recorded), cycle counts with scan mode, adjustments with approval, bins, low-stock popup |
| Franchise | Lifecycle (enquiry → active → suspended), onboarding, per-franchise dashboard, wholesale stock invoices, royalty invoices, dues & payments, agreement expiry alerts, franchises see only their own data |
| Purchasing | Suppliers with GSTIN check and scorecards, PO maker-checker approval, GRN with incoming QC, 3-way-matched supplier bills, payments, ageing |
| Manufacturing | Bills of materials, material requirements, production orders (materials → WIP → QC → finished goods), production suggestions from the network forecast |
| CRM | Customer 360, RFM segments, churn risk, CLV estimate, duplicate finder, anonymisation (right to erasure), interactions/complaints, franchise & B2B lead pipeline |
| HR & payroll | Employees (salary/bank restricted), attendance check-in/out with late & overtime, leave approval, payroll with LOP, OT, commission, PF/ESI/PT, maker-checker approval, payslips |
| Marketing | Campaigns with approval and before/during/after impact, promotions, event calendar (month/week), segment counts with channel consent |
| Finance | Double-entry journal for every transaction, P&L, balance sheet, trial balance, store & franchise profitability, GST summary, expenses, payables, receivables, manual journals, period lock |
| Analytics & forecast | Sales by date/category/size/colour/design/store with period comparison, weekday×hour heat table, basket pairs, inventory ageing/turnover/dead stock/size-curve, demand forecast with backtesting and forecast-vs-actual |
| Platform | RBAC with 13 roles + custom roles, location/region data scope, audit log, login history & lockout, global search, notifications, automation rules, CSV exports, print layouts, dark mode, mobile layout |

---

## 4. Integrations — not connected in this build

No external service is faked. Where one is needed, the code has a single provider
boundary (`src/server/services/channels.ts`) that reports "not configured".

| Integration | Status | To enable |
|---|---|---|
| Email (password reset, alerts) | Not configured. Reset links are printed to the server console. | Add an SMTP provider in `channels.ts` and `SMTP_*` variables in `.env` |
| SMS / WhatsApp campaigns | Not configured. Campaigns are tracked, messages not sent. | WhatsApp Business API / SMS gateway credentials |
| Card / UPI payment terminal | Not integrated. Cashier records the method and reference. | Payment gateway SDK + credentials |
| E-commerce / marketplace orders | Channel `ONLINE` exists in the data model; no connector. | Store API credentials |
| E-invoicing (IRN) / e-way bill | Not integrated. | GSP credentials |
| Two-factor authentication | Not implemented. | — |

---

## 5. Before going live (checklist)

- Have a **chartered accountant verify** GST rates/HSN (footwear slab config in Products → Categories & tax), the chart of accounts, and payroll statutory settings (Settings).
- Replace all demo users and set your real company GSTIN and address in Settings.
- Start with a fresh database (move the demo `prisma/vadiv.db` aside, run `npm run db:deploy`, then `npm run setup:company` — do **not** seed), import products via CSV and enter opening stock with adjustments.
- Serve over HTTPS and set `COOKIE_SECURE="true"`.
- Schedule `npm run backup` and `npm run daily-checks`.
- For many concurrent stores, switch to PostgreSQL (see `docs/DEPLOYMENT.md`).

## 6. Documentation

- `docs/ARCHITECTURE.md` — how the code is organised, data model (ER diagram), key rules
- `docs/WORKFLOWS.md` — business workflows A–I with diagrams and where each lives in the code
- `docs/API.md` — HTTP endpoints and server actions
- `docs/DEPLOYMENT.md` — installing on a shop server, HTTPS, PostgreSQL, upgrades, restore
