import { AsyncLocalStorage } from "node:async_hooks";
import type { Prisma, PrismaClient } from "./database/client.js";
import { koalaText } from "./encryption/koala-text.js";
import { koalaUseMetadata } from "./koala-use-metadata.js";
import type { KoalaUseContext } from "./koala-use-origin.js";
import { koalaUseOrigin } from "./koala-use-origin.js";

type Database = Pick<PrismaClient, "$queryRaw">;
export type KoalaUseEditKind = "scratchpad" | "ticket";
export type KoalaUseEditAudience = {
  requiresConsent: boolean;
  common: boolean;
  sourceThreadId: string | null;
  title: string | null;
};
const approvedEdit = new AsyncLocalStorage<{
  runId: string;
  kind: string;
  id: string;
  version: string;
}>();
export const KOALA_USE_EDIT_CONSENT_REQUIRED =
  "This change needs the person's approval. Nothing changed.";
export const KOALA_USE_PRIVATE_ASSIGNMENT =
  "A private ticket cannot be assigned to another agent. Make it common with approval first.";

/** This scope is server-only and is entered only after claiming the existing human approval. */
export function koalaUseApprovedEdit<T>(
  runId: string,
  kind: string,
  id: string,
  version: string,
  action: () => Promise<T>,
) {
  return approvedEdit.run({ runId, kind, id, version }, action);
}

export function koalaUseEditVersion(runId: string, kind: string, id: string) {
  const grant = approvedEdit.getStore();
  return grant?.runId === runId && grant.kind === kind && grant.id === id
    ? grant.version
    : undefined;
}

export function koalaUseEditApproved(runId: string, kind: string, id: string, version: string) {
  const grant = approvedEdit.getStore();
  return (
    grant?.runId === runId && grant.kind === kind && grant.id === id && grant.version === version
  );
}

/** Compare full-reader sets, without exposing their identities to the model or the card. */
export async function koalaUseEditAudience(
  db: Database,
  context: KoalaUseContext,
  item: { kind: string; id: string; botIds: string[]; nextBotIds?: string[] },
): Promise<KoalaUseEditAudience> {
  const current = await koalaUseOrigin(db, context);
  const [source] = await koalaUseMetadata(
    db,
    () => db.$queryRaw<
      Array<{
        chatScoped: boolean;
        sourceThreadId: string | null;
        title: string | null;
        readable: boolean;
      }>
    >`
    SELECT o."chatScoped",o."sourceThreadId",c.title,
      o."sourceThreadId" IN (SELECT koala_use_full_threads(${context.userId})) AS readable
    FROM koala_use_origins o LEFT JOIN koala_chats c ON c."threadId"=o."sourceThreadId"
    WHERE o.kind=${item.kind} AND o."itemId"=${item.id} AND o."spaceId"=${context.spaceId}`,
  );
  if (source?.chatScoped && (!current?.personal || source.readable !== true))
    throw new Error("Resource not found");
  const sourceThreadId = source?.chatScoped ? source.sourceThreadId : null;
  const audience = {
    common: !source?.chatScoped,
    sourceThreadId,
    title:
      sourceThreadId && source
        ? await koalaText(db, "koala_chats", sourceThreadId, context.spaceId).open(
            "title",
            source.title,
          )
        : null,
  };
  if (!current?.chatScoped) return { ...audience, requiresConsent: false };
  const [result] = await koalaUseMetadata(
    db,
    () => db.$queryRaw<Array<{ wider: boolean }>>`
    WITH readers AS MATERIALIZED (
      SELECT * FROM koala_use_chat_readers(ARRAY[${sourceThreadId},${current.sourceThreadId}]::text[])
    ) SELECT EXISTS (
      SELECT 1 FROM space_members m WHERE m."spaceId"=${context.spaceId}
        AND (CASE WHEN ${sourceThreadId}::text IS NOT NULL
          THEN EXISTS (SELECT 1 FROM readers r WHERE r.thread_id=${sourceThreadId} AND r.user_id=m."userId")
          ELSE ((SELECT count(*) FROM koala_effective_bot_access_rows(m."userId",${item.botIds}::text[],false)
            WHERE access->>'level'<>'hidden')=cardinality(${item.botIds}::text[])
            OR (SELECT count(*) FROM koala_effective_bot_access_rows(m."userId",${item.nextBotIds ?? item.botIds}::text[],false)
            WHERE access->>'level'<>'hidden')=cardinality(${item.nextBotIds ?? item.botIds}::text[])) END)
        AND NOT EXISTS (SELECT 1 FROM readers r WHERE r.thread_id=${current.sourceThreadId} AND r.user_id=m."userId")
    ) AS wider`,
  );
  return { ...audience, requiresConsent: result?.wider !== false };
}

