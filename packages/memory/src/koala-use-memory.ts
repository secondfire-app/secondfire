import type { MemoryReadRequest } from "@rakazo/adapter-kit";
import type { KoalaUseContext, Prisma, PrismaClient } from "@rakazo/db";
import {
  KOALA_USE_EDIT_CONSENT_REQUIRED,
  koalaText,
  koalaUseEditAudience,
  koalaUseEditVersion,
  koalaUseExplicitMemoryPath,
  koalaUseMemoryHandle,
  koalaUseMemoryPath,
  koalaUseOrigin,
  koalaUseRecordWhere,
  koalaUseVisibleIds,
} from "@rakazo/db";

/** Worker reads bypass RLS, so apply the same origin rule explicitly before loading content. */
export async function koalaUseMemoryRead(
  db: PrismaClient,
  context: KoalaUseContext,
  request?: MemoryReadRequest,
) {
  // Screen requests already run as the tenant. Only workers have a system database context.
  if (!context.runId) return request?.path ? { path: request.path } : {};
  const origin = request?.path ? await koalaUseOrigin(db, context) : null;
  return {
    ...(await koalaUseRecordWhere(db, "memory", context)),
    ...(request?.path ? { path: koalaUseMemoryPath(request.path, origin) } : {}),
  };
}

/** Batch labels for documents already filtered by readership; never decode a hidden title. */
export async function koalaUseMemoryView<T extends { id: string; path: string }>(
  db: PrismaClient,
  context: KoalaUseContext,
  documents: T[],
): Promise<Array<T & { koalaUse?: { label: string; priority: number; pending: boolean } }>> {
  if (!context.runId || !documents.length) return documents;
  const origin = await koalaUseOrigin(db, context);
  if (origin?.solo && !origin.hasPrivateData) return documents;
  const rows = await db.$queryRaw<Array<{ id: string; threadId: string; title: string | null }>>`
    SELECT o."itemId" AS id, o."sourceThreadId" AS "threadId", c.title
    FROM koala_use_origins o LEFT JOIN koala_chats c ON c."threadId"=o."sourceThreadId"
    WHERE o.kind='memory' AND o."chatScoped" AND o."itemId"=ANY(${documents.map((d) => d.id)}::text[])`;
  const byId = new Map(
    await Promise.all(
      rows.map(
        async (row) =>
          [
            row.id,
            {
              ...row,
              title: await koalaText(db, "koala_chats", row.threadId, context.spaceId).open(
                "title",
                row.title,
              ),
            },
          ] as const,
      ),
    ),
  );
  return documents.map((doc) => {
    const row = byId.get(doc.id);
    return {
      ...doc,
      path:
        doc.path === "RULES.md"
          ? doc.path
          : row
            ? koalaUseMemoryHandle(doc.path, row.threadId)
            : koalaUseMemoryHandle(doc.path, null),
      koalaUse: {
        label: row ? `Chat: ${row.title ?? "Chat"}` : "Common",
        priority: row ? (row.threadId === origin?.sourceThreadId ? 1 : 2) : 0,
        pending: Boolean(row && /\/publication-[a-f0-9]{64}\.md$/.test(doc.path)),
      },
    };
  });
}

/** Explicit handles cannot create documents or move private text to an older, wider audience. */
export async function koalaUseMemoryEdit(
  db: Prisma.TransactionClient,
  context: KoalaUseContext,
  path: string,
  existing: { id: string; botId: string | null; updatedAt: Date } | null,
) {
  if (!context.runId || koalaUseExplicitMemoryPath(path) === undefined) return;
  if (
    !existing ||
    !(await koalaUseVisibleIds(db, "memory", context, [existing.id])).includes(existing.id)
  )
    throw new Error("Resource not found");
  const audience = await koalaUseEditAudience(db, context, {
    kind: "memory",
    id: existing.id,
    botIds: existing.botId ? [existing.botId] : [],
  });
  const grant = koalaUseEditVersion(context.runId, "memory", existing.id);
  if (audience.requiresConsent && !grant) throw new Error(KOALA_USE_EDIT_CONSENT_REQUIRED);
  if (grant && grant !== existing.updatedAt.toISOString())
    throw new Error("The item changed after the preview. Ask again; nothing changed.");
}
