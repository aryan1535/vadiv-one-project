"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import path from "node:path";
import crypto from "node:crypto";
import { writeFile, mkdir } from "node:fs/promises";
import { db, inTx, type Tx } from "@/server/db";
import { requirePermission } from "@/server/auth";
import { run, str, optStr, int, bool, date, type ActionState } from "@/server/action";
import { UserError } from "@/server/errors";
import { audit } from "@/server/audit";
import { rupeesToPaise } from "@/lib/money";
import { makeSku, makeBarcode } from "@/lib/sku";

async function nextBarcode(tx: Tx) {
  const c = await tx.counter.upsert({ where: { key: "BARCODE" }, create: { key: "BARCODE", value: 1 }, update: { value: { increment: 1 } } });
  return makeBarcode(c.value);
}

/** Create the colour × size variant grid; never reuses a SKU. */
async function createVariants(tx: Tx, productId: string, catCode: string, designCode: string, colours: string[], sizes: string[]) {
  let created = 0;
  for (const colour of colours) for (const size of sizes) {
    const exists = await tx.productVariant.findUnique({ where: { productId_colour_size: { productId, colour, size } } });
    if (exists) continue;
    const sku = makeSku(catCode, designCode, colour, size);
    if (await tx.productVariant.findUnique({ where: { sku } })) throw new UserError(`SKU ${sku} already exists on another product. Use a different design code.`);
    await tx.productVariant.create({ data: { productId, colour, size, sku, barcode: await nextBarcode(tx) } });
    created++;
  }
  return created;
}

const list = (s: string) => [...new Set(s.split(",").map((x) => x.trim()).filter(Boolean))];

const productSchema = z.object({
  name: z.string().min(2).max(120),
  code: z.string().regex(/^[A-Za-z0-9]{2,6}$/, "Design code: 2–6 letters/numbers"),
  categoryId: z.string().min(1, "Category is required"),
  taxClassId: z.string().min(1, "Tax class is required"),
});

function productData(fd: FormData) {
  const prices = {
    costPrice: rupeesToPaise(str(fd, "costPrice")), mrp: rupeesToPaise(str(fd, "mrp")), sellingPrice: rupeesToPaise(str(fd, "sellingPrice")),
    wholesalePrice: rupeesToPaise(str(fd, "wholesalePrice")), dealerPrice: rupeesToPaise(str(fd, "dealerPrice") || str(fd, "wholesalePrice")),
  };
  if (prices.mrp <= 0 || prices.sellingPrice <= 0) throw new UserError("MRP and selling price are required");
  if (prices.sellingPrice > prices.mrp) throw new UserError("Selling price cannot exceed MRP");
  return {
    name: str(fd, "name"), categoryId: str(fd, "categoryId"), taxClassId: str(fd, "taxClassId"), subcategory: optStr(fd, "subcategory"),
    designName: optStr(fd, "designName"), modelNumber: optStr(fd, "modelNumber"), description: optStr(fd, "description"), material: optStr(fd, "material"),
    gender: str(fd, "gender") || "MEN", collection: optStr(fd, "collection"), season: optStr(fd, "season"), style: optStr(fd, "style"),
    ...prices, discountEligible: bool(fd, "discountEligible"), supplierId: optStr(fd, "supplierId"), manufacturer: optStr(fd, "manufacturer"),
    status: str(fd, "status") || "ACTIVE", launchDate: date(fd, "launchDate"), discontinueDate: date(fd, "discontinueDate"),
    minStock: int(fd, "minStock", 2), reorderQty: int(fd, "reorderQty", 6), leadTimeDays: int(fd, "leadTimeDays", 14),
    weightGrams: int(fd, "weightGrams") || null, dimensions: optStr(fd, "dimensions"), warranty: optStr(fd, "warranty"),
  };
}

async function saveImage(fd: FormData): Promise<string | undefined> {
  const file = fd.get("image");
  if (!(file instanceof File) || file.size === 0) return undefined;
  const ext = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as Record<string, string>)[file.type];
  if (!ext) throw new UserError("Image must be JPG, PNG or WebP");
  if (file.size > 2 * 1024 * 1024) throw new UserError("Image must be under 2 MB");
  const buf = Buffer.from(await file.arrayBuffer());
  // Verify magic bytes rather than trusting the declared type.
  const sig = buf.subarray(0, 12).toString("hex");
  const ok = (ext === "jpg" && sig.startsWith("ffd8ff")) || (ext === "png" && sig.startsWith("89504e47")) || (ext === "webp" && sig.startsWith("52494646") && buf.subarray(8, 12).toString() === "WEBP");
  if (!ok) throw new UserError("File content does not match an image");
  const dir = path.join(process.cwd(), "public", "uploads", "products");
  await mkdir(dir, { recursive: true });
  const name = `${crypto.randomUUID()}.${ext}`;
  await writeFile(path.join(dir, name), buf);
  return `/uploads/products/${name}`;
}

