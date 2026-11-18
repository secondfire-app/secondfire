import type { AccountExportRecord } from "@rakazo/contracts";
import { KOALA_USE_ARCHIVE_KINDS } from "@rakazo/contracts";
import type { PrismaClient } from "./database/client.js";

/** Preserve provenance in bounded batches; content still passes the original tenant exporter. */
export async function* koalaUseArchiveRecords(
  db: PrismaClient,
  source: AsyncGenerator<AccountExportRecord>,
): AsyncGenerator<AccountExportRecord> {
  const attach = async (records: AccountExportRecord[]) => {
    const ids = records.filter((row) => row.type in KOALA_USE_ARCHIVE_KINDS).map((row) => row.id);
    const rows = ids.length
      ? await db.$queryRaw<
          Array<{ kind: string; itemId: string; threadId: string | null; botId: string | null }>
        >`
      SELECT kind,"itemId","sourceThreadId" AS "threadId","botId" FROM koala_use_origins
      WHERE "itemId"=ANY(${ids}::text[]) AND "chatScoped"`
      : [];
    const origins = new Map(rows.map((row) => [`${row.kind}:${row.itemId}`, row]));
    return records.map((row) => {
      const kind = KOALA_USE_ARCHIVE_KINDS[row.type as keyof typeof KOALA_USE_ARCHIVE_KINDS];
      const origin = origins.get(`${kind}:${row.id}`);
      return origin
        ? {
            ...row,
            koalaUseOrigin: {
              chatScoped: true as const,
              threadId: origin.threadId,
              botId: origin.botId,
            },
          }
        : row;
    });
  };
  let batch: AccountExportRecord[] = [];
  for await (const row of source) {
    batch.push(row);
    if (batch.length < 200) continue;
    yield* await attach(batch);
    batch = [];
  }
  if (batch.length) yield* await attach(batch);
}
