import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { CustomerFields } from "../../CustomerForm";
import { saveCustomerAction } from "../../actions";

export default async function NewCustomer() {
  await guard("crm.create");
  const locations = await db.location.findMany({ where: { type: { in: ["COMPANY_STORE", "FRANCHISE_STORE"] } } });
  return (
    <div>
      <PageHeader title="New customer" crumbs={[{ label: "CRM", href: "/crm" }, { label: "Customers", href: "/crm/customers" }, { label: "New" }]} subtitle="Duplicate phone numbers are blocked automatically." />
      <Card><ActionForm action={saveCustomerAction} submitLabel="Create customer"><CustomerFields locations={locations} /></ActionForm></Card>
    </div>
  );
}
