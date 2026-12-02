import type { AdapterContext } from "@rakazo/adapter-kit";
import type { KoalaUseOrigin, PrismaClient } from "@rakazo/db";
import { koalaUseMetadata, koalaUseOrigin, koalaUseVisibleIds } from "@rakazo/db";

/** The worker runs as system, so attachment queries need their own current-reader filter. */
export async function koalaUseAttachmentIds(
  db: PrismaClient,
  context: AdapterContext,
  ids: string[],
) {
  if (!context.runId) return ids;
  return koalaUseVisibleIds(db, "artifact", context, ids);
}
/** Restore only a registered attachment from a readable message. An old disk path never proves ownership. */
export async function koalaVerifiedAttachmentIds(
  db: PrismaClient,
  context: AdapterContext,
  ids: string[],
) {
  if (!ids.length || !context.runId) return [];
  const visible = await koalaUseAttachmentIds(db, context, ids);
  if (!visible.length) return [];
  return koalaUseMetadata(db, async () => {
    const rows = await db.$queryRaw<{ id: string }[]>`WITH current_run AS (
      SELECT r."threadId" FROM runs r WHERE r.id=${context.runId}
        AND r."userId"=${context.userId} AND r."spaceId"=${context.spaceId} AND r."botId"=${context.botId}
    ), messages_allowed AS (
      SELECT m.id,m.blocks FROM current_run r JOIN messages m ON m."threadId"=r."threadId"
      WHERE EXISTS (SELECT 1 FROM koala_levels_audience(${context.spaceId},r."threadId") a WHERE a.person=${context.userId})
      AND NOT EXISTS (SELECT 1 FROM koala_levels_audience(${context.spaceId},r."threadId") a
        LEFT JOIN LATERAL koala_chats_access_rows(a.person) aa ON aa.thread_id=r."threadId"
        WHERE aa.thread_id IS NULL OR (NOT aa.full_history AND m."createdAt"<koala_chats_privacy_since(${context.spaceId},a.person)))
    ) SELECT a.id FROM artifacts a WHERE a.id=ANY(${visible}::text[]) AND a."spaceId"=${context.spaceId}
      AND EXISTS (SELECT 1 FROM messages_allowed m WHERE m.blocks @> jsonb_build_array(jsonb_build_object('artifactId',a.id,'kind','file'))
        OR m.blocks @> jsonb_build_array(jsonb_build_object('artifactId',a.id,'kind','image')))`;
    return rows.map((row) => row.id);
  });
}
export async function koalaUseAttachmentOrigin(
  db: PrismaClient,
  context: AdapterContext,
  artifactId: string,
) {
  if (!context.runId) return null;
  const origin = await koalaUseOrigin(db, context);
  const [source] = await koalaUseMetadata(
    db,
    () => db.$queryRaw<Array<KoalaUseOrigin & { readable: boolean }>>`
    SELECT o."spaceId",o."botId",o."sourceThreadId",o."sourceRunId",o."chatScoped",
      (NOT o."chatScoped" OR (${origin?.personal ?? false} AND o."sourceThreadId" IN
        (SELECT koala_levels_private_sources(${context.spaceId},${context.userId},${origin?.sourceThreadId ?? null})))) AS readable
    FROM koala_use_origins o WHERE o.kind='artifact' AND o."itemId"=${artifactId} AND o."spaceId"=${context.spaceId}`,
  );
  if (source && !source.readable) throw new Error("File not found");
  return source ?? null;
}
/** A private attachment read from a common chat still needs that chat's private file compartment. */
export async function koalaUseAttachmentPath(
  db: PrismaClient,
  context: AdapterContext,
  artifactId: string,
  relative: string,
) {
  if (!context.runId) return relative;
  const source = await koalaUseAttachmentOrigin(db, context, artifactId);
  const current = await koalaUseOrigin(db, context);
  return source?.chatScoped && !current?.chatScoped ? `chat/${relative}` : relative;
}
