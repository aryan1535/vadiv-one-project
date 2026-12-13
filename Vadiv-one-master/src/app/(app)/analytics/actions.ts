"use server";
import { db, inTx } from "@/server/db";
import { requirePermission, assertLocationAccess } from "@/server/auth";
import { run, str, type ActionState } from "@/server/action";
import { UserError } from "@/server/errors";
import { audit } from "@/server/audit";
import { runForecast } from "@/server/services/forecasting";
import { createTransferTx } from "@/server/services/transfers";

export async function runForecastAction(_: ActionState, _fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("analytics.create");
    const t0 = Date.now();
    const r = await runForecast({ userId: user.id, notes: "Manual run" });
    await audit(db, user.id, "CREATE", "ForecastRun", r.run.id, `Forecast run: ${r.count} rows`);
    return `Forecast generated: ${r.count} SKU-location rows in ${((Date.now() - t0) / 1000).toFixed(1)}s`;
  }, ["/analytics", "/"]);
}

/** Turn the latest forecast suggestions for one store into a replenishment request (still needs approval). */
export async function replenishFromForecastAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requirePermission("inventory.create");
    const locationId = str(fd, "locationId");
    await assertLocationAccess(user, locationId);
    const ids = fd.getAll("variantId").map(String);
    if (!ids.length) throw new UserError("Tick at least one SKU");
    const latest = await db.forecastRun.findFirst({ orderBy: { createdAt: "desc" } });
    if (!latest) throw new UserError("Run a forecast first");
    const rows = await db.forecastItem.findMany({ where: { runId: latest.id, locationId, variantId: { in: ids }, suggestedQty: { gt: 0 } } });
    const wh = await db.location.findFirst({ where: { type: "CENTRAL_WAREHOUSE", status: "ACTIVE" } });
    if (!wh) throw new UserError("No central warehouse configured");
    const t = await inTx((tx) => createTransferTx(tx, { fromLocationId: wh.id, toLocationId: locationId, type: "REPLENISHMENT", items: rows.map((r) => ({ variantId: r.variantId, qty: r.suggestedQty })), notes: `From forecast ${latest.modelVersion} (${latest.asOf.toISOString().slice(0, 10)})`, userId: user.id }));
    return `Replenishment request ${t.number} created for approval`;
  }, ["/analytics", "/inventory"]);
}
