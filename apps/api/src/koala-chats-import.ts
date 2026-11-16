import type { Prisma, PrismaClient } from "@rakazo/db";
import { createKoalaChatsService, runAsSystemInTransaction } from "@rakazo/db";

/** Old archives used one bot thread; additional histories always import as private chats. */
export async function koalaImportedBotThread(
  prisma: PrismaClient,
  scope: { spaceId: string; userId: string },
  bot: { id: string; threadId: string } | undefined,
  record: { id: string; isPrimary?: boolean },
  usedThreads: ReadonlyMap<string, number>,
): Promise<string | undefined> {
  if (!bot) return undefined;
  if (
    record.isPrimary === true ||
    (record.isPrimary === undefined && !usedThreads.has(bot.threadId))
  )
    return bot.threadId;
  const chat = await createKoalaChatsService(prisma).create(scope, {
    botId: bot.id,
    clientNonce: `import:${record.id}`,
  });
  return chat.threadId;
}

/** Imported messages precede artifact bytes, so bind their references after artifact insertion. */
export async function koalaImportChatArtifacts(
  prisma: PrismaClient,
  scope: { spaceId: string; userId: string },
  rows: Prisma.ArtifactCreateManyInput[],
) {
  if (!rows.length) return;
  await prisma.$transaction(async (tx) => {
    await tx.artifact.createMany({ data: rows });
    await runAsSystemInTransaction(
      tx,
      "bind imported attachments to their authorized chat histories",
      () => tx.$executeRaw`
    INSERT INTO koala_chats_artifacts ("threadId","artifactId","messageId")
    SELECT DISTINCT ON (t.id,a.id) t.id,a.id,m.id
    FROM threads t JOIN messages m ON m."threadId"=t.id
    CROSS JOIN LATERAL jsonb_array_elements(m.blocks) block
    JOIN artifacts a ON a.id=block->>'artifactId' AND a."spaceId"=t."spaceId"
    WHERE t."spaceId"=${scope.spaceId} AND a.id=ANY(${rows.map((row) => row.id!)}::text[])
      AND koala_can_read_thread(t.id,${scope.userId})
    ORDER BY t.id,a.id,m.seq
    ON CONFLICT ("artifactId","threadId") DO NOTHING`,
    );
  });
}
