// SKU and internal barcode conventions. Pure (unit tested).
// SKU:     VAD-<CATEGORY>-<DESIGN>-<COLOUR>-<SIZE>   e.g. VAD-LOA-SIG-BRN-07
// Barcode: VD + 8 digits (Code 128). Internal identifier only — NOT a GS1 GTIN.

const COLOUR_CODES: Record<string, string> = {
  brown: "BRN", black: "BLK", tan: "TAN", "dark brown": "DBR", cherry: "CHR", natural: "NAT",
  olive: "OLV", navy: "NVY", grey: "GRY", white: "WHT", beige: "BEG", maroon: "MRN",
};

export function colourCode(colour: string): string {
  const k = colour.trim().toLowerCase();
  if (COLOUR_CODES[k]) return COLOUR_CODES[k];
  const letters = k.replace(/[^a-z]/g, "").toUpperCase();
  return (letters.replace(/[AEIOU]/g, "") + letters).slice(0, 3).padEnd(3, "X");
}

export function sizeCode(size: string): string {
  const s = size.trim().toUpperCase().replace(/^UK\s*/, "");
  return /^\d$/.test(s) ? `0${s}` : s.replace(/[^0-9A-Z.]/g, "");
}

export function makeSku(categoryCode: string, designCode: string, colour: string, size: string): string {
  const clean = (s: string) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  return ["VAD", clean(categoryCode), clean(designCode), colourCode(colour), sizeCode(size)].join("-");
}

export function makeBarcode(sequence: number): string {
  if (!Number.isInteger(sequence) || sequence <= 0 || sequence > 99_999_999) throw new Error("Barcode sequence out of range");
  return `VD${String(sequence).padStart(8, "0")}`;
}
