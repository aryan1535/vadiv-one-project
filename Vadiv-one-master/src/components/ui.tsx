import Link from "next/link";
import clsx from "clsx";
import type { ReactNode } from "react";

export const cx = clsx;

export function PageHeader({ title, subtitle, actions, crumbs }: { title: string; subtitle?: ReactNode; actions?: ReactNode; crumbs?: { label: string; href?: string }[] }) {
  return (
    <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div>
        {crumbs && (
          <nav className="mb-1 flex flex-wrap items-center gap-1 text-xs text-ink-500 dark:text-stone-400" aria-label="Breadcrumb">
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1">
                {i > 0 && <span>/</span>}
                {c.href ? <Link href={c.href} className="hover:underline">{c.label}</Link> : <span>{c.label}</span>}
              </span>
            ))}
          </nav>
        )}
        <h1 className="text-2xl font-semibold">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-500 dark:text-stone-400">{subtitle}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className, bodyClass }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={cx("card", className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-2 border-b border-stone-100 px-4 py-3 dark:border-stone-800">
          <h2 className="text-sm font-semibold">{title}</h2>
          {actions}
        </header>
      )}
      <div className={cx(bodyClass ?? "p-4")}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tone = "default", href }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "default" | "good" | "warn" | "bad"; href?: string }) {
  const body = (
    <div className="card h-full p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-ink-500 dark:text-stone-400">{label}</div>
      <div className={cx("mt-1 text-2xl font-semibold tabular-nums", { "text-brand-700 dark:text-brand-300": tone === "good", "text-amber-700 dark:text-amber-400": tone === "warn", "text-red-700 dark:text-red-400": tone === "bad" })}>{value}</div>
      {hint && <div className="mt-1 text-xs text-ink-500 dark:text-stone-400">{hint}</div>}
    </div>
  );
  return href ? <Link href={href} className="block transition hover:-translate-y-0.5">{body}</Link> : body;
}

const BADGE_TONES: Record<string, string> = {
  green: "bg-brand-50 text-brand-800 ring-brand-200 dark:bg-brand-900/40 dark:text-brand-200 dark:ring-brand-800",
  amber: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-900/30 dark:text-amber-200 dark:ring-amber-800",
  red: "bg-red-50 text-red-800 ring-red-200 dark:bg-red-900/30 dark:text-red-200 dark:ring-red-800",
  blue: "bg-sky-50 text-sky-800 ring-sky-200 dark:bg-sky-900/30 dark:text-sky-200 dark:ring-sky-800",
  gray: "bg-stone-100 text-stone-700 ring-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:ring-stone-700",
  tan: "bg-tan-50 text-tan-700 ring-tan-300 dark:bg-tan-700/20 dark:text-tan-300 dark:ring-tan-700",
};
const STATUS_TONE: Record<string, string> = {
  ACTIVE: "green", COMPLETED: "green", APPROVED: "green", RECEIVED: "green", PAID: "green", POSTED: "green", CONVERTED: "green", PRESENT: "green", CLOSED: "gray",
  PENDING: "amber", PENDING_APPROVAL: "amber", REQUESTED: "amber", OPEN: "amber", PARTIAL: "amber", PARTIALLY_RECEIVED: "amber", PARTIALLY_RETURNED: "amber", IN_PROGRESS: "blue", QC: "blue", DISPATCHED: "blue", PLANNED: "blue", DRAFT: "gray", MEDIUM: "amber", WARNING: "amber", HALF_DAY: "amber", LEAVE: "blue",
  REJECTED: "red", CANCELLED: "red", TERMINATED: "red", SUSPENDED: "red", LOST: "red", RETURNED: "red", HIGH: "red", CRITICAL: "red", ABSENT: "red", DISCONTINUED: "red", ARCHIVED: "gray", INACTIVE: "gray", LOW: "green", INFO: "blue",
};
export function Badge({ children, tone }: { children: ReactNode; tone?: keyof typeof BADGE_TONES }) {
  const t = tone ?? (typeof children === "string" ? (STATUS_TONE[children] as keyof typeof BADGE_TONES) : undefined) ?? "gray";
  return <span className={cx("inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset", BADGE_TONES[t])}>{typeof children === "string" ? children.replace(/_/g, " ") : children}</span>;
}

export function Empty({ title, hint, action }: { title: string; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
      <div className="text-sm font-medium">{title}</div>
      {hint && <div className="max-w-md text-xs text-ink-500 dark:text-stone-400">{hint}</div>}
      {action}
    </div>
  );
}

export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: string; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-ink-500 dark:text-stone-400">{hint}</span>}
    </label>
  );
}

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: ReactNode }) {
  const hasRows = Array.isArray(children) ? children.flat().filter(Boolean).length > 0 : !!children;
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
      {!hasRows && (empty ?? <Empty title="No records found" hint="Try changing the filters." />)}
    </div>
  );
}

/** GET filter bar: plain HTML form, so filters live in the URL and pages stay server-rendered. */
export function Filters({ children, action }: { children: ReactNode; action?: string }) {
  return (
    <form method="get" action={action} className="no-print mb-4 flex flex-wrap items-end gap-2">
      {children}
      <button className="btn-secondary" type="submit">Apply</button>
    </form>
  );
}

export function Pager({ page, pageSize, total, params }: { page: number; pageSize: number; total: number; params: Record<string, string | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => "?" + new URLSearchParams({ ...Object.fromEntries(Object.entries(params).filter(([, v]) => v)) as Record<string, string>, page: String(p) }).toString();
  return (
    <div className="no-print flex items-center justify-between border-t border-stone-100 px-4 py-3 text-xs text-ink-500 dark:border-stone-800">
      <span>{total.toLocaleString("en-IN")} records · page {page} of {pages}</span>
      <div className="flex gap-2">
        {page > 1 && <Link className="btn-secondary btn-sm" href={href(page - 1)}>Previous</Link>}
        {page < pages && <Link className="btn-secondary btn-sm" href={href(page + 1)}>Next</Link>}
      </div>
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "error"; children: ReactNode }) {
  return <div className={cx("rounded-lg border px-3 py-2 text-sm", { "border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200": tone === "info", "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200": tone === "warn", "border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200": tone === "error" })}>{children}</div>;
}
