import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";

export function unrestrictedMemoryThreadSql(threadId: Prisma.Sql): Prisma.Sql {
  if (process.env.KOALA_PILOT !== "1") return Prisma.sql`TRUE`;
  return Prisma.sql`NOT EXISTS (
    SELECT 1 FROM koala_restricted_memory_threads WHERE thread_id = ${threadId}
  )`;
}

export async function restrictedMemoryThreadIds(
  prisma: Pick<PrismaClient, "$queryRaw">,
  threadIds: string[],
) {
  if (process.env.KOALA_PILOT !== "1" || !threadIds.length) return new Set<string>();
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT thread_id AS id FROM koala_restricted_memory_threads
    WHERE thread_id = ANY(${threadIds}::text[])
  `;
  return new Set(rows.map(({ id }) => id));
}

export async function redactRestrictedThreadPreviews<
  T extends { threadId: string; blocks: unknown },
>(prisma: Pick<PrismaClient, "$queryRaw">, rows: T[]) {
  const restricted = await restrictedMemoryThreadIds(prisma, [
    ...new Set(rows.map((row) => row.threadId)),
  ]);
  return rows.map((row) => (restricted.has(row.threadId) ? { ...row, blocks: [] } : row));
}
