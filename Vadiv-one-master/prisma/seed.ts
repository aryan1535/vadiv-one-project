/* eslint-disable no-console */
// DEMO DATA for development and demonstration only. Every person, phone number and
// transaction below is fictional. Do not run against a production database.
import bcrypt from "bcryptjs";
import { SYSTEM_ROLES } from "../src/lib/permissions";
import { CHART_OF_ACCOUNTS } from "../src/server/services/ledger";
import { makeBarcode, makeSku } from "../src/lib/sku";
import { addDays, istDateKey, istStartOfDay } from "../src/lib/money";
import { createSaleTx, loadPricingLines, choosePromotion } from "../src/server/services/sales";
import { priceCart, type PromotionRule } from "../src/lib/pricing";
import { db, type Tx } from "../src/server/db";
import { createProductionOrderTx } from "../src/server/services/manufacturing";
import { createReturnTx } from "../src/server/services/returns";
import { createTransferTx, approveTransferTx, dispatchTransferTx, receiveTransferTx } from "../src/server/services/transfers";
import { createPurchaseOrderTx, setPOStatusTx, receiveGoodsTx, recordSupplierBillTx, paySupplierBillTx } from "../src/server/services/purchasing";
import { recordExpenseTx, recordFranchisePaymentTx } from "../src/server/services/finance";
import { generatePayrollTx } from "../src/server/services/hr";
import { runForecast } from "../src/server/services/forecasting";

const tx = <T,>(fn: (t: Tx) => Promise<T>) => db.$transaction(fn, { timeout: 60000 });

// Deterministic pseudo-random generator so the demo data is reproducible.
function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261213);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
function weighted<T>(items: T[], w: (t: T) => number): T {
  const total = items.reduce((s, i) => s + w(i), 0);
  let r = rnd() * total;
  for (const i of items) { r -= w(i); if (r <= 0) return i; }
  return items[items.length - 1];
}
function poisson(lambda: number) {
  let L = Math.exp(-lambda), k = 0, p = 1;
  do { k++; p *= rnd(); } while (p > L);
  return k - 1;
}
const R = (rupees: number) => Math.round(rupees * 100);
const DEMO_PASSWORD = "Vadiv@2026demo";
const TODAY = istDateKey(new Date());
const dayStart = (offset: number) => addDays(istStartOfDay(TODAY), offset);
const at = (offset: number, hour: number) => new Date(dayStart(offset).getTime() + hour * 3600000);

const HISTORY = 120;

