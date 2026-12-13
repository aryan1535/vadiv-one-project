import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { FranchiseFields } from "../FranchiseForm";
import { createFranchiseAction } from "../actions";

export default async function NewFranchise() {
  await guard("franchise.create");
  const regions = await db.region.findMany();
  return (
    <div>
      <PageHeader title="Onboard franchise" subtitle="Starts at Application; the store location is created automatically when the franchise is set Active." crumbs={[{ label: "Franchise", href: "/franchise" }, { label: "New" }]} />
      <Card><ActionForm action={createFranchiseAction} submitLabel="Create application"><FranchiseFields regions={regions} isNew /></ActionForm></Card>
    </div>
  );
}