/** Lock the source and item before checking the audience and applying an approved exact version. */
export async function koalaUseWriteRecord<T>(
  db: PrismaClient,
  kind: KoalaUseEditKind,
  id: string,
  input: {
    spaceId: string;
    userId?: string;
    botId?: string;
    runId?: string;
    nextAssigneeBotId?: string | null;
    title?: string;
    notes?: string;
    description?: string | null;
    remove?: boolean;
  },
  write: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  if (!input.runId) return kind === "ticket" ? db.$transaction(write) : write(db);
  if (!input.userId) throw new Error("Resource not found");
  const context = { ...input, userId: input.userId };
  return db.$transaction(async (tx) => {
    await koalaUseOrigin(tx, context, true);
    if (kind === "scratchpad")
      await tx.$queryRaw`SELECT id FROM scratchpad_items WHERE id=${id} AND "spaceId"=${input.spaceId} FOR UPDATE`;
    else
      await tx.$queryRaw`SELECT id FROM tickets WHERE id=${id} AND "spaceId"=${input.spaceId} FOR UPDATE`;
    const row =
      kind === "scratchpad"
        ? await tx.scratchpadItem.findUnique({
            where: { id },
            select: { spaceId: true, updatedAt: true, botId: true, title: true, notes: true },
          })
        : await tx.ticket.findUnique({
            where: { id },
            select: {
              spaceId: true,
              updatedAt: true,
              assigneeBotId: true,
              createdByBotId: true,
              title: true,
              description: true,
            },
          });
    if (!row || row.spaceId !== input.spaceId) throw new Error("Resource not found");
    const botIds =
      "botId" in row
        ? [row.botId]
        : [row.assigneeBotId, row.createdByBotId].filter((id): id is string => Boolean(id));
    const audience = await koalaUseEditAudience(tx, context, {
      kind,
      id,
      botIds: [...new Set(botIds)],
      ...("createdByBotId" in row && input.nextAssigneeBotId !== undefined
        ? {
            nextBotIds: [
              ...new Set(
                [input.nextAssigneeBotId, row.createdByBotId].filter((id): id is string =>
                  Boolean(id),
                ),
              ),
            ],
          }
        : {}),
    });
    if (
      !audience.common &&
      kind === "ticket" &&
      input.nextAssigneeBotId &&
      "createdByBotId" in row &&
      input.nextAssigneeBotId !== row.createdByBotId
    )
      throw new Error(KOALA_USE_PRIVATE_ASSIGNMENT);
    const addsText =
      (input.title !== undefined && input.title.trim() !== row.title) ||
      ("notes" in row && input.notes !== undefined && input.notes.trim() !== row.notes) ||
      ("description" in row &&
        input.description !== undefined &&
        input.description !== row.description);
    const needsConsent = audience.requiresConsent && (!audience.common || addsText || input.remove);
    const grant = approvedEdit.getStore();
    const approved =
      grant !== undefined && grant.runId === input.runId && grant.kind === kind && grant.id === id;
    if (needsConsent && !approved) throw new Error(KOALA_USE_EDIT_CONSENT_REQUIRED);
    if (approved && grant.version !== row.updatedAt.toISOString())
      throw new Error("The item changed after the preview. Ask again; nothing changed.");
    return write(tx);
  });
}

/** Preserve the original ticket transaction body while attaching Koala's audience guard. */
export function koalaUseTicketTransaction(
  db: PrismaClient,
  id: string,
  input: Parameters<typeof koalaUseWriteRecord>[3],
) {
  return <T>(write: (tx: Prisma.TransactionClient) => Promise<T>) =>
    koalaUseWriteRecord(db, "ticket", id, input, write).catch((error: unknown) => {
      if (error instanceof Error && error.message === KOALA_USE_PRIVATE_ASSIGNMENT)
        return { error: error.message };
      throw error;
    });
}
