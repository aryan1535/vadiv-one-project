import { PrismaClient, Prisma } from "@prisma/client";

const g = globalThis as unknown as { prisma?: PrismaClient };

export const db: PrismaClient = g.prisma ?? new PrismaClient({ log: ["warn", "error"] });
if (process.env.NODE_ENV !== "production") g.prisma = db;

export type Tx = Prisma.TransactionClient;

/** Run fn in a database transaction. SQLite serialises writers, so stock updates cannot interleave. */
export function inTx<T>(fn: (tx: Tx) => Promise<T>, timeout = 20000): Promise<T> {
  return db.$transaction(fn, { timeout, maxWait: 10000 });
}
