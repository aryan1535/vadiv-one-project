import { guard, allowedLocationIds } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { formatINR, formatDate } from "@/lib/money";
import { userLocations } from "@/server/queries";
import { SELLING_TYPES } from "@/lib/constants";
import { openShiftAction, closeShiftAction } from "../actions";

export default async function Shifts() {
  const user = await guard("sales.view");
  const ids = await allowedLocationIds(user);
  const [mine, shifts, stores, users] = await Promise.all([
    db.cashShift.findFirst({ where: { userId: user.id, closedAt: null }, include: { location: true } }),
    db.cashShift.findMany({ where: ids ? { locationId: { in: ids } } : {}, include: { location: true }, orderBy: { openedAt: "desc" }, take: 50 }),
    userLocations(user, SELLING_TYPES), db.user.findMany({ select: { id: true, name: true } }),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader title="Cash shifts" subtitle="Open with a float, close with counted cash; differences are recorded" crumbs={[{ label: "Sales", href: "/sales" }, { label: "Cash shifts" }]} />
      <Card title={mine ? `Your open shift at ${mine.location.name} (since ${formatDate(mine.openedAt, true)})` : "Open a shift"}>
        {mine ? (
          <ActionForm action={closeShiftAction} submitLabel="Close shift" inline><input type="hidden" name="id" value={mine.id} /><input className="input w-48" name="closingCash" inputMode="decimal" placeholder="Counted cash ₹" required /></ActionForm>
        ) : (
          <ActionForm action={openShiftAction} submitLabel="Open shift" inline>
            <select className="input w-64" name="locationId">{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <input className="input w-40" name="openingCash" inputMode="decimal" placeholder="Opening float ₹" required />
          </ActionForm>
        )}
      </Card>
      <Card bodyClass="p-0">
        <Table head={["Cashier", "Store", "Opened", "Closed", "Float", "Expected", "Counted", "Difference"]}>
          {shifts.map((s) => <tr key={s.id}><td>{users.find((u) => u.id === s.userId)?.name}</td><td className="text-xs">{s.location.name}</td><td className="text-xs">{formatDate(s.openedAt, true)}</td><td className="text-xs">{formatDate(s.closedAt, true)}</td><td className="num">{formatINR(s.openingCash)}</td><td className="num">{s.expectedCash === null ? "—" : formatINR(s.expectedCash)}</td><td className="num">{s.closingCash === null ? "—" : formatINR(s.closingCash)}</td><td className={`num ${s.difference ? "font-semibold text-red-700" : ""}`}>{s.difference === null ? "—" : formatINR(s.difference)}</td></tr>)}
        </Table>
      </Card>
    </div>
  );
}
