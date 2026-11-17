import type { AdapterContext } from "@rakazo/adapter-kit";
import type { KoalaUseOrigin, PrismaClient } from "@rakazo/db";
import { koalaUseHiddenItems, koalaUseMetadata, koalaUseOrigin } from "@rakazo/db";

/** The worker runs as system, so attachment queries need their own current-reader filter. */
export async function koalaUseAttachmentIds(
  db: PrismaClient,
  context: AdapterContext,
  ids: string[],
) {
  if (!context.runId) return ids;
  const hidden = new Set(await koalaUseHiddenItems(db, "artifact", context));
  return ids.filter((id) => !hidden.has(id));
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
        (SELECT koala_use_full_threads(${context.userId})))) AS readable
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
