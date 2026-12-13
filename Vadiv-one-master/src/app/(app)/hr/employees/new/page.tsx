import { guard, can } from "@/server/auth";
import { db } from "@/server/db";
import { userLocations } from "@/server/queries";
import { PageHeader, Card } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { EmployeeFields } from "../../EmployeeFields";
import { saveEmployeeAction } from "../../actions";

export default async function NewEmployee() {
  const user = await guard("hr.create");
  const [locations, users] = await Promise.all([userLocations(user), db.user.findMany({ where: { employee: null, active: true }, select: { id: true, name: true, email: true } })]);
  return (
    <div>
      <PageHeader title="Add employee" crumbs={[{ label: "HR", href: "/hr" }, { label: "New" }]} />
      <Card><ActionForm action={saveEmployeeAction} submitLabel="Create employee"><EmployeeFields locations={locations} users={users} showPay={can(user, "payroll.create")} /></ActionForm></Card>
    </div>
  );
}
