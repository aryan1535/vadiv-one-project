import type { Tx } from "./db";
import { db } from "./db";

export async function audit(
  client: Tx | typeof db,
  userId: string | null | undefined,
  action: string,
  entity: string,
  entityId: string | null,
  summary: string,
  data?: unknown,
) {
  await client.auditLog.create({
    data: { userId: userId ?? null, action, entity, entityId, summary, data: data === undefined ? null : JSON.stringify(data) },
  });
}
