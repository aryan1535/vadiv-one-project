"use client";
import { useState, useTransition } from "react";
import { AlertTriangle, X } from "lucide-react";
import { requestReplenishmentAction, ackLowStockAction } from "@/app/(app)/inventory/actions";

type Item = { variantId: string; product: string; design: string; colour: string; size: string; sku: string; available: number; min: number; expected7: number | null; suggested: number; warehouse: number };

export function LowStockPopup({ items, total, locationName }: { items: Item[]; total: number; locationName: string }) {
  const [open, setOpen] = useState(true);
  const [qty, setQty] = useState<Record<string, number>>(Object.fromEntries(items.map((i) => [i.variantId, Math.min(i.suggested, Math.max(i.warehouse, 0)) || i.suggested])));
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return null;
  const dismiss = () => start(async () => { await ackLowStockAction(); setOpen(false); });
  const request = () => start(async () => {
    const r = await requestReplenishmentAction(Object.entries(qty).filter(([, q]) => q > 0).map(([variantId, q]) => ({ variantId, qty: q })));
    if (r.error) setMsg(r.error); else { setMsg(r.message ?? "Requested"); setTimeout(() => setOpen(false), 1500); }
  });
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-auto bg-black/40 p-4 pt-16" role="dialog" aria-modal="true" aria-labelledby="lowstock-title">
      <div className="card w-full max-w-4xl">
        <div className="flex items-start justify-between gap-3 border-b border-stone-100 p-4 dark:border-stone-800">
          <div className="flex gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-full bg-amber-100 text-amber-700"><AlertTriangle className="h-5 w-5" /></div>
            <div>
              <h2 id="lowstock-title" className="font-semibold">{total} SKU{total === 1 ? "" : "s"} at or below minimum at {locationName}</h2>
              <p className="text-xs text-ink-500">Review the suggested quantities and request replenishment from the central warehouse.</p>
            </div>
          </div>
          <button className="btn-ghost p-1" onClick={dismiss} aria-label="Dismiss"><X className="h-4 w-4" /></button>
        </div>
        <div className="max-h-[55vh] overflow-auto">
          <table className="table">
            <thead><tr><th>Product</th><th>Colour</th><th>Size</th><th className="num">Available</th><th className="num">Min</th><th className="num">Expected 7d</th><th className="num">Warehouse</th><th className="num">Request</th></tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.variantId}>
                  <td><div className="font-medium">{i.product}</div><div className="text-[11px] text-ink-500">{i.sku}</div></td>
                  <td>{i.colour}</td><td>UK {i.size}</td>
                  <td className={`num font-semibold ${i.available <= 0 ? "text-red-700" : "text-amber-700"}`}>{i.available}</td>
                  <td className="num">{i.min}</td>
                  <td className="num">{i.expected7 ?? "—"}</td>
                  <td className="num">{i.warehouse}</td>
                  <td className="num"><input type="number" min={0} className="input w-20 py-1 text-right" value={qty[i.variantId] ?? 0} onChange={(e) => setQty({ ...qty, [i.variantId]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-100 p-4 dark:border-stone-800">
          {msg && <span className="mr-auto text-sm">{msg}</span>}
          <button className="btn-secondary" onClick={dismiss} disabled={pending}>Remind me later</button>
          <button className="btn-primary" onClick={request} disabled={pending}>{pending ? "Submitting…" : "Request stock"}</button>
        </div>
      </div>
    </div>
  );
}
