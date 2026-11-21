/**
 * Koala fork, chat nella barra (21/11/2026), actions decided by the owner. Each person keeps a
 * chat where they want it in their sidebar (pinned, archived, in a section); whoever opened the
 * chat, or a company administrator, deletes it for everyone: it stays 30 days in «Eliminati di
 * recente» and is then removed. Called by the chat service inside its checked transaction, as
 * the system, after it has loaded the chat through the person's barrier.
 */
import type { KoalaChatPlaceInput, KoalaDeletedChat } from "@rakazo/contracts";
import { KOALA_CHAT_TRASH_DAYS } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import type { KoalaAccessScope } from "./koala-access.js";

type Tx = Prisma.TransactionClient;

/** Writes this person's place for a chat they can see; fields left out keep their value. */
export async function koalaPlaceChat(tx: Tx, scope: KoalaAccessScope, input: KoalaChatPlaceInput) {
  if (input.sectionId) {
    const [section] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM bot_sections WHERE id=${input.sectionId} AND "spaceId"=${scope.spaceId} AND "userId"=${scope.userId}`;
    if (!section) throw new ClientError("NOT_FOUND", "This section is not in your sidebar");
  }
  const pinned = input.pinned === undefined ? null : input.pinned;
  const archived = input.archived === undefined ? null : input.archived;
  const moved = input.sectionId !== undefined;
  await tx.$executeRaw`
    INSERT INTO koala_chats_places ("spaceId","threadId","userId","pinnedAt","archivedAt","sectionId")
    VALUES (${scope.spaceId},${input.threadId},${scope.userId},
      CASE WHEN ${pinned}::boolean THEN clock_timestamp() END,
      CASE WHEN ${archived}::boolean THEN clock_timestamp() END,
      ${input.sectionId ?? null}::text)
    ON CONFLICT ("threadId","userId") DO UPDATE SET
      "pinnedAt"=CASE WHEN ${pinned}::boolean IS NULL THEN koala_chats_places."pinnedAt"
        WHEN ${pinned}::boolean THEN COALESCE(koala_chats_places."pinnedAt",clock_timestamp()) END,
      "archivedAt"=CASE WHEN ${archived}::boolean IS NULL THEN koala_chats_places."archivedAt"
        WHEN ${archived}::boolean THEN COALESCE(koala_chats_places."archivedAt",clock_timestamp()) END,
      "sectionId"=CASE WHEN ${moved}::boolean THEN ${input.sectionId ?? null}::text ELSE koala_chats_places."sectionId" END,
      "updatedAt"=clock_timestamp()`;
}

/** Deletes a personal chat for everyone; the caller has checked who may. */
export async function koalaDeleteChat(tx: Tx, scope: KoalaAccessScope, threadId: string) {
  const changed = await tx.$executeRaw`
    UPDATE koala_chats SET "deletedAt"=clock_timestamp(),"deletedByUserId"=${scope.userId},
      "deletedByName"=(SELECT name FROM "user" WHERE id=${scope.userId})
    WHERE "threadId"=${threadId} AND "spaceId"=${scope.spaceId} AND kind='personal' AND "deletedAt" IS NULL`;
  if (!changed) throw new ClientError("NOT_FOUND", "This chat is no longer here");
}

/**
 * Who may see a deleted chat in «Eliminati di recente» and restore it: the person who opened it
 * and the person who deleted it, while the 30 days last.
 */
const trashed = (scope: KoalaAccessScope) => ({
  window: `${KOALA_CHAT_TRASH_DAYS} days`,
  userId: scope.userId,
  spaceId: scope.spaceId,
});

export async function koalaRestoreChat(tx: Tx, scope: KoalaAccessScope, threadId: string) {
  const own = trashed(scope);
  const changed = await tx.$executeRaw`
    UPDATE koala_chats SET "deletedAt"=NULL,"deletedByUserId"=NULL,"deletedByName"=NULL
    WHERE "threadId"=${threadId} AND "spaceId"=${own.spaceId} AND "deletedAt" IS NOT NULL
      AND "deletedAt">clock_timestamp()-${own.window}::interval
      AND (koala_chats."ownerUserId"=${own.userId} OR koala_chats."deletedByUserId"=${own.userId})
      AND koala_company_role(${own.spaceId},${own.userId}) IS NOT NULL`;
  if (!changed) throw new ClientError("NOT_FOUND", "This chat can no longer be restored");
}

export async function koalaDeletedChats(
  tx: Tx,
  scope: KoalaAccessScope,
  openTitle: (threadId: string, title: string) => Promise<string>,
): Promise<KoalaDeletedChat[]> {
  const own = trashed(scope);
  const rows = await tx.$queryRaw<
    Array<{
      threadId: string;
      botId: string;
      title: string;
      teamId: string | null;
      teamName: string | null;
      deletedAt: Date;
      deletedByName: string | null;
    }>
  >`
    SELECT c."threadId",c."botId",c.title,c."teamId",(SELECT t.name FROM koala_agent_teams t WHERE t.id=c."teamId") AS "teamName",
      c."deletedAt",c."deletedByName"
    FROM koala_chats c
    WHERE c."spaceId"=${own.spaceId} AND c."deletedAt" IS NOT NULL
      AND c."deletedAt">clock_timestamp()-${own.window}::interval
      AND (c."ownerUserId"=${own.userId} OR c."deletedByUserId"=${own.userId})
    ORDER BY c."deletedAt" DESC,c."threadId" DESC LIMIT 200`;
  return Promise.all(
    rows.map(async (row) => ({
      threadId: row.threadId,
      botId: row.botId,
      title: await openTitle(row.threadId, row.title),
      team: row.teamId ? { id: row.teamId, name: row.teamName ?? "" } : null,
      deletedAt: row.deletedAt.toISOString(),
      deletedByName: row.deletedByName ?? "",
      purgeAt: new Date(
        row.deletedAt.getTime() + KOALA_CHAT_TRASH_DAYS * 24 * 60 * 60 * 1000,
      ).toISOString(),
    })),
  );
}

/**
 * Removes for good the chats deleted more than 30 days ago, with their messages. Run by the
 * worker's housekeeping; a chat that cannot be removed now is tried again on a later pass.
 */
export async function koalaPurgeDeletedChats(
  prisma: PrismaClient,
  report: (error: unknown, threadId: string) => void = () => undefined,
): Promise<number> {
  return runAsSystem("Koala chat trash: chats deleted more than 30 days ago", async () => {
    const due = await prisma.$queryRaw<Array<{ threadId: string }>>`
      SELECT "threadId" FROM koala_chats WHERE "deletedAt" IS NOT NULL
        AND "deletedAt"<=clock_timestamp()-${`${KOALA_CHAT_TRASH_DAYS} days`}::interval
      ORDER BY "deletedAt" LIMIT 50`;
    let removed = 0;
    for (const { threadId } of due) {
      try {
        await prisma.thread.delete({ where: { id: threadId } });
        removed += 1;
      } catch (error) {
        report(error, threadId);
      }
    }
    return removed;
  });
}
