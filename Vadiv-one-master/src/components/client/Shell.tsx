"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import clsx from "clsx";
import { LayoutDashboard, Users, ShoppingCart, Footprints, Boxes, Truck, Factory, Store, MapPin, IdCard, Megaphone, Landmark, ChartLine, FileSpreadsheet, Bell, Settings, Circle, Sun, Moon, Search, ChevronsLeft, ChevronsRight, Menu, UserCircle, LogOut } from "lucide-react";
const Icons = { LayoutDashboard, Users, ShoppingCart, Footprints, Boxes, Truck, Factory, Store, MapPin, IdCard, Megaphone, Landmark, ChartLine, FileSpreadsheet, Bell, Settings, Circle, Sun, Moon, Search, ChevronsLeft, ChevronsRight, Menu, UserCircle, LogOut };
import type { NavItem } from "@/lib/nav";

function Icon({ name, className }: { name: string; className?: string }) {
  const C = (Icons as unknown as Record<string, React.ComponentType<{ className?: string }>>)[name] ?? Icons.Circle;
  return <C className={className} />;
}

export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  return (
    <button className="btn-ghost p-2" aria-label="Toggle dark mode" onClick={() => {
      const next = !dark; setDark(next);
      document.documentElement.classList.toggle("dark", next);
      localStorage.setItem("vadiv-theme", next ? "dark" : "light");
    }}>{dark ? <Icons.Sun className="h-4 w-4" /> : <Icons.Moon className="h-4 w-4" />}</button>
  );
}

export function GlobalSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ type: string; label: string; sub?: string; href: string }[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return; }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal }).then((r) => r.json()).then((d) => { setResults(d.results ?? []); setOpen(true); }).catch(() => {});
    }, 200);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q]);
  return (
    <div className="relative w-full max-w-md">
      <Icons.Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
      <input className="input pl-9" placeholder="Search products, SKUs, barcodes, customers, invoices…" value={q}
        onChange={(e) => setQ(e.target.value)} onFocus={() => results.length && setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => { if (e.key === "Enter" && results[0]) { router.push(results[0].href); setOpen(false); } }} />
      {open && results.length > 0 && (
        <div className="card absolute z-50 mt-1 max-h-96 w-full overflow-auto p-1">
          {results.map((r, i) => (
            <Link key={i} href={r.href} className="flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm hover:bg-stone-100 dark:hover:bg-stone-800" onClick={() => setOpen(false)}>
              <span><span className="font-medium">{r.label}</span>{r.sub && <span className="ml-2 text-xs text-ink-500">{r.sub}</span>}</span>
              <span className="text-[10px] uppercase tracking-wide text-ink-500">{r.type}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function Shell({ nav, user, unread, demo, children, logoutAction }: {
  nav: NavItem[]; user: { name: string; roleName: string; locationName: string | null }; unread: number; demo: boolean; children: ReactNode; logoutAction: () => Promise<void>;
}) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => setCollapsed(localStorage.getItem("vadiv-sidebar") === "1"), []);
  useEffect(() => setMobileOpen(false), [path]);
  const active = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));

  const sidebar = (
    <nav className="flex h-full flex-col gap-0.5 overflow-y-auto p-2 text-sm">
      {nav.map((item) => {
        const isActive = active(item.href) || item.children?.some((c) => active(c.href));
        return (
          <div key={item.href}>
            <Link href={item.href} title={item.label} className={clsx("flex items-center gap-3 rounded-lg px-3 py-2 font-medium", isActive ? "bg-brand-700 text-white" : "text-stone-300 hover:bg-white/10 hover:text-white")}>
              <Icon name={item.icon} className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
              {!collapsed && item.label === "Notifications" && unread > 0 && <span className="ml-auto rounded-full bg-tan-500 px-1.5 text-[10px] font-bold text-white">{unread}</span>}
            </Link>
            {!collapsed && isActive && item.children && (
              <div className="mb-1 ml-9 mt-0.5 flex flex-col border-l border-white/10">
                {item.children.map((c) => (
                  <Link key={c.href} href={c.href} className={clsx("px-3 py-1.5 text-[13px]", path === c.href ? "font-semibold text-tan-300" : "text-stone-400 hover:text-white")}>{c.label}</Link>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen">
      <aside className={clsx("no-print sticky top-0 hidden h-screen shrink-0 flex-col bg-[#10251a] transition-all md:flex", collapsed ? "w-16" : "w-64")}>
        <div className="flex h-14 items-center gap-2 border-b border-white/10 px-4">
          <div className="grid h-8 w-8 place-items-center rounded-md bg-tan-500 text-sm font-black text-[#10251a]">V</div>
          {!collapsed && <div className="leading-tight text-white"><div className="text-sm font-bold tracking-wide">VADIV ONE</div><div className="text-[10px] uppercase tracking-widest text-tan-300">Retail platform</div></div>}
        </div>
        {sidebar}
        <button className="m-2 rounded-lg px-3 py-2 text-left text-xs text-stone-400 hover:bg-white/10" onClick={() => { setCollapsed(!collapsed); localStorage.setItem("vadiv-sidebar", collapsed ? "0" : "1"); }}>
          {collapsed ? <Icons.ChevronsRight className="h-4 w-4" /> : <span className="flex items-center gap-2"><Icons.ChevronsLeft className="h-4 w-4" />Collapse</span>}
        </button>
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-72 bg-[#10251a]">{sidebar}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-stone-200 bg-white/90 px-4 backdrop-blur dark:border-stone-800 dark:bg-[#141916]/90">
          <button className="btn-ghost p-2 md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Icons.Menu className="h-5 w-5" /></button>
          <GlobalSearch />
          {demo && <span className="hidden rounded bg-tan-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-tan-700 lg:inline">Demo data</span>}
          <div className="ml-auto flex items-center gap-1">
            <Link href="/notifications" className="btn-ghost relative p-2" aria-label="Notifications">
              <Icons.Bell className="h-4 w-4" />
              {unread > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[9px] font-bold text-white">{unread > 99 ? "99+" : unread}</span>}
            </Link>
            <ThemeToggle />
            <div className="ml-2 hidden max-w-[220px] text-right leading-tight xl:block">
              <div className="text-sm font-medium">{user.name}</div>
              <div className="text-[11px] text-ink-500 dark:text-stone-400">{user.roleName}{user.locationName ? ` · ${user.locationName}` : ""}</div>
            </div>
            <Link href="/account" className="btn-ghost p-2" aria-label="Account"><Icons.UserCircle className="h-5 w-5" /></Link>
            <form action={logoutAction}><button className="btn-ghost p-2" aria-label="Sign out" title="Sign out"><Icons.LogOut className="h-4 w-4" /></button></form>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1500px] flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