export async function createProductAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const r = await run(async () => {
    const user = await requirePermission("products.create");
    productSchema.parse({ name: str(fd, "name"), code: str(fd, "code"), categoryId: str(fd, "categoryId"), taxClassId: str(fd, "taxClassId") });
    const colours = list(str(fd, "colours")), sizes = list(str(fd, "sizes"));
    if (!colours.length || !sizes.length) throw new UserError("Enter at least one colour and one size");
    const imageUrl = await saveImage(fd);
    const data = productData(fd);
    const p = await inTx(async (tx) => {
      const cat = await tx.category.findUniqueOrThrow({ where: { id: data.categoryId } });
      const product = await tx.product.create({ data: { ...data, code: str(fd, "code").toUpperCase(), imageUrl } });
      const n = await createVariants(tx, product.id, cat.code, product.code, colours, sizes);
      await audit(tx, user.id, "CREATE", "Product", product.id, `Created ${product.name} with ${n} SKUs`);
      return product;
    });
    id = p.id;
  }, "/products");
  if (r?.ok) redirect(`/products/${id}`);
  return r;
}

export async function updateProductAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("products.edit");
    const id = str(fd, "id");
    const before = await db.product.findUniqueOrThrow({ where: { id } });
    const imageUrl = await saveImage(fd);
    const data = productData(fd);
    await db.product.update({ where: { id }, data: { ...data, ...(imageUrl ? { imageUrl } : {}) } });
    const changed = (["mrp", "sellingPrice", "costPrice", "wholesalePrice", "status"] as const).filter((k) => before[k] !== data[k]).map((k) => `${k}: ${before[k]} → ${data[k]}`);
    await audit(db, user.id, "UPDATE", "Product", id, `Updated ${before.name}`, changed);
    return "Product saved";
  }, "/products");
}

export async function addVariantsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("products.create");
    const p = await db.product.findUniqueOrThrow({ where: { id: str(fd, "id") }, include: { category: true } });
    const n = await inTx((tx) => createVariants(tx, p.id, p.category.code, p.code, list(str(fd, "colours")), list(str(fd, "sizes"))));
    await audit(db, user.id, "CREATE", "ProductVariant", p.id, `Added ${n} SKUs to ${p.name}`);
    return n ? `Generated ${n} new SKU(s) with barcodes` : "All of those variants already exist";
  }, "/products");
}

export async function toggleVariantAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("products.edit");
    const v = await db.productVariant.findUniqueOrThrow({ where: { id: str(fd, "id") } });
    await db.productVariant.update({ where: { id: v.id }, data: { active: !v.active } });
    await audit(db, user.id, "UPDATE", "ProductVariant", v.id, `${v.active ? "Deactivated" : "Activated"} ${v.sku}`);
    return v.active ? "SKU deactivated" : "SKU activated";
  }, "/products");
}

export async function duplicateProductAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const r = await run(async () => {
    const user = await requirePermission("products.create");
    const src = await db.product.findUniqueOrThrow({ where: { id: str(fd, "id") }, include: { variants: true, category: true } });
    const code = str(fd, "code").toUpperCase();
    if (!/^[A-Z0-9]{2,6}$/.test(code)) throw new UserError("New design code: 2–6 letters/numbers");
    const { id: _id, createdAt: _c, updatedAt: _u, variants, category, ...rest } = src;
    void _id; void _c; void _u;
    const p = await inTx(async (tx) => {
      const product = await tx.product.create({ data: { ...rest, code, name: `${src.name} (copy)`, status: "DRAFT" } });
      await createVariants(tx, product.id, category.code, code, [...new Set(variants.map((v) => v.colour))], [...new Set(variants.map((v) => v.size))]);
      return product;
    });
    await audit(db, user.id, "CREATE", "Product", p.id, `Duplicated ${src.name}`);
    id = p.id;
  }, "/products");
  if (r?.ok) redirect(`/products/${id}`);
  return r;
}

