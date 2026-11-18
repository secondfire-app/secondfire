import type { Prisma, PrismaClient } from "./database/client.js";
import { contentEncryptionOf } from "./encryption/content-encryption.js";
import type { KoalaAccessScope } from "./koala-access.js";

/**
 * Compacted history has the original Thread encryption location and keys. Only its physical
 * storage changes: readers of a partial history must never receive its older derived content.
 * A worker supplies the initiating person even when its database context is system.
 */
export async function koalaLoadChatSummaries<T extends { id: string }>(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  threads: T[],
  scope?: KoalaAccessScope,
  options: { requireFullHistory?: boolean } = {},
): Promise<Array<T & { historyCompactionSummary: string | null }>> {
  if (!threads.length) return [];
  const rows = await db.$queryRaw<
    Array<{ id: string; userId: string; spaceId: string; historyCompactionSummary: string | null }>
  >`
    SELECT t.id,t."userId",t."spaceId",COALESCE(s.summary,t."historyCompactionSummary") AS "historyCompactionSummary"
    FROM threads t LEFT JOIN koala_chats_summaries s ON s."threadId"=t.id
    WHERE t.id=ANY(${threads.map((row) => row.id)}::text[])
      AND (${scope?.userId ?? null}::text IS NULL OR (t."spaceId"=${scope?.spaceId ?? null}
        AND t.id IN (SELECT thread_id FROM koala_chats_access_rows(${scope?.userId ?? null}) WHERE full_history)))`;
  await contentEncryptionOf(db as PrismaClient)?.openRows("Thread", rows);
  const summaries = new Map(rows.map((row) => [row.id, row.historyCompactionSummary]));
  return threads
    .filter((thread) => !options.requireFullHistory || summaries.has(thread.id))
    .map((thread) => ({
      ...thread,
      historyCompactionSummary: summaries.get(thread.id) ?? null,
    }));
}

/** Activity remains the primary on export; personal histories retain their private destinations. */
export async function koalaArchiveChatThreads<T extends { id: string; isPrimary: boolean }>(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  threads: T[],
) {
  return koalaLoadChatSummaries(db, threads);
}
