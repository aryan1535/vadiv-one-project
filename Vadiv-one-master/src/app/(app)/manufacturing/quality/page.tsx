import Link from "next/link";
import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { PageHeader, Card, Table, Stat } from "@/components/ui";
import { formatDate } from "@/lib/money";

export default async function Quality() {
  await guard("manufacturing.view");
  const qs = await db.qualityInspection.findMany({ include: { order: { include: { product: true } } }, orderBy: { createdAt: "desc" }, take: 100 });
  const tot = (stage: string) => { const x = qs.filter((q) => q.stage === stage); const i = x.reduce((a, q) => a + q.inspected, 0); return { i, r: x.reduce((a, q) => a + q.rejected, 0) }; };
  const fin = tot("FINAL"), inc = tot("INCOMING");
  const returnsDefect = await db.returnItem.count({ where: { ret: { reason: { contains: "Defective" } } } });
  return (
    <div className="space-y-4">
      <PageHeader title="Quality" subtitle="Incoming (supplier) and final (production) inspections" crumbs={[{ label: "Manufacturing", href: "/manufacturing" }, { label: "Quality" }]} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Final QC inspected" value={fin.i} hint={`${fin.i ? ((fin.r / fin.i) * 100).toFixed(1) : 0}% rejected`} />
        <Stat label="Incoming QC inspected" value={inc.i} hint={`${inc.i ? ((inc.r / inc.i) * 100).toFixed(1) : 0}% rejected`} />
        <Stat label="Customer returns for defects" value={returnsDefect} hint="lines, all time" href="/sales/returns" />
        <Stat label="Inspections recorded" value={qs.length} />
      </div>
      <Card bodyClass="p-0">
        <Table head={["Date", "Stage", "Reference", "Inspected", "Passed", "Rejected", "Rate", "Defects"]}>
          {qs.map((q) => <tr key={q.id}><td className="text-xs">{formatDate(q.createdAt)}</td><td>{q.stage}</td><td>{q.order ? <Link className="link text-xs" href={`/manufacturing/orders/${q.order.id}`}>{q.order.number} · {q.order.product.name}</Link> : <span className="font-mono text-xs">{q.grnNumber}</span>}</td><td className="num">{q.inspected}</td><td className="num">{q.passed}</td><td className="num">{q.rejected}</td><td className="num">{q.inspected ? `${((q.rejected / q.inspected) * 100).toFixed(1)}%` : "—"}</td><td className="text-xs">{q.defects}</td></tr>)}
        </Table>
      </Card>
    </div>
  );
}
