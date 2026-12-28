import { deadlineSignal } from "@secondfire/core";
import type { MemoryConnection, MemoryDependencies } from "./organization-memory.js";

export function withArkbrainPersonData<T>(
  db: MemoryDependencies["prisma"],
  { tenant_id }: Pick<MemoryConnection, "tenant_id">,
  personId: string,
  signal: AbortSignal,
  operation: (signal: AbortSignal) => Promise<T>,
) {
  const timeout = 300_000;
  const deadline = deadlineSignal(timeout - 5_000, signal);
  const key = `arkbrain-person-data:${tenant_id}:${personId}`;
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text AS lock`;
      deadline.throwIfAborted();
      return operation(deadline);
    },
    { timeout },
  );
}
