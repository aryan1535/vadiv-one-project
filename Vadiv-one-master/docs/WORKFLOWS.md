# Business workflows

Each workflow is covered by code in `src/server/services` and, where noted, by an automated
test in `tests/integration/workflows.test.ts`.

## A. Store sale (POS) — tested

```mermaid
flowchart LR
  S[Scan barcode / search] --> C[Cart: price, promotion, GST slab]
  C --> D{Discount above limit?}
  D -- yes --> M[Manager email + password approval]
  D -- no --> P[Split payment]
  M --> P
  P --> T[(One transaction)]
  T --> I[Invoice number INV/STORE/FY/n]
  T --> K[Stock − qty via moveStock]
  T --> J[Journal: Dr cash/UPI · Cr sales · Cr GST · Dr COGS · Cr inventory]
  T --> L[Loyalty points, low-stock alert]
```
`src/components/client/POS.tsx` → `sales/actions.ts:checkoutAction` → `services/sales.ts:createSaleTx`.
Retrying the same checkout (same idempotency key) returns the first invoice.

## B. Store / franchise replenishment — tested

```mermaid
flowchart LR
  R[Request: low-stock popup, forecast page, automation or manual] --> A[Approve: reserves stock at warehouse]
  A --> D[Dispatch: picking list, stock out, franchise invoice at wholesale]
  D --> V[Receive: counts entered, stock in, shortages recorded + notified]
```
`services/transfers.ts`. Rejections release nothing (no reservation yet); approval can reduce quantities.

## C. Franchise onboarding

Lead pipeline (CRM) → convert → Franchise `APPLICATION` → VERIFICATION → APPROVED → AGREEMENT →
SETUP → **ACTIVE** (creates the franchise store location) → optionally SUSPENDED/TERMINATED.
`franchise/actions.ts`. Royalty invoices: Franchise dashboard → "Raise royalty invoice" (once per month).

## D. Manufacturing

Suggestion (network forecast) → planned order (sizes) → **Start** (checks BOM, issues materials:
Dr WIP / Cr raw materials) → **QC** → **Complete** (passed pairs into warehouse stock at standard
cost; difference to WIP goes to production variance). `services/manufacturing.ts`.

## E. Stock count

Create count (all SKUs or a category) → scan or type counted quantities → post: differences become
cycle-count adjustments against the live balance at posting time, with journal to inventory loss.

## F. Returns & exchanges — tested

Find invoice → choose lines and quantities (never more than sold minus already returned) → condition
(sellable → stock, quarantine → inspect later, damaged) → refund (cash needs approval permission) or
store credit or exchange (opens POS with the customer). Window from Settings; override needs `sales.approve`.

## G. Purchasing — tested

Draft PO → submit → approve (different user) → GRN with incoming QC (accepted = received − rejected;
Dr inventory / Cr goods-received-not-invoiced) → supplier bill matched to PO and GRN (Dr GRNI + GST
input / Cr payables) → payment.

## H. Payroll — tested

Attendance and leave through the month → Generate (after month end) → Approve by a different user
(Dr salary expense / Cr salary payable + statutory payable) → Mark paid (Dr salary payable / Cr bank)
→ payslips.

## I. Automation & alerts

`services/automation.ts` rules: low stock (notify + optional draft replenishment, never auto-approved),
agreement expiry, overdue POs, monthly target reached, overdue lead/customer follow-ups, overdue
franchise dues. Run from Settings → Automation, `npm run daily-checks`, or the jobs endpoint.
