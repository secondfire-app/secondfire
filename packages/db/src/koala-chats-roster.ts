import type { PrismaClient } from "./database/client.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import { koalaVisibleBots, koalaVisibleThreads } from "./koala-access-visibility.js";
import { readStateFor } from "./threads/thread-reads.js";

/** Legacy roster consumers receive the same human chat as the botId-only endpoint. */
export async function koalaChatRoster<
  T extends {
    id: string;
    spaceId: string;
    thread: { id: string; reads: Array<{ unread: boolean; snoozedUntil: Date | null }> } | null;
    runs: Array<{ status: string; threadId: string }>;
  },
>(db: PrismaClient, userId: string, rows: T[]) {
  const visible = await koalaVisibleBots(db, { userId }, rows);
  if (!visible.length) return [];
  const targets = await runAsSystem(
    "select each visible agent's existing human chat",
    () =>
      db.$queryRaw<Array<{ botId: string; threadId: string }>>`
      SELECT DISTINCT ON (c."botId") c."botId",c."threadId" FROM koala_chats c
      WHERE c."botId"=ANY(${visible.map((bot) => bot.id)}::text[])
        AND (c."isLegacy" OR (c.kind='personal' AND c."ownerUserId"=${userId}))
        AND koala_can_read_thread(c."threadId",${userId})
      ORDER BY c."botId",c."isLegacy" DESC,c."updatedAt" DESC,c."threadId" DESC`,
  );
  const personal = new Map(targets.map((row) => [row.botId, row.threadId]));
  const primaryIds = new Set(
    (
      await koalaVisibleThreads(
        db,
        userId,
        visible.flatMap((bot) => (bot.thread ? [bot.thread] : [])),
      )
    ).map((thread) => thread.id),
  );
  const runThreads = new Set(
    (
      await koalaVisibleThreads(
        db,
        userId,
        visible.flatMap((bot) => bot.runs.map((run) => ({ id: run.threadId }))),
      )
    ).map((thread) => thread.id),
  );
  return Promise.all(
    visible.map(async (bot) => {
      const scope = { spaceId: bot.spaceId, userId };
      const personalThreadId = personal.get(bot.id);
      const primary = bot.thread && primaryIds.has(bot.thread.id) ? bot.thread : null;
      const threadId = personalThreadId ?? primary?.id;
      return runAsTenant(scope, async () => {
        const thread =
          primary && threadId === primary.id
            ? primary
            : threadId
              ? await db.thread.findUniqueOrThrow({
                  where: { id: threadId },
                  select: { id: true, reads: readStateFor(userId) },
                })
              : { id: `unopened:${bot.id}`, reads: [] };
        return { ...bot, thread, runs: bot.runs.filter((run) => runThreads.has(run.threadId)) };
      });
    }),
  );
}
