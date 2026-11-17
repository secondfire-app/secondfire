import type { Prisma, PrismaClient } from "./client.js";
import { koalaUseIsApprovedCommon } from "./koala-use-common.js";
import { koalaUseExplicitMemoryPath } from "./koala-use-memory-paths.js";
import { koalaUseMetadata } from "./koala-use-metadata.js";

export type KoalaUseContext = {
  spaceId: string;
  userId: string;
  botId?: string;
  runId?: string;
};
export type KoalaUseOrigin = {
  spaceId: string;
  botId: string;
  sourceThreadId: string;
  sourceRunId: string;
  personal: boolean;
  chatScoped: boolean;
  fileGeneration?: number;
};
type Database = Pick<PrismaClient, "$queryRaw"> | Pick<Prisma.TransactionClient, "$queryRaw">;

/** Re-read the origin on every operation; an automatic run never inherits its creator's chats. */
export async function koalaUseOrigin(
  db: Database,
  context: KoalaUseContext,
  forWrite = false,
): Promise<KoalaUseOrigin | null> {
  if (!context.runId) return null;
  if (forWrite)
    await db.$queryRaw`
    SELECT t.id /* koala_use_lock_origin */ FROM threads t JOIN runs r ON r."threadId"=t.id
    WHERE r.id=${context.runId} AND r."spaceId"=${context.spaceId} AND r."userId"=${context.userId}
    FOR SHARE OF t`;

  const [row] = await db.$queryRaw<KoalaUseOrigin[]>`
    SELECT r."spaceId",r."botId",r."threadId" AS "sourceThreadId",r.id AS "sourceRunId",
      t."historyCompactionGeneration" AS "fileGeneration",
      (r.trigger IN ('user','resume','reaction','follow_up','media','purchase','cloud_agent','call_end','skill')
        AND m.role='user' AND m."threadId"=r."threadId" AND m."authorUserId"=r."userId") IS TRUE AS personal,
      (r.trigger NOT IN ('routine','webhook','messaging','created','tickets','bot_message','spawn','helper','helper_result')
        AND koala_use_thread_private(t.id)) AS "chatScoped"
    FROM runs r JOIN threads t ON t.id=r."threadId"
    LEFT JOIN messages m ON m.id=r."sourceMessageId"
    WHERE r.id=${context.runId} AND r."spaceId"=${context.spaceId} AND r."userId"=${context.userId}
      AND (${context.botId ?? null}::text IS NULL OR r."botId"=${context.botId ?? null})`;
  if (!row) throw new Error("Resource not found");
  if (forWrite && row.chatScoped) {
    // A cleared source message revokes a stale writer after the thread lock is acquired.
    if (!row.personal) throw new Error("Resource not found");
    const [access] = await db.$queryRaw<Array<{ allowed: boolean }>>`
      SELECT ${row.sourceThreadId} IN (SELECT koala_use_full_threads(${context.userId})) AS allowed`;
    if (access?.allowed !== true) throw new Error("Resource not found");
  }
  return koalaUseIsApprovedCommon(context.runId) ? { ...row, chatScoped: false } : row;
}

/** Compaction runs without a Run row and must never export a private conversation summary. */
export async function koalaUsePrivateThread(db: Database, threadId: string) {
  const [row] = await db.$queryRaw<
    Array<{ private: boolean }>
  >`SELECT koala_use_thread_private(${threadId}) AS private`;
  return row?.private !== false;
}

/** Absence of an origin is intentionally common for data installed before this migration. */
export async function koalaUseHiddenItems(db: Database, kind: string, context: KoalaUseContext) {
  const origin = await koalaUseOrigin(db, context);
  const hidden = await db.$queryRaw<Array<{ id: string }>>`
    SELECT koala_use_hidden_items(${kind},${context.spaceId},${context.userId},${origin?.personal ?? !context.runId}) AS id`;
  return hidden.map((row) => row.id);
}

/** Call in the same transaction that creates the resource; its original ownership never drifts. */
export async function koalaUseRecordOrigin(
  db: Database,
  kind: string,
  itemId: string,
  origin: KoalaUseOrigin | null,
) {
  if (!origin) return;
  await koalaUseMetadata(
    db,
    () => db.$queryRaw`
    INSERT INTO koala_use_origins (kind,"itemId","spaceId","botId","sourceThreadId","sourceRunId","chatScoped")
    VALUES (${kind},${itemId},${origin.spaceId},${origin.botId},${origin.sourceThreadId},${origin.sourceRunId},${origin.chatScoped})
    ON CONFLICT (kind,"itemId") DO NOTHING`,
  );
}

/** A reserved path separates documents without changing the original table's unique key. */
export function koalaUseMemoryPath(path: string, origin: KoalaUseOrigin | null) {
  const explicit = koalaUseExplicitMemoryPath(path);
  if (explicit !== undefined) return explicit;
  if (!origin?.chatScoped || path === "RULES.md") return path;
  return `koala-use/${Buffer.from(origin.sourceThreadId).toString("base64url")}/${path}`;
}
