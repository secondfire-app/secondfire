import type { Prisma, PrismaClient } from "./database/client.js";
import { koalaUseIsApprovedCommon } from "./koala-use-common.js";
import { koalaUseExplicitMemoryPath } from "./koala-use-memory-paths.js";
import { koalaUseMetadata } from "./koala-use-metadata.js";
import { koalaUseOperationMemo } from "./koala-use-operation.js";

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
  solo?: boolean;
  internalAudience?: boolean;
  hasPrivateData?: boolean;
};
type Database = Pick<PrismaClient, "$queryRaw"> | Pick<Prisma.TransactionClient, "$queryRaw">;

/** Re-read the origin on every operation; an automatic run never inherits its creator's chats. */
export async function koalaUseOrigin(
  db: Database,
  context: KoalaUseContext,
  forWrite: boolean | "if-readable" = false,
): Promise<KoalaUseOrigin | null> {
  if (!context.runId) return null;
  if (forWrite)
    await db.$queryRaw`
    SELECT t.id /* koala_use_lock_origin */ FROM threads t JOIN runs r ON r."threadId"=t.id
    WHERE r.id=${context.runId} AND r."spaceId"=${context.spaceId} AND r."userId"=${context.userId}
    FOR SHARE OF t`;

  const [row] = await koalaUseOperationMemo(
    db,
    `origin:${context.spaceId}:${context.userId}:${context.runId}`,
    () =>
      koalaUseMetadata(
        db,
        () => db.$queryRaw<KoalaUseOrigin[]>`
    SELECT r."spaceId",r."botId",r."threadId" AS "sourceThreadId",r.id AS "sourceRunId",
      t."historyCompactionGeneration" AS "fileGeneration",
      (SELECT COALESCE(bool_and(a.internal),false) AND COALESCE(bool_or(a.person=r."userId"),false)
       FROM koala_levels_audience(r."spaceId",r."threadId") a) AS "internalAudience",
      (SELECT count(*)=1 FROM space_members sm WHERE sm."spaceId"=r."spaceId") AS solo,
      EXISTS (SELECT 1 FROM koala_use_origins o WHERE o."spaceId"=r."spaceId" AND o."chatScoped") AS "hasPrivateData",
      (r.trigger IN ('user','resume','reaction','follow_up','media','purchase','cloud_agent','call_end','skill')
        AND m.role='user' AND m."threadId"=r."threadId" AND m."authorUserId"=r."userId") IS TRUE AS personal,
      (r.trigger NOT IN ('routine','webhook','messaging','created','tickets','bot_message','spawn','helper','helper_result')
        AND koala_use_thread_private(t.id)) AS "chatScoped"
    FROM runs r JOIN threads t ON t.id=r."threadId"
    LEFT JOIN koala_use_wake_origins w ON w."runId"=r.id
    LEFT JOIN messages m ON m.id=CASE WHEN r.trigger IN ('call_end','media','purchase','cloud_agent')
      THEN w."sourceMessageId" ELSE r."sourceMessageId" END
    WHERE r.id=${context.runId} AND r."spaceId"=${context.spaceId} AND r."userId"=${context.userId}
      AND (${context.botId ?? null}::text IS NULL OR r."botId"=${context.botId ?? null})`,
      ),
    !forWrite,
  );
  if (!row || (context.botId && row.botId !== context.botId)) {
    if (forWrite === "if-readable") return null;
    throw new Error("Resource not found");
  }
  if (forWrite && row.chatScoped) {
    // A cleared source message revokes a stale writer after the thread lock is acquired.
    if (!row.personal) {
      if (forWrite === "if-readable") return null;
      throw new Error("Resource not found");
    }
    const [access] = await db.$queryRaw<Array<{ allowed: boolean }>>`
      SELECT ${row.sourceThreadId} IN (SELECT koala_use_full_threads(${context.userId})) AS allowed`;
    if (access?.allowed !== true) {
      if (forWrite === "if-readable") return null;
      throw new Error("Resource not found");
    }
  }
  return koalaUseIsApprovedCommon(context.runId) ? { ...row, chatScoped: false } : row;
}

/**
 * Koala fork, attività riservata (24/11/2026): some member of the space cannot read the run's
 * chat. The database may still call that chat common (the activity chat of an agent, whoever sees
 * it): what is said there is read by few, and handing it to the whole company needs a person.
 *
 * A chat of Koala or an activity chat is read by who has its whole history
 * (`koala_use_full_threads`); any other thread by who may see it (`koala_can_see_thread`).
 */
export async function koalaUseNarrowAudience(db: Database, context: KoalaUseContext) {
  if (!context.runId) return false;
  // Read again on every call: a grant given or taken while a person decides must count.
  const [row] = await koalaUseMetadata(
    db,
    () => db.$queryRaw<Array<{ narrow: boolean }>>`
    WITH chat AS (
      SELECT r."spaceId",t.id,
        (t."isPrimary" OR EXISTS (SELECT 1 FROM koala_chats c WHERE c."threadId"=t.id)) AS managed
      FROM runs r JOIN threads t ON t.id=r."threadId"
      WHERE r.id=${context.runId} AND r."spaceId"=${context.spaceId} AND r."userId"=${context.userId}
    ) SELECT EXISTS (
      SELECT 1 FROM chat c JOIN space_members m ON m."spaceId"=c."spaceId"
      WHERE CASE WHEN c.managed THEN c.id NOT IN (SELECT koala_use_full_threads(m."userId"))
        ELSE NOT koala_can_see_thread(c.id,m."userId") END
    ) AS narrow`,
  );
  return row?.narrow === true;
}

/** Compaction runs without a Run row and must never export a private conversation summary. */
export async function koalaUsePrivateThread(db: Database, threadId: string) {
  const [row] = await db.$queryRaw<
    Array<{ private: boolean }>
  >`SELECT koala_use_thread_private(${threadId}) AS private`;
  return row?.private !== false;
}

/** Filter only requested IDs in SQL, without downloading a space's hidden resource identifiers. */
export async function koalaUseVisibleIds(
  db: Database,
  kind: string,
  context: KoalaUseContext,
  ids: string[],
) {
  if (!ids.length) return [];
  const origin = await koalaUseOrigin(db, context);
  if (kind === "memory" && origin && !origin.internalAudience) return [];
  const visible = await koalaUseMetadata(
    db,
    () => db.$queryRaw<Array<{ id: string }>>`
    SELECT requested.id FROM unnest(${ids}::text[]) requested(id)
    WHERE NOT EXISTS (SELECT 1 FROM koala_use_origins o
      WHERE o.kind=${kind} AND o."itemId"=requested.id AND o."spaceId"=${context.spaceId} AND o."chatScoped"
        AND (NOT ${origin?.personal ?? !context.runId} OR o."sourceThreadId" IS NULL
          OR o."sourceThreadId" NOT IN (
            SELECT id FROM koala_levels_private_sources(${context.spaceId},${context.userId},${origin?.sourceThreadId ?? null}) id WHERE ${Boolean(origin)}
            UNION ALL SELECT id FROM koala_use_full_threads(${context.userId}) id WHERE ${!origin})))`,
  );
  return visible.map((row) => row.id);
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
