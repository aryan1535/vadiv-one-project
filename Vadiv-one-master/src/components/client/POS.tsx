"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ScanBarcode, Trash2, UserPlus, PauseCircle, PlayCircle, X } from "lucide-react";
import { quoteAction, checkoutAction, quickCustomerAction } from "@/app/(app)/sales/actions";

type Line = { variantId: string; sku: string; name: string; colour: string; size: string; price: number; qty: number; available: number | null };
type Quote = { subtotal: number; discountTotal: number; taxTotal: number; total: number; promotionName?: string; couponError?: string; lines: { variantId: string; discount: number; net: number; taxRate: number; taxAmount: number }[] };
type Customer = { id: string; name: string; phone: string | null; storeCredit: number };
type Pay = { method: string; amount: string; reference: string };

const inr = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const METHODS: [string, string][] = [["CASH", "Cash"], ["UPI", "UPI"], ["DEBIT_CARD", "Debit card"], ["CREDIT_CARD", "Credit card"], ["BANK_TRANSFER", "Bank transfer"], ["GIFT_CARD", "Gift card"], ["STORE_CREDIT", "Store credit"]];
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

export function POS({ locationId, locationName, maxPct, initialCustomer, canCreateCustomer }: { locationId: string; locationName: string; maxPct: number; initialCustomer: Customer | null; canCreateCustomer: boolean }) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>([]);
  const [scan, setScan] = useState("");
  const [hits, setHits] = useState<(Line & { id: string })[]>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [coupon, setCoupon] = useState("");
  const [pct, setPct] = useState(0);
  const [customer, setCustomer] = useState<Customer | null>(initialCustomer);
  const [custQ, setCustQ] = useState("");
  const [custHits, setCustHits] = useState<Customer[]>([]);
  const [newCust, setNewCust] = useState<{ name: string; phone: string; consentSms: boolean } | null>(null);
  const [pays, setPays] = useState<Pay[]>([{ method: "CASH", amount: "", reference: "" }]);
  const [approver, setApprover] = useState({ email: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [key, setKey] = useState(newKey);
  const [held, setHeld] = useState<{ at: string; lines: Line[]; customer: Customer | null }[]>([]);
  const [pending, start] = useTransition();
  const scanRef = useRef<HTMLInputElement>(null);
  const holdKey = `vadiv-held-${locationId}`;

  useEffect(() => { try { setHeld(JSON.parse(localStorage.getItem(holdKey) ?? "[]")); } catch { /* ignore */ } }, [holdKey]);
  const saveHeld = (h: typeof held) => { setHeld(h); localStorage.setItem(holdKey, JSON.stringify(h)); };

  const refresh = useCallback(() => {
    if (!lines.length) { setQuote(null); return; }
    start(async () => {
      const r = await quoteAction({ locationId, lines: lines.map((l) => ({ variantId: l.variantId, qty: l.qty })), coupon: coupon || undefined, pct });
      if (r.ok) { setQuote(r.quote); setError(null); } else setError(r.error);
    });
  }, [lines, coupon, pct, locationId]);
  useEffect(() => { const t = setTimeout(refresh, 150); return () => clearTimeout(t); }, [refresh]);

  const add = (v: { id: string; sku: string; name: string; colour: string; size: string; price: number; available: number | null }) => {
    setLines((cur) => {
      const ex = cur.find((l) => l.variantId === v.id);
      if (ex) return cur.map((l) => (l.variantId === v.id ? { ...l, qty: l.qty + 1 } : l));
      return [...cur, { variantId: v.id, sku: v.sku, name: v.name, colour: v.colour, size: v.size, price: v.price, qty: 1, available: v.available }];
    });
    setHits([]); scanRef.current?.focus();
  };
  const lookup = async (term: string, enter: boolean) => {
    if (!term.trim()) return;
    const r = await fetch(`/api/variants?q=${encodeURIComponent(term.trim())}&location=${locationId}`).then((x) => x.json());
    if (enter && r.exact && r.items[0]) { if (r.items[0].available !== null && r.items[0].available <= 0) setInfo(`${r.items[0].sku} shows no available stock here`); add(r.items[0]); return; }
    setHits(r.items ?? []);
    if (enter && !(r.items ?? []).length) setInfo(`No product matches "${term}"`);
  };
  useEffect(() => { const t = setTimeout(() => scan.length >= 3 && !/^VD\d*$/i.test(scan) && lookup(scan, false), 250); return () => clearTimeout(t); }, [scan]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (custQ.length < 2) { setCustHits([]); return; }
    const t = setTimeout(() => fetch(`/api/customers?q=${encodeURIComponent(custQ)}`).then((r) => r.json()).then((d) => setCustHits(d.items ?? [])), 250);
    return () => clearTimeout(t);
  }, [custQ]);

  const total = quote?.total ?? 0;
  const paid = pays.reduce((a, p) => a + Math.round((Number(p.amount) || 0) * 100), 0);
  const change = Math.max(0, paid - total);
  const reset = () => { setLines([]); setCoupon(""); setPct(0); setCustomer(null); setPays([{ method: "CASH", amount: "", reference: "" }]); setApprover({ email: "", password: "" }); setKey(newKey()); setQuote(null); };

  const checkout = () => start(async () => {
    setError(null);
    const r = await checkoutAction({
      locationId, customerId: customer?.id ?? null, lines: lines.map((l) => ({ variantId: l.variantId, qty: l.qty })), coupon: coupon || null, pct,
      payments: pays.filter((p) => Number(p.amount) > 0).map((p) => ({ method: p.method, amount: Math.round(Number(p.amount) * 100), reference: p.reference || null })),
      idempotencyKey: key, approverEmail: approver.email || undefined, approverPassword: approver.password || undefined,
    });
    if (!r.ok) { setError(r.error ?? "Checkout failed"); return; }
    reset();
    router.push(`/sales/${r.saleId}?print=1`);
  });

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
      <div className="space-y-4">
        <div className="card p-4">
          <div className="relative">
            <ScanBarcode className="pointer-events-none absolute left-3 top-3 h-5 w-5 text-stone-400" />
            <input ref={scanRef} autoFocus className="input py-2.5 pl-10 text-base" placeholder="Scan barcode or search product / SKU" value={scan}
              onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const t = scan; setScan(""); setInfo(null); lookup(t, true); } }} />
            {hits.length > 0 && (
              <div className="card absolute z-30 mt-1 max-h-80 w-full overflow-auto p-1">
                {hits.map((h) => (
                  <button key={h.id} onClick={() => { setScan(""); add(h); }} className="flex w-full items-center justify-between rounded px-3 py-2 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-800">
                    <span><b>{h.name}</b> · {h.colour} · UK {h.size}<span className="ml-2 font-mono text-xs text-ink-500">{h.sku}</span></span>
                    <span className="text-xs">{inr(h.price)} · <span className={h.available ? "" : "text-red-600"}>stock {h.available ?? 0}</span></span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {info && <p className="mt-2 text-xs text-amber-700">{info}</p>}
        </div>
        <div className="card overflow-hidden">
          <table className="table">
            <thead><tr><th>Item</th><th className="num">Price</th><th className="num">Qty</th><th className="num">Disc.</th><th className="num">GST</th><th className="num">Amount</th><th></th></tr></thead>
            <tbody>
              {lines.map((l) => {
                const q = quote?.lines.find((x) => x.variantId === l.variantId);
                return (
                  <tr key={l.variantId}>
                    <td><div className="font-medium">{l.name}</div><div className="text-xs text-ink-500">{l.colour} · UK {l.size} · <span className="font-mono">{l.sku}</span>{l.available !== null && l.qty > l.available && <span className="ml-1 text-red-600">only {l.available} in stock</span>}</div></td>
                    <td className="num">{inr(l.price)}</td>
                    <td className="num"><div className="inline-flex items-center gap-1"><button className="btn-secondary btn-sm" onClick={() => setLines(lines.map((x) => x.variantId === l.variantId ? { ...x, qty: Math.max(1, x.qty - 1) } : x))}>−</button><span className="w-6 text-center">{l.qty}</span><button className="btn-secondary btn-sm" onClick={() => setLines(lines.map((x) => x.variantId === l.variantId ? { ...x, qty: x.qty + 1 } : x))}>+</button></div></td>
                    <td className="num text-brand-700">{q?.discount ? `−${inr(q.discount)}` : ""}</td>
                    <td className="num text-xs">{q ? `${q.taxRate}%` : ""}</td>
                    <td className="num font-semibold">{q ? inr(q.net) : inr(l.price * l.qty)}</td>
                    <td><button className="btn-ghost p-1" onClick={() => setLines(lines.filter((x) => x.variantId !== l.variantId))} aria-label="Remove"><Trash2 className="h-4 w-4" /></button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!lines.length && <p className="p-8 text-center text-sm text-ink-500">Scan a barcode to start a bill at {locationName}.</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" disabled={!lines.length} onClick={() => { saveHeld([...held, { at: new Date().toLocaleTimeString("en-IN"), lines, customer }]); reset(); }}><PauseCircle className="h-4 w-4" />Hold bill</button>
          {held.map((h, i) => <button key={i} className="btn-secondary" onClick={() => { setLines(h.lines); setCustomer(h.customer); saveHeld(held.filter((_, j) => j !== i)); }}><PlayCircle className="h-4 w-4" />Resume {h.at} ({h.lines.length})</button>)}
          <button className="btn-ghost ml-auto" disabled={!lines.length} onClick={() => { if (confirm("Cancel this bill?")) reset(); }}><X className="h-4 w-4" />Cancel bill</button>
        </div>
      </div>

      <div className="space-y-4">
        <div className="card p-4">
          <div className="mb-2 text-xs font-semibold uppercase text-ink-500">Customer</div>
          {customer ? (
            <div className="flex items-center justify-between rounded-lg bg-brand-50 p-2 text-sm dark:bg-brand-900/30">
              <div><div className="font-medium">{customer.name}</div><div className="text-xs text-ink-500">{customer.phone} · store credit {inr(customer.storeCredit)}</div></div>
              <button className="btn-ghost p-1" onClick={() => setCustomer(null)} aria-label="Remove customer"><X className="h-4 w-4" /></button>
            </div>
          ) : (
            <div className="relative space-y-2">
              <input className="input" placeholder="Search phone or name (blank = walk-in)" value={custQ} onChange={(e) => setCustQ(e.target.value)} />
              {custHits.length > 0 && <div className="card absolute z-20 w-full p-1">{custHits.map((c) => <button key={c.id} className="block w-full rounded px-2 py-1 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-800" onClick={() => { setCustomer(c); setCustQ(""); setCustHits([]); }}>{c.name} · {c.phone}</button>)}</div>}
              {canCreateCustomer && !newCust && <button className="btn-ghost btn-sm" onClick={() => setNewCust({ name: "", phone: custQ.replace(/\D/g, ""), consentSms: false })}><UserPlus className="h-3.5 w-3.5" />Register new customer</button>}
              {newCust && (
                <div className="space-y-2 rounded-lg border p-2 dark:border-stone-700">
                  <input className="input" placeholder="Full name" value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} />
                  <input className="input" placeholder="10-digit mobile" value={newCust.phone} onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })} />
                  <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={newCust.consentSms} onChange={(e) => setNewCust({ ...newCust, consentSms: e.target.checked })} />Customer agrees to receive offers by SMS/WhatsApp</label>
                  <div className="flex gap-2"><button className="btn-primary btn-sm" onClick={async () => { const r = await quickCustomerAction({ ...newCust, locationId }); if (r.ok && r.customer) { setCustomer(r.customer); setNewCust(null); setInfo(r.note ?? null); } else setError(r.error ?? "Could not save"); }}>Save</button><button className="btn-ghost btn-sm" onClick={() => setNewCust(null)}>Cancel</button></div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="card space-y-3 p-4">
          <div className="grid grid-cols-2 gap-2">
            <label><span className="label">Coupon</span><input className="input uppercase" value={coupon} onChange={(e) => setCoupon(e.target.value.toUpperCase())} placeholder="e.g. VADIV10" /></label>
            <label><span className="label">Extra discount %</span><input className="input" type="number" min={0} max={100} value={pct} onChange={(e) => setPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} /></label>
          </div>
          {quote?.couponError && <p className="text-xs text-amber-700">{quote.couponError}</p>}
          {quote?.promotionName && <p className="text-xs text-brand-700">Promotion applied: {quote.promotionName}</p>}
          {pct > maxPct && (
            <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-2 dark:bg-amber-950/30">
              <p className="text-xs text-amber-800 dark:text-amber-200">Discount above {maxPct}% needs manager approval (skip if you are a manager).</p>
              <input className="input" placeholder="Manager email" value={approver.email} onChange={(e) => setApprover({ ...approver, email: e.target.value })} />
              <input className="input" type="password" placeholder="Manager password" value={approver.password} onChange={(e) => setApprover({ ...approver, password: e.target.value })} />
            </div>
          )}
          <dl className="space-y-1 border-t pt-3 text-sm dark:border-stone-800">
            <div className="flex justify-between"><dt>Subtotal (MRP-based)</dt><dd>{inr(quote?.subtotal ?? 0)}</dd></div>
            <div className="flex justify-between text-brand-700"><dt>Discounts</dt><dd>−{inr(quote?.discountTotal ?? 0)}</dd></div>
            <div className="flex justify-between text-xs text-ink-500"><dt>Includes GST (CGST + SGST)</dt><dd>{inr(quote?.taxTotal ?? 0)}</dd></div>
            <div className="flex justify-between text-xl font-semibold"><dt>Total</dt><dd>{inr(total)}</dd></div>
          </dl>
        </div>

        <div className="card space-y-2 p-4">
          <div className="flex items-center justify-between"><span className="text-xs font-semibold uppercase text-ink-500">Payment</span><button className="btn-ghost btn-sm" onClick={() => setPays([...pays, { method: "UPI", amount: "", reference: "" }])}>+ Split payment</button></div>
          {pays.map((p, i) => (
            <div key={i} className="grid grid-cols-[1fr_110px_1fr_auto] gap-1">
              <select className="input px-2" value={p.method} onChange={(e) => setPays(pays.map((x, j) => j === i ? { ...x, method: e.target.value } : x))}>{METHODS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <input className="input text-right" inputMode="decimal" placeholder="₹" value={p.amount} onChange={(e) => setPays(pays.map((x, j) => j === i ? { ...x, amount: e.target.value } : x))} onFocus={() => { if (!p.amount && total) setPays(pays.map((x, j) => j === i ? { ...x, amount: String(Math.max(0, total - paid) / 100) } : x)); }} />
              <input className="input" placeholder={p.method === "CASH" ? "" : "Ref / last 4"} value={p.reference} maxLength={40} onChange={(e) => setPays(pays.map((x, j) => j === i ? { ...x, reference: e.target.value } : x))} />
              <button className="btn-ghost p-1" disabled={pays.length === 1} onClick={() => setPays(pays.filter((_, j) => j !== i))} aria-label="Remove payment"><X className="h-4 w-4" /></button>
            </div>
          ))}
          <div className="flex justify-between text-sm"><span>Paid {inr(paid)}</span><span className={paid < total ? "text-red-700" : "text-brand-700"}>{paid < total ? `Due ${inr(total - paid)}` : `Change ${inr(change)}`}</span></div>
          <p className="text-[11px] text-ink-500">Card payments are taken on the bank terminal; never type full card numbers here.</p>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <button className="btn-primary w-full py-3 text-base" disabled={pending || !lines.length || paid < total || !quote} onClick={checkout}>{pending ? "Processing…" : `Complete sale ${quote ? inr(total) : ""}`}</button>
        </div>
      </div>
    </div>
  );
}