async function main() {
  const already = await db.systemSetting.findUnique({ where: { key: "demo.seeded" } });
  if (already) { console.log("Demo data already present. Run `npm run db:reset` to start over."); return; }
  console.log("Seeding VADIV ONE demo data…");

  await db.organization.create({ data: { name: "Vadiv Footwear", legalName: "Vadiv Footwear (DEMO)", website: "https://www.vadivfootwear.com/", address: "Jalna, Maharashtra" } });
  await db.systemSetting.createMany({ data: [{ key: "demo.seeded", value: new Date().toISOString() }, { key: "company.name", value: "Vadiv Footwear" }] });
  await db.account.createMany({ data: CHART_OF_ACCOUNTS });

  // ── Regions & locations
  const marathwada = await db.region.create({ data: { name: "Marathwada" } });
  const western = await db.region.create({ data: { name: "Western Maharashtra" } });
  const loc = async (code: string, name: string, type: string, city: string, regionId: string | null, extra: Record<string, unknown> = {}) =>
    db.location.create({ data: { code, name, type, city, state: "Maharashtra", regionId, address: `${name}, ${city}`, openingDate: addDays(new Date(), -800), hours: "10:00–21:00", ...extra } });
  const hq = await loc("HQ", "Vadiv Corporate HQ", "CORPORATE_OFFICE", "Jalna", marathwada.id);
  const mfg = await loc("MFG", "Jalna Manufacturing Unit", "MANUFACTURING", "Jalna", marathwada.id, { capacity: 20000 });
  const cwh = await loc("CWH", "Central Warehouse Jalna", "CENTRAL_WAREHOUSE", "Jalna", marathwada.id, { capacity: 30000 });
  const jln = await loc("JLN", "Vadiv Store Jalna", "COMPANY_STORE", "Jalna", marathwada.id, { capacity: 1500, monthlyTarget: R(650000), managerName: "Store Manager (demo)" });
  const csn = await loc("CSN", "Vadiv Store Chh. Sambhajinagar", "COMPANY_STORE", "Chhatrapati Sambhajinagar", marathwada.id, { capacity: 1800, monthlyTarget: R(800000) });

  const frPune = await db.franchise.create({ data: { code: "FR-PUN", name: "Vadiv Pune Camp", ownerName: "Demo Owner Pune", legalEntity: "Demo Retail LLP", phone: "9000000901", email: "pune.franchise@example.com", city: "Pune", state: "Maharashtra", pincode: "411001", model: "FOFO", franchiseFee: R(300000), securityDeposit: R(200000), royaltyPercent: 4, stage: "ACTIVE", agreementStart: addDays(new Date(), -500), agreementEnd: addDays(new Date(), 45), openingDate: addDays(new Date(), -480), regionId: western.id, approvedCategories: "LOA,KOL,SAN,CHE,BOO,MOJ" } });
  const frKop = await db.franchise.create({ data: { code: "FR-KOP", name: "Vadiv Kolhapur Mahadwar", ownerName: "Demo Owner Kolhapur", legalEntity: "Demo Footwear Traders", phone: "9000000902", email: "kolhapur.franchise@example.com", city: "Kolhapur", state: "Maharashtra", pincode: "416012", model: "FOFO", franchiseFee: R(250000), securityDeposit: R(150000), royaltyPercent: 4, stage: "ACTIVE", agreementStart: addDays(new Date(), -300), agreementEnd: addDays(new Date(), 1100), openingDate: addDays(new Date(), -290), regionId: western.id, approvedCategories: "KOL,SAN,LOA" } });
  await db.franchise.create({ data: { code: "FR-NSK", name: "Vadiv Nashik (proposed)", ownerName: "Demo Applicant Nashik", phone: "9000000903", city: "Nashik", state: "Maharashtra", model: "FOFO", franchiseFee: R(250000), stage: "VERIFICATION", regionId: western.id, notes: "Site visit scheduled" } });
  const pun = await loc("PUN", "Vadiv Pune Camp (Franchise)", "FRANCHISE_STORE", "Pune", western.id, { franchiseId: frPune.id, capacity: 1200, monthlyTarget: R(700000) });
  const kop = await loc("KOP", "Vadiv Kolhapur (Franchise)", "FRANCHISE_STORE", "Kolhapur", western.id, { franchiseId: frKop.id, capacity: 1000, monthlyTarget: R(450000) });
  const stores = [jln, csn, pun, kop];

  for (const zone of ["A", "B"]) for (let r = 1; r <= 3; r++) for (let s = 1; s <= 4; s++)
    await db.bin.create({ data: { locationId: cwh.id, zone, rack: `R${r}`, shelf: `S${s}`, code: `${zone}-R${r}-S${s}`, capacity: 400 } });

  // ── Roles & users
  const roles: Record<string, string> = {};
  for (const r of SYSTEM_ROLES) roles[r.name] = (await db.role.create({ data: { name: r.name, description: r.description, scope: r.scope, permissions: JSON.stringify(r.permissions), isSystem: true } })).id;
  const hash = await bcrypt.hash(DEMO_PASSWORD, 12);
  const users: Record<string, string> = {};
  const mkUser = async (key: string, name: string, email: string, role: string, locationId: string | null, regionId: string | null = null) =>
    (users[key] = (await db.user.create({ data: { name, email, passwordHash: hash, roleId: roles[role], locationId, regionId } })).id);
  await mkUser("admin", "Super Admin (demo)", "admin@vadiv.demo", "Super Admin", hq.id);
  await mkUser("corp", "Corporate Admin (demo)", "corporate@vadiv.demo", "Corporate Admin", hq.id);
  await mkUser("finance", "Finance Manager (demo)", "finance@vadiv.demo", "Finance Manager", hq.id);
  await mkUser("inventory", "Inventory Manager (demo)", "inventory@vadiv.demo", "Inventory Manager", cwh.id);
  await mkUser("franchiseMgr", "Franchise Manager (demo)", "franchise@vadiv.demo", "Franchise Manager", hq.id);
  await mkUser("regional", "Regional Manager West (demo)", "regional@vadiv.demo", "Regional Manager", pun.id, western.id);
  await mkUser("ownerPune", "Pune Franchise Owner (demo)", "owner.pune@vadiv.demo", "Franchise Owner", pun.id);
  await mkUser("storeJln", "Jalna Store Manager (demo)", "manager.jalna@vadiv.demo", "Store Manager", jln.id);
  await mkUser("cashierJln", "Jalna Cashier (demo)", "cashier.jalna@vadiv.demo", "Sales Staff", jln.id);
  await mkUser("cashierCsn", "Sambhajinagar Cashier (demo)", "cashier.csn@vadiv.demo", "Sales Staff", csn.id);
  await mkUser("cashierPun", "Pune Cashier (demo)", "cashier.pune@vadiv.demo", "Sales Staff", pun.id);
  await mkUser("cashierKop", "Kolhapur Cashier (demo)", "cashier.kolhapur@vadiv.demo", "Sales Staff", kop.id);
  await mkUser("warehouse", "Warehouse Staff (demo)", "warehouse@vadiv.demo", "Warehouse Staff", cwh.id);
  await mkUser("hr", "HR Manager (demo)", "hr@vadiv.demo", "HR Manager", hq.id);
  await mkUser("marketing", "Marketing Manager (demo)", "marketing@vadiv.demo", "Marketing Manager", hq.id);
  await mkUser("auditor", "Auditor (demo)", "auditor@vadiv.demo", "Auditor", hq.id);
  const cashierFor: Record<string, string> = { [jln.id]: users.cashierJln, [csn.id]: users.cashierCsn, [pun.id]: users.cashierPun, [kop.id]: users.cashierKop };

  // ── Catalogue
  const footwearTax = await db.taxClass.create({ data: { name: "Footwear (GST slab)", hsnCode: "6403", rateLow: 5, rateHigh: 18, threshold: R(2500), note: "Demo configuration: 5% up to ₹2,500 per pair, 18% above. Verify current GST notifications with your CA before live use." } });
  await db.taxClass.create({ data: { name: "Accessories (flat 18%)", hsnCode: "6406", rateLow: 18, rateHigh: 18, threshold: 0, note: "Demo configuration — verify." } });
  const cats: Record<string, string> = {};
  for (const [code, name] of [["LOA", "Loafers"], ["KOL", "Kolhapuri Chappals"], ["SAN", "Sandals"], ["CHE", "Chelsea Boots"], ["BOO", "Leather Boots"], ["MOJ", "Mojaris"]])
    cats[code] = (await db.category.create({ data: { code, name } })).id;

  const sup = async (code: string, name: string, category: string, lead: number) => db.supplier.create({ data: { code, name: `${name} (demo)`, category, leadTimeDays: lead, city: pick(["Kanpur", "Agra", "Chennai", "Kolhapur", "Jalna"]), state: "India", phone: `90000009${code.slice(-2)}`, email: `${code.toLowerCase()}@supplier.example.com` } });
  const sLeather = await sup("SUP-01", "Deccan Tannery", "Leather", 21);
  const sSoles = await sup("SUP-02", "Agra Sole Works", "Soles & components", 14);
  const sKolha = await sup("SUP-03", "Kolhapur Artisan Collective", "Finished Kolhapuri", 10);
  const sPack = await sup("SUP-04", "Marathwada Packaging", "Boxes & packaging", 7);

  type PDef = { cat: string; code: string; name: string; colours: string[]; mrp: number; sell: number; cost: number; whole: number; pop: number; material: string; supplierId?: string; launch?: number };
  const defs: PDef[] = [
    { cat: "LOA", code: "SIG", name: "Signature Horsebit Loafer", colours: ["Brown", "Black", "Tan"], mrp: 3499, sell: 3299, cost: 1450, whole: 2100, pop: 9, material: "Full-grain leather" },
    { cat: "LOA", code: "PEN", name: "Classic Penny Loafer", colours: ["Tan", "Dark Brown"], mrp: 2999, sell: 2799, cost: 1250, whole: 1800, pop: 7, material: "Full-grain leather" },
    { cat: "LOA", code: "TAS", name: "Tassel Loafer", colours: ["Cherry", "Black"], mrp: 3299, sell: 3099, cost: 1400, whole: 1950, pop: 4, material: "Polished leather" },
    { cat: "KOL", code: "CLS", name: "Kolhapuri Classic", colours: ["Natural", "Tan", "Brown"], mrp: 1299, sell: 1199, cost: 450, whole: 750, pop: 12, material: "Vegetable-tanned leather", supplierId: sKolha.id },
    { cat: "KOL", code: "KAP", name: "Kolhapuri Kapshi", colours: ["Natural", "Tan"], mrp: 1599, sell: 1499, cost: 560, whole: 900, pop: 8, material: "Vegetable-tanned leather", supplierId: sKolha.id },
    { cat: "KOL", code: "PAY", name: "Kolhapuri Paytan Toe-Ring", colours: ["Natural"], mrp: 999, sell: 949, cost: 350, whole: 600, pop: 5, material: "Vegetable-tanned leather", supplierId: sKolha.id },
    { cat: "SAN", code: "STR", name: "Leather Strap Sandal", colours: ["Brown", "Black"], mrp: 1999, sell: 1899, cost: 800, whole: 1200, pop: 7, material: "Leather, PU sole" },
    { cat: "SAN", code: "CRS", name: "Cross-Strap Sandal", colours: ["Tan", "Olive"], mrp: 1799, sell: 1699, cost: 700, whole: 1100, pop: 5, material: "Leather, rubber sole" },
    { cat: "CHE", code: "SUE", name: "Suede Chelsea Boot", colours: ["Brown", "Grey"], mrp: 4999, sell: 4799, cost: 2200, whole: 3100, pop: 3, material: "Suede leather" },
    { cat: "CHE", code: "LEA", name: "Leather Chelsea Boot", colours: ["Black", "Dark Brown"], mrp: 5499, sell: 5299, cost: 2500, whole: 3400, pop: 3, material: "Full-grain leather" },
    { cat: "BOO", code: "LAC", name: "Lace-up Leather Boot", colours: ["Brown", "Black"], mrp: 5999, sell: 5699, cost: 2700, whole: 3700, pop: 2, material: "Full-grain leather, Goodyear welt" },
    { cat: "MOJ", code: "EMB", name: "Embroidered Wedding Mojari", colours: ["Tan", "Navy"], mrp: 2499, sell: 2399, cost: 1000, whole: 1500, pop: 4, material: "Leather with zari embroidery", launch: 28 },
  ];
  const SIZES = ["6", "7", "8", "9", "10", "11"];
  const SIZE_W: Record<string, number> = { "6": 0.6, "7": 1.3, "8": 2, "9": 1.9, "10": 1.1, "11": 0.5 };
  let barcodeSeq = 0;
  const variants: { id: string; productId: string; pop: number; cat: string; size: string; colourIdx: number; launch?: number; cost: number }[] = [];
  const products: { id: string; def: PDef }[] = [];
  for (const d of defs) {
    const p = await db.product.create({
      data: {
        code: d.code, name: d.name, categoryId: cats[d.cat], designName: d.name, modelNumber: `VD-${d.cat}-${d.code}-26`, material: d.material, collection: d.launch ? "Wedding 2026" : "Core", season: d.cat === "BOO" || d.cat === "CHE" ? "Winter" : "All season",
        description: `${d.name} by Vadiv. Handcrafted ${d.material.toLowerCase()} for everyday comfort.`, costPrice: R(d.cost), mrp: R(d.mrp), sellingPrice: R(d.sell), wholesalePrice: R(d.whole), dealerPrice: R(Math.round(d.whole * 1.08)),
        taxClassId: footwearTax.id, supplierId: d.supplierId ?? null, minStock: 2, reorderQty: 6, leadTimeDays: d.supplierId ? 10 : 18, weightGrams: d.cat === "BOO" || d.cat === "CHE" ? 1100 : 600, warranty: "30 days against manufacturing defects",
        launchDate: addDays(new Date(), -(d.launch ?? 400)),
      },
    });
    products.push({ id: p.id, def: d });
    for (const [ci, colour] of d.colours.entries()) for (const size of SIZES) {
      const v = await db.productVariant.create({ data: { productId: p.id, colour, size, sku: makeSku(d.cat, d.code, colour, size), barcode: makeBarcode(++barcodeSeq) } });
      variants.push({ id: v.id, productId: p.id, pop: d.pop * SIZE_W[size] * (ci === 0 ? 1.4 : ci === 1 ? 1 : 0.7), cat: d.cat, size, colourIdx: ci, launch: d.launch, cost: R(d.cost) });
    }
  }
  await db.counter.create({ data: { key: "BARCODE", value: barcodeSeq } });

  // ── Raw materials & BOM (manufactured lines)
  const mat = async (code: string, name: string, unit: string, cost: number, stock: number, supplierId: string) => db.rawMaterial.create({ data: { code, name, unit, costPerUnit: R(cost), stock, minStock: stock / 4, supplierId } });
  const mLeather = await mat("RM-LTH", "Full-grain leather", "sq.ft", 180, 2500, sLeather.id);
  const mSuede = await mat("RM-SUE", "Suede leather", "sq.ft", 210, 600, sLeather.id);
  const mSole = await mat("RM-SOL", "Leather / rubber sole pair", "pair", 220, 900, sSoles.id);
  const mLining = await mat("RM-LIN", "Lining leather", "sq.ft", 60, 1500, sLeather.id);
  const mBox = await mat("RM-BOX", "Shoe box", "piece", 35, 2000, sPack.id);
  const bom: Record<string, [string, number][]> = {
    SIG: [[mLeather.id, 2.6], [mSole.id, 1], [mLining.id, 1.5], [mBox.id, 1]], PEN: [[mLeather.id, 2.4], [mSole.id, 1], [mLining.id, 1.4], [mBox.id, 1]],
    TAS: [[mLeather.id, 2.5], [mSole.id, 1], [mLining.id, 1.4], [mBox.id, 1]], SUE: [[mSuede.id, 3.2], [mSole.id, 1], [mLining.id, 2], [mBox.id, 1]],
    LEA: [[mLeather.id, 3.4], [mSole.id, 1], [mLining.id, 2], [mBox.id, 1]], LAC: [[mLeather.id, 3.8], [mSole.id, 1], [mLining.id, 2.2], [mBox.id, 1]],
  };
  for (const p of products) for (const [materialId, q] of bom[p.def.code] ?? []) await db.bomItem.create({ data: { productId: p.id, materialId, qtyPerPair: q } });

  // ── Purchase finished goods into the central warehouse (backdated), received, billed, paid.
  console.log("  purchasing opening stock…");
  const day0 = -HISTORY - 10;
  const byProduct = new Map<string, typeof variants>();
  for (const v of variants) { if (!byProduct.has(v.productId)) byProduct.set(v.productId, []); byProduct.get(v.productId)!.push(v); }
  for (const [productId, vs] of byProduct) {
    const p = products.find((x) => x.id === productId)!;
    const startOffset = p.def.launch ? -p.def.launch - 3 : day0;
    const po = await tx((t) => createPurchaseOrderTx(t, {
      supplierId: p.def.supplierId ?? sLeather.id, locationId: cwh.id, submit: true, userId: users.inventory, at: at(startOffset, 10),
      lines: vs.map((v) => ({ variantId: v.id, description: makeSku(p.def.cat, p.def.code, p.def.colours[v.colourIdx], v.size), qty: Math.max(8, Math.round(v.pop * 9)), unitCost: v.cost, taxRate: 5 })),
    }));
    await tx((t) => setPOStatusTx(t, po.id, "approve", users.finance, at(startOffset, 12)));
    const items = await db.purchaseOrderItem.findMany({ where: { poId: po.id } });
    await tx((t) => receiveGoodsTx(t, { poId: po.id, userId: users.warehouse, at: at(startOffset + 1, 11), lines: items.map((i) => ({ poItemId: i.id, received: i.qty, rejected: 0 })) }));
    const bill = await tx((t) => recordSupplierBillTx(t, { poId: po.id, billNo: `DEMO-${po.number.slice(-5)}`, billDate: at(startOffset + 1, 15), dueDate: at(startOffset + 31, 12), userId: users.finance }));
    if (startOffset < -40) await tx((t) => paySupplierBillTx(t, { billId: bill.id, amount: bill.total, method: "BANK_TRANSFER", reference: "NEFT-DEMO", userId: users.finance, at: at(startOffset + 28, 12) }));
  }
  // A recent open PO awaiting approval, and one approved and in transit.
  const openPoVariants = variants.filter((v) => products.find((p) => p.id === v.productId)!.def.code === "SIG").slice(0, 6);
  await tx((t) => createPurchaseOrderTx(t, { supplierId: sLeather.id, locationId: cwh.id, submit: true, userId: users.inventory, notes: "Restock for wedding season", lines: openPoVariants.map((v) => ({ variantId: v.id, description: "Signature Horsebit Loafer restock", qty: 12, unitCost: v.cost, taxRate: 5 })) }));
  const rmPo = await tx((t) => createPurchaseOrderTx(t, { supplierId: sLeather.id, locationId: mfg.id, submit: true, userId: users.inventory, lines: [{ materialId: mLeather.id, description: "Full-grain leather", qty: 800, unitCost: R(180), taxRate: 12 }, { materialId: mLining.id, description: "Lining leather", qty: 400, unitCost: R(60), taxRate: 12 }] }));
  await tx((t) => setPOStatusTx(t, rmPo.id, "approve", users.finance));

  // ── Stock stores from the warehouse: opening + every 21 days top-up (replenishment workflow).
  const storeWeight: Record<string, number> = { [jln.id]: 0.9, [csn.id]: 1.2, [pun.id]: 1.1, [kop.id]: 0.8 };
  const allowedCats: Record<string, string[] | null> = { [jln.id]: null, [csn.id]: null, [pun.id]: null, [kop.id]: ["KOL", "SAN", "LOA"] };
  const sells = (storeId: string, v: (typeof variants)[number]) => !allowedCats[storeId] || allowedCats[storeId]!.includes(v.cat);
  async function replenish(storeId: string, offset: number) {
    const lines: { variantId: string; qty: number }[] = [];
    for (const v of variants) {
      if (!sells(storeId, v) || (v.launch && -v.launch > offset)) continue;
      const target = Math.max(2, Math.round(v.pop * storeWeight[storeId] * 0.9));
      const lvl = await db.stockLevel.findUnique({ where: { variantId_locationId: { variantId: v.id, locationId: storeId } } });
      const wh = await db.stockLevel.findUnique({ where: { variantId_locationId: { variantId: v.id, locationId: cwh.id } } });
      const need = Math.min(target - (lvl?.onHand ?? 0), (wh?.onHand ?? 0) - (wh?.reserved ?? 0));
      if (need > 0) lines.push({ variantId: v.id, qty: need });
    }
    if (!lines.length) return;
    const t1 = await tx((t) => createTransferTx(t, { fromLocationId: cwh.id, toLocationId: storeId, type: "REPLENISHMENT", items: lines, userId: users.franchiseMgr, at: at(offset, 10) }));
    await tx((t) => approveTransferTx(t, t1.id, null, users.inventory, at(offset, 12)));
    await tx((t) => dispatchTransferTx(t, t1.id, { trackingRef: `DEMO-LR-${Math.floor(rnd() * 90000 + 10000)}`, userId: users.warehouse, at: at(offset, 16) }));
    await tx((t) => receiveTransferTx(t, t1.id, { received: null, userId: users.cashierJln, at: at(offset + 1, 11) }));
  }

  // ── Customers (fictional)
  console.log("  customers…");
  const first = ["Aarav", "Vivaan", "Aditya", "Arjun", "Sai", "Rohan", "Kunal", "Omkar", "Pranav", "Siddharth", "Yash", "Tejas", "Nikhil", "Rahul", "Amit", "Sagar", "Vikram", "Harsh", "Mihir", "Parth", "Shubham", "Akash", "Ganesh", "Mahesh"];
  const last = ["Patil", "Deshmukh", "Jadhav", "Kulkarni", "Pawar", "Shinde", "More", "Joshi", "Gaikwad", "Chavan", "Kale", "Bhosale", "Wagh", "Salunkhe", "Mane"];
  const customers: { id: string; home: string }[] = [];
  for (let i = 1; i <= 180; i++) {
    const home = pick(stores).id;
    const c = await db.customer.create({ data: { code: `CUS-${String(i).padStart(5, "0")}`, name: `${pick(first)} ${pick(last)}`, phone: `90000${String(i).padStart(5, "0")}`, email: rnd() < 0.5 ? `customer${i}@example.com` : null, city: stores.find((s) => s.id === home)!.city, state: "Maharashtra", preferredLocationId: home, preferredSize: pick(["7", "8", "8", "9", "9", "10"]), source: pick(["WALK_IN", "WALK_IN", "INSTAGRAM", "REFERRAL", "WEBSITE"]), consentSms: rnd() < 0.6, consentWhatsapp: rnd() < 0.5, consentEmail: rnd() < 0.3, isDemo: true, tags: "demo", createdAt: at(-HISTORY - Math.floor(rnd() * 200), 12) } });
    customers.push({ id: c.id, home });
  }

  // ── Promotions & campaigns
  const diwali = await db.campaign.create({ data: { name: "Diwali Festive Offer 2026", type: "FESTIVAL", description: "10% off sitewide during Diwali week", audience: "ALL", channel: "IN_STORE", startDate: istStartOfDay("2026-11-02"), endDate: istStartOfDay("2026-11-12"), budget: R(150000), status: "COMPLETED", createdById: users.marketing, approvedById: users.corp } });
  await db.promotion.create({ data: { name: "Diwali 10% off", type: "PERCENT", value: 10, scope: "ALL", startDate: istStartOfDay("2026-11-02"), endDate: istStartOfDay("2026-11-12"), status: "APPROVED", campaignId: diwali.id } });
  const wedding = await db.campaign.create({ data: { name: "Wedding Season Loafers", type: "SEASONAL", description: "Loafers for the winter wedding season", audience: "ALL", channel: "WHATSAPP", startDate: dayStart(-10), endDate: dayStart(25), budget: R(80000), status: "APPROVED", createdById: users.marketing, approvedById: users.corp } });
  await db.promotion.create({ data: { name: "Loafers 8% off", type: "PERCENT", value: 8, scope: "CATEGORY", categoryId: cats.LOA, startDate: dayStart(-10), endDate: dayStart(25), status: "APPROVED", campaignId: wedding.id } });
  await db.promotion.create({ data: { name: "VADIV10 coupon", code: "VADIV10", type: "PERCENT", value: 10, scope: "ALL", minOrder: R(2000), maxDiscount: R(600), startDate: dayStart(-30), endDate: dayStart(60), status: "APPROVED" } });
  await db.promotion.create({ data: { name: "Republic Day ₹300 off", code: "RDAY300", type: "FIXED", value: R(300), scope: "ALL", minOrder: R(2500), startDate: istStartOfDay("2027-01-24"), endDate: istStartOfDay("2027-01-27"), status: "PENDING_APPROVAL" } });
  await db.campaign.create({ data: { name: "Win-back: lapsed customers", type: "WIN_BACK", audience: "AT_RISK", channel: "SMS", startDate: dayStart(5), endDate: dayStart(35), budget: R(20000), status: "PENDING_APPROVAL", createdById: users.marketing } });

  const festivals: [string, string, string][] = [
    ["Ganesh Chaturthi", "2026-09-14", "FESTIVAL"], ["Navratri begins", "2026-10-11", "FESTIVAL"], ["Dussehra", "2026-10-20", "FESTIVAL"], ["Diwali (Lakshmi Puja)", "2026-11-08", "FESTIVAL"],
    ["Christmas", "2026-12-25", "FESTIVAL"], ["Makar Sankranti", "2027-01-14", "FESTIVAL"], ["Republic Day", "2027-01-26", "FESTIVAL"], ["Gudi Padwa", "2027-04-07", "FESTIVAL"],
  ];
  for (const [title, d, type] of festivals) await db.event.create({ data: { title, type, startDate: istStartOfDay(d), recurring: false, description: "Dates for 2026-27 — verify each year" } });
  await db.event.create({ data: { title: "Wedding Mojari collection launch", type: "LAUNCH", startDate: dayStart(-28) } });
  await db.event.create({ data: { title: "Franchise review meeting", type: "FRANCHISE", startDate: dayStart(6) } });
  await db.event.create({ data: { title: "Q4 replenishment deadline", type: "DEADLINE", startDate: dayStart(12) } });
  await db.event.create({ data: { title: "Jalna store anniversary sale", type: "STORE", locationId: jln.id, startDate: dayStart(18) } });

  // ── Daily sales history through the real sale service
  console.log("  sales history (this takes a minute)…");
  const festivalBoost = (key: string) => {
    const d = istStartOfDay(key).getTime();
    const near = (date: string, before: number, after: number, f: number) => { const x = istStartOfDay(date).getTime(); return d >= x - before * 86400000 && d <= x + after * 86400000 ? f : 1; };
    return Math.max(near("2026-11-08", 8, 2, 2.1), near("2026-10-20", 5, 1, 1.5), near("2026-09-14", 3, 1, 1.3));
  };
  for (const s of stores) await replenish(s.id, -HISTORY - 2);
  let saleCount = 0, idem = 0;
  for (let offset = -HISTORY; offset < 0; offset++) {
    if ((offset + HISTORY) % 21 === 20) for (const s of stores) await replenish(s.id, offset);
    const key = istDateKey(dayStart(offset));
    const dow = new Date(`${key}T12:00:00+05:30`).getUTCDay();
    const weekly = dow === 0 ? 1.6 : dow === 6 ? 1.35 : dow === 2 ? 0.8 : 1;
    for (const s of stores) {
      const n = poisson(2.6 * storeWeight[s.id] * weekly * festivalBoost(key) * (1 + (offset + HISTORY) / HISTORY * 0.15));
      for (let k = 0; k < n; k++) {
        const pool = variants.filter((v) => sells(s.id, v) && !(v.launch && -v.launch > offset));
        const v1 = weighted(pool, (v) => v.pop);
        const lines = [{ variantId: v1.id, qty: 1 }];
        if (rnd() < 0.12) lines.push({ variantId: weighted(pool, (v) => v.pop).id, qty: 1 });
        const cust = rnd() < 0.55 ? weighted(customers, (c) => (c.home === s.id ? 6 : 1)) : null;
        const hour = 11 + rnd() * 9.5;
        const method = weighted(["UPI", "CASH", "DEBIT_CARD", "CREDIT_CARD"], (m) => ({ UPI: 5, CASH: 3, DEBIT_CARD: 1.2, CREDIT_CARD: 1 })[m]!);
        try {
          await tx(async (t) => {
            const q = await loadPricingLines(t, s.type, lines);
            const promo = await choosePromotion(t, s.id, at(offset, hour), null, q);
            const total = priceCart(q, { promotion: promo as PromotionRule | null }).total;
            await createSaleTx(t, { locationId: s.id, customerId: cust?.id, lines, payments: [{ method, amount: total, reference: method === "UPI" ? "DEMO-UPI" : null }], idempotencyKey: `seed-${++idem}`, userId: cashierFor[s.id], at: at(offset, hour) });
          });
          saleCount++;
        } catch (e) {
          if (!(e instanceof Error) || !/Insufficient/.test(e.message)) throw e; // stockout: lost sale (that is realistic)
        }
      }
    }
  }
  console.log(`  ${saleCount} sales created`);

  // ── Some returns
  const someSales = await db.sale.findMany({ where: { createdAt: { gte: dayStart(-60) }, customerId: { not: null } }, include: { items: true }, take: 400 });
  let r = 0;
  for (const sale of someSales) {
    if (rnd() > 0.04) continue;
    const item = sale.items[0];
    const cond = rnd() < 0.7 ? "SELLABLE" : rnd() < 0.5 ? "QUARANTINE" : "DAMAGED";
    await tx((t) => createReturnTx(t, { saleId: sale.id, items: [{ saleItemId: item.id, qty: 1, condition: cond as never }], reason: cond === "SELLABLE" ? "Size issue" : "Defective / manufacturing fault", resolution: rnd() < 0.5 ? "REFUND" : "STORE_CREDIT", refundMethod: "CASH", userId: cashierFor[sale.locationId], windowDays: 15, at: new Date(sale.createdAt.getTime() + 2 * 86400000) }));
    r++;
  }
  console.log(`  ${r} returns`);

  // ── Franchise payments (older invoices paid, recent outstanding)
  for (const inv of await db.franchiseInvoice.findMany({ where: { createdAt: { lt: dayStart(-35) } } }))
    await tx((t) => recordFranchisePaymentTx(t, { invoiceId: inv.id, amount: inv.total, method: "BANK_TRANSFER", reference: "DEMO-RTGS", userId: users.finance, at: new Date(inv.createdAt.getTime() + 25 * 86400000) }));

  // ── Expenses: monthly rent and utilities
  for (const m of [-110, -80, -50, -20]) for (const s of stores) {
    await tx((t) => recordExpenseTx(t, { locationId: s.id, category: "RENT", description: `Shop rent (${s.code})`, amount: R(s.type === "FRANCHISE_STORE" ? 55000 : 45000), paidVia: "BANK", date: at(m, 11), userId: users.finance }));
    await tx((t) => recordExpenseTx(t, { locationId: s.id, category: "UTILITIES", description: `Electricity (${s.code})`, amount: R(4000 + Math.round(rnd() * 3000)), paidVia: "BANK", date: at(m + 3, 11), userId: users.finance }));
  }

  // ── Employees, attendance, leave, payroll
  console.log("  HR…");
  const empDefs: [string, string, string, string, number, number, string | null][] = [
    ["Operations Head (demo)", "Operations Head", "Management", hq.id, 75000, 15000, null],
    ["Accountant (demo)", "Accountant", "Finance", hq.id, 32000, 5000, users.finance],
    ["HR Executive (demo)", "HR Executive", "HR", hq.id, 28000, 4000, users.hr],
    ["Warehouse Lead (demo)", "Warehouse Lead", "Warehouse", cwh.id, 22000, 3000, users.warehouse],
    ["Picker 1 (demo)", "Picker", "Warehouse", cwh.id, 15000, 2000, null],
    ["Craftsman 1 (demo)", "Craftsman", "Production", mfg.id, 18000, 2000, null],
    ["Craftsman 2 (demo)", "Craftsman", "Production", mfg.id, 18000, 2000, null],
    ["QC Inspector (demo)", "QC Inspector", "Production", mfg.id, 20000, 2500, null],
    ["Jalna Manager (demo)", "Store Manager", "Retail", jln.id, 26000, 4000, users.storeJln],
    ["Jalna Associate (demo)", "Sales Associate", "Retail", jln.id, 14000, 2000, users.cashierJln],
    ["CSN Associate 1 (demo)", "Sales Associate", "Retail", csn.id, 14500, 2000, users.cashierCsn],
    ["CSN Associate 2 (demo)", "Sales Associate", "Retail", csn.id, 14000, 2000, null],
    ["Pune Associate 1 (demo)", "Sales Associate", "Retail", pun.id, 16000, 2500, users.cashierPun],
    ["Pune Associate 2 (demo)", "Sales Associate", "Retail", pun.id, 15500, 2500, null],
    ["Kolhapur Associate (demo)", "Sales Associate", "Retail", kop.id, 13500, 2000, users.cashierKop],
  ];
  const emps: string[] = [];
  for (const [i, [name, designation, department, locationId, basic, allow, userId]] of empDefs.entries()) {
    const e = await db.employee.create({ data: { code: `EMP-${String(i + 1).padStart(4, "0")}`, name, designation, department, locationId, userId, joiningDate: addDays(new Date(), -200 - i * 30), basicSalary: R(basic), allowances: R(allow), commissionPct: department === "Retail" ? 1 : 0, phone: `900000080${String(i).padStart(1, "0")}`, bankAccount: `DEMO00000${i}`, ifsc: "DEMO0000001" } });
    emps.push(e.id);
  }
  for (let offset = -45; offset < 0; offset++) {
    const key = istDateKey(dayStart(offset));
    const dow = new Date(`${key}T12:00:00+05:30`).getUTCDay();
    for (const id of emps) {
      if (dow === 2) { await db.attendance.create({ data: { employeeId: id, date: key, status: "WEEK_OFF" } }); continue; }
      const roll = rnd();
      if (roll < 0.03) { await db.attendance.create({ data: { employeeId: id, date: key, status: "ABSENT" } }); continue; }
      const late = roll < 0.12 ? 15 + Math.floor(rnd() * 40) : 0;
      const ot = rnd() < 0.15 ? 45 + Math.floor(rnd() * 60) : 0;
      await db.attendance.create({ data: { employeeId: id, date: key, status: "PRESENT", checkIn: new Date(at(offset, 10).getTime() + (late + Math.floor(rnd() * 8)) * 60000), checkOut: new Date(at(offset, 20).getTime() + ot * 60000), lateMinutes: late, overtimeMinutes: ot } });
    }
  }
  await db.leaveRequest.create({ data: { employeeId: emps[9], type: "CASUAL", fromDate: istDateKey(dayStart(4)), toDate: istDateKey(dayStart(5)), days: 2, reason: "Family function" } });
  await db.leaveRequest.create({ data: { employeeId: emps[12], type: "SICK", fromDate: istDateKey(dayStart(1)), toDate: istDateKey(dayStart(1)), days: 1, reason: "Fever" } });
  const lastMonth = istDateKey(addDays(istStartOfDay(`${TODAY.slice(0, 7)}-01`), -1)).slice(0, 7);
  await tx((t) => generatePayrollTx(t, { month: lastMonth, locationIds: null, runLocationId: null, userId: users.hr, config: { workingDays: 26, pfPercent: 12, pfWageCap: R(15000), esiPercent: 0.75, esiGrossLimit: R(21000), professionalTax: R(200), overtimeRatePerHour: R(100) } }));

  // ── Manufacturing orders
  const sig = products.find((p) => p.def.code === "SIG")!;
  const sigVars = variants.filter((v) => v.productId === sig.id && v.colourIdx === 0);
  await tx((t) => createProductionOrderTx(t, { productId: sig.id, destinationId: cwh.id, plannedDate: dayStart(3), notes: "Wedding season top-up (demo)", userId: users.inventory, items: sigVars.map((v) => ({ variantId: v.id, qty: Math.round(v.pop * 3) })) }));

  // ── Leads
  const stages = ["NEW", "CONTACTED", "QUALIFIED", "MEETING", "PROPOSAL", "NEGOTIATION", "APPROVED", "CONVERTED", "LOST"];
  const cities = ["Nashik", "Nagpur", "Solapur", "Satara", "Latur", "Nanded", "Ahmednagar", "Sangli", "Belagavi", "Indore", "Goa", "Thane"];
  for (let i = 0; i < 14; i++) {
    const stage = stages[i % stages.length];
    await db.lead.create({ data: { number: `LEAD-${String(i + 1).padStart(4, "0")}`, name: `Prospect ${i + 1} (demo)`, company: `${cities[i % cities.length]} Footwear Ventures (demo)`, phone: `90000007${String(i).padStart(2, "0")}`, city: cities[i % cities.length], source: pick(["WEBSITE", "FRANCHISE_ENQUIRY", "REFERRAL", "EXHIBITION", "SOCIAL_MEDIA"]), type: i % 4 === 3 ? "DISTRIBUTOR" : "FRANCHISE", stage, expectedValue: R(200000 + Math.round(rnd() * 600000)), assignedToId: users.franchiseMgr, nextFollowUp: addDays(new Date(), (i % 5) - 2), requirement: "Interested in a Vadiv outlet of 400–600 sq.ft", lostReason: stage === "LOST" ? "Budget" : null } });
  }

  // ── Customer interactions
  const someCustomers = customers.slice(0, 12);
  for (const [i, c] of someCustomers.entries()) await db.customerInteraction.create({ data: { customerId: c.id, type: ["FEEDBACK", "COMPLAINT", "FOLLOW_UP", "CALL"][i % 4], subject: ["Loved the Kolhapuri fit", "Stitching came loose", "Call when size 9 tan arrives", "Asked about wedding mojari"][i % 4], status: i % 4 === 1 ? "OPEN" : "CLOSED", rating: i % 4 === 0 ? 5 : null, dueDate: i % 4 === 2 ? addDays(new Date(), 2) : null, userId: users.storeJln } });

  // ── Automation rules
  await db.automationRule.createMany({ data: [
    { name: "Low stock at stores → notify & draft replenishment", trigger: "LOW_STOCK", action: "DRAFT_REPLENISHMENT" },
    { name: "Franchise agreement expiring within 60 days", trigger: "AGREEMENT_EXPIRY", param: 60 },
    { name: "Purchase orders past expected date", trigger: "PO_OVERDUE" },
    { name: "Store month-to-date sales reached monthly target", trigger: "TARGET_ACHIEVED" },
    { name: "Lead follow-ups overdue", trigger: "FOLLOW_UP_DUE" },
    { name: "Franchise invoices overdue", trigger: "FRANCHISE_DUES_OVERDUE" },
  ] });

  // ── Forecast runs: one back-dated (for forecast-vs-actual), one current.
  console.log("  forecasts…");
  await runForecast({ asOf: dayStart(-14), userId: users.inventory, notes: "Back-dated run for accuracy tracking (demo)" });
  await runForecast({ userId: users.inventory });
  console.log("Done. Sign in with any *@vadiv.demo user — see README for the demo password.");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
