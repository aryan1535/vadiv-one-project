"use client";
import { useEffect, useRef } from "react";
import JsBarcode from "jsbarcode";

/** Code 128 barcode rendered as SVG (internal identifier — not a GS1 GTIN). */
export function Barcode({ value, height = 40, width = 1.4, fontSize = 11 }: { value: string; height?: number; width?: number; fontSize?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (ref.current) JsBarcode(ref.current, value, { format: "CODE128", height, width, fontSize, margin: 0, displayValue: true, background: "transparent" });
  }, [value, height, width, fontSize]);
  return <svg ref={ref} aria-label={`Barcode ${value}`} />;
}

export function PrintButton({ label = "Print" }: { label?: string }) {
  return <button className="btn-primary no-print" onClick={() => window.print()}>{label}</button>;
}
