"use client";
import { useEffect, useRef, useState } from "react";
import { ScanBarcode, Trash2 } from "lucide-react";

export type PickedItem = { variantId: string; sku: string; label: string; qty: number; unitCost?: number; available?: number | null };
type Hit = { id: string; sku: string; name: string; colour: string; size: string; cost: number; available: number | null };

/** Barcode-scanner friendly item list. Writes JSON to a hidden input named `name`. */
export function ItemPicker({ name = "items", locationId, withCost = false, initial = [] }: { name?: string; locationId?: string; withCost?: boolean; initial?: PickedItem[] }) {
  const [items, setItems] = useState<PickedItem[]>(initial);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [msg, setMsg] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const add = (h: Hit) => {
    setItems((cur) => {
      const ex = cur.find((c) => c.variantId === h.id);
      if (ex) return cur.map((c) => (c.variantId === h.id ? { ...c, qty: c.qty + 1 } : c));
      return [...cur, { variantId: h.id, sku: h.sku, label: `${h.name} · ${h.colour} · UK ${h.size}`, qty: 1, unitCost: h.cost, available: h.available }];
    });
    setHits([]); setMsg(`Added ${h.sku}`); input.current?.focus();
  };
  const search = async (term: string, enter = false) => {
    if (!term.trim()) return;
    const r = await fetch(`/api/variants?q=${encodeURIComponent(term)}${locationId ? `&location=${locationId}` : ""}`).then((x) => x.json());
    if (enter && r.exact && r.items[0]) return add(r.items[0]);
    setHits(r.items ?? []);
    if (enter && !r.items?.length) setMsg(`No match for "${term}"`);
  };
  useEffect(() => { const t = setTimeout(() => q.length >= 3 && search(q), 250); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-2">
      <input type="hidden" name={name} value={JSON.stringify(items.map((i) => ({ variantId: i.variantId, qty: i.qty, ...(withCost ? { unitCost: i.unitCost } : {}) })))} />
      <div className="relative">
        <ScanBarcode className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
        <input ref={input} className="input pl-9" placeholder="Scan barcode or type SKU / product name, then Enter" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const t = q; setQ(""); search(t, true); } }} />
        {hits.length > 0 && (
          <div className="card absolute z-30 mt-1 max-h-72 w-full overflow-auto p-1">
            {hits.map((h) => (
              <button type="button" key={h.id} onClick={() => { setQ(""); add(h); }} className="flex w-full justify-between rounded px-3 py-1.5 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-800">
                <span>{h.name} · {h.colour} · UK {h.size}</span><span className="font-mono text-xs text-ink-500">{h.sku}{h.available !== null ? ` · avail ${h.available}` : ""}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {msg && <p className="text-xs text-ink-500">{msg}</p>}
      {items.length > 0 && (
        <table className="table">
          <thead><tr><th>Item</th>{locationId && <th className="num">Available</th>}<th className="num">Qty</th>{withCost && <th className="num">Unit cost ₹</th>}<th></th></tr></thead>
          <tbody>
            {items.map((i, idx) => (
              <tr key={i.variantId}>
                <td><div className="text-sm">{i.label}</div><div className="font-mono text-[11px] text-ink-500">{i.sku}</div></td>
                {locationId && <td className="num">{i.available ?? "—"}</td>}
                <td className="num"><input type="number" min={1} className="input w-20 py-1 text-right" value={i.qty} onChange={(e) => setItems(items.map((x, j) => (j === idx ? { ...x, qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) } : x)))} /></td>
                {withCost && <td className="num"><input type="number" min={0} step="0.01" className="input w-28 py-1 text-right" value={(i.unitCost ?? 0) / 100} onChange={(e) => setItems(items.map((x, j) => (j === idx ? { ...x, unitCost: Math.round(Number(e.target.value) * 100) } : x)))} /></td>}
                <td><button type="button" className="btn-ghost p-1" onClick={() => setItems(items.filter((_, j) => j !== idx))} aria-label="Remove"><Trash2 className="h-4 w-4" /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