export async function bulkPriceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("products.edit");
    const pctChange = Number(str(fd, "percent"));
    if (!Number.isFinite(pctChange) || pctChange < -50 || pctChange > 100) throw new UserError("Percent change must be between -50 and 100");
    const categoryId = str(fd, "categoryId");
    const products = await db.product.findMany({ where: { status: { not: "ARCHIVED" }, ...(categoryId ? { categoryId } : {}) } });
    const round = (p: number) => Math.round((p * (100 + pctChange)) / 100 / 100) * 100; // whole rupees
    await inTx(async (tx) => {
      for (const p of products) {
        const sell = round(p.sellingPrice), mrp = Math.max(round(p.mrp), sell);
        await tx.product.update({ where: { id: p.id }, data: { sellingPrice: sell, mrp } });
      }
      await audit(tx, user.id, "UPDATE", "Product", null, `Bulk price change ${pctChange}% on ${products.length} products`);
    });
    return `Updated prices on ${products.length} products`;
  }, "/products");
}

export async function saveCategoryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("products.manage");
    const code = str(fd, "code").toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) throw new UserError("Category code must be 3 letters");
    const c = await db.category.create({ data: { name: str(fd, "name"), code } });
    await audit(db, user.id, "CREATE", "Category", c.id, `Category ${c.name}`);
    return "Category added";
  }, "/products/categories");
}

export async function saveTaxClassAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("products.manage");
    const data = { name: str(fd, "name"), hsnCode: optStr(fd, "hsnCode"), rateLow: int(fd, "rateLow"), rateHigh: int(fd, "rateHigh"), threshold: rupeesToPaise(str(fd, "threshold")), note: optStr(fd, "note") };
    if ([data.rateLow, data.rateHigh].some((r) => r < 0 || r > 40)) throw new UserError("GST rates must be between 0 and 40");
    const id = str(fd, "id");
    if (id) await db.taxClass.update({ where: { id }, data }); else await db.taxClass.create({ data });
    await audit(db, user.id, id ? "UPDATE" : "CREATE", "TaxClass", id || null, `Tax class ${data.name}: ${data.rateLow}%/${data.rateHigh}% at ₹${data.threshold / 100}`);
    return "Tax class saved";
  }, "/products/categories");
}

/** CSV import: one row per variant. Columns: name,code,category_code,colour,size,mrp,selling_price,cost_price,wholesale_price,material */
export async function importProductsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("products.create");
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new UserError("Choose a CSV file");
    if (file.size > 1024 * 1024) throw new UserError("CSV must be under 1 MB");
    const rows = (await file.text()).split(/\r?\n/).filter((l) => l.trim());
    const header = rows.shift()!.split(",").map((h) => h.trim().toLowerCase());
    const need = ["name", "code", "category_code", "colour", "size", "mrp", "selling_price", "cost_price", "wholesale_price"];
    for (const n of need) if (!header.includes(n)) throw new UserError(`Missing column: ${n}`);
    const tax = await db.taxClass.findFirst({ orderBy: { name: "asc" } });
    if (!tax) throw new UserError("Create a tax class first");
    let products = 0, skus = 0;
    await inTx(async (tx) => {
      for (const [i, line] of rows.entries()) {
        const cells = line.split(",").map((c) => c.trim());
        const get = (k: string) => cells[header.indexOf(k)] ?? "";
        const cat = await tx.category.findUnique({ where: { code: get("category_code").toUpperCase() } });
        if (!cat) throw new UserError(`Row ${i + 2}: unknown category code ${get("category_code")}`);
        const code = get("code").toUpperCase();
        let p = await tx.product.findUnique({ where: { code } });
        if (!p) {
          p = await tx.product.create({ data: { name: get("name"), code, categoryId: cat.id, taxClassId: tax.id, material: get("material") || null, mrp: rupeesToPaise(get("mrp")), sellingPrice: rupeesToPaise(get("selling_price")), costPrice: rupeesToPaise(get("cost_price")), wholesalePrice: rupeesToPaise(get("wholesale_price")), dealerPrice: rupeesToPaise(get("wholesale_price")) } });
          products++;
        }
        skus += await createVariants(tx, p.id, cat.code, p.code, [get("colour")], [get("size")]);
      }
      await audit(tx, user.id, "IMPORT", "Product", null, `CSV import: ${products} products, ${skus} SKUs`);
    });
    return `Imported ${products} new products and ${skus} new SKUs`;
  }, "/products");
}
