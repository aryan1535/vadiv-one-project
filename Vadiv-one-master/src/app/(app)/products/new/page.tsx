import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { ProductFields } from "../ProductForm";
import { createProductAction } from "../actions";

export default async function NewProduct() {
  await guard("products.create");
  const [categories, taxClasses, suppliers] = await Promise.all([db.category.findMany({ orderBy: { name: "asc" } }), db.taxClass.findMany(), db.supplier.findMany({ where: { active: true } })]);
  return (
    <div>
      <PageHeader title="New product" crumbs={[{ label: "Products", href: "/products" }, { label: "New" }]} subtitle="SKUs (VAD-CAT-DESIGN-COLOUR-SIZE) and Code 128 barcodes are generated for every colour × size." />
      <Card><ActionForm action={createProductAction} submitLabel="Create product & generate SKUs"><ProductFields categories={categories} taxClasses={taxClasses} suppliers={suppliers} isNew /></ActionForm></Card>
    </div>
  );
}
