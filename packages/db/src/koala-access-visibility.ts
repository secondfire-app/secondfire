import type { PrismaClient } from "./client.js";
import type { KoalaAccessScope } from "./koala-access.js";
import { koalaBotAccessMap } from "./koala-access-facets.js";
import { runAsSystem } from "./row-security.js";
import { IsolationError } from "./scope.js";

type Db = Pick<PrismaClient, "$queryRaw">;

/** Explicit filtering for named system scopes; the same SQL function backs tenant RLS. */
export async function koalaVisibleBots<T extends { id: string }>(
  db: Db,
  scope: { userId: string; spaceId?: string },
  bots: readonly T[],
): Promise<T[]> {
  if (!bots.length) return [];
  const parentId = (bot: T) =>
    "parentBotId" in bot && typeof bot.parentBotId === "string" ? bot.parentBotId : null;
  const ids = bots.flatMap((bot) => (parentId(bot) ? [bot.id, parentId(bot)!] : [bot.id]));
  const access = await koalaBotAccessMap(db, scope, ids);
  const visible = new Set(
    [...access].filter(([, value]) => value.level !== "hidden").map(([id]) => id),
  );
  return bots
    .filter((bot) => visible.has(bot.id))
    .map((bot) => ({
      ...bot,
      ...(parentId(bot) && !visible.has(parentId(bot)!) ? { parentBotId: null } : {}),
      ...(!access.get(bot.id)?.boundaries.instructions && "instructions" in bot
        ? { instructions: "", instructionHistory: [], teamChatRules: "" }
        : {}),
    }));
}

export async function koalaVisibleGroups<T extends { id: string }>(
  db: Db,
  scope: { userId: string; spaceId?: string },
  groups: readonly T[],
): Promise<T[]> {
  if (!groups.length) return [];
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM chat_groups WHERE id = ANY(${groups.map((group) => group.id)}::text[])
      AND (${scope.spaceId ?? null}::text IS NULL OR "spaceId"=${scope.spaceId ?? null})
      AND koala_can_see_group(id,${scope.userId})`;
  const visible = new Set(rows.map((row) => row.id));
  return groups.filter((group) => visible.has(group.id));
}

export async function koalaVisibleThreads<T extends { id: string }>(
  db: Db,
  userId: string,
  threads: readonly T[],
): Promise<T[]> {
  if (!threads.length) return [];
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM threads WHERE id=ANY(${threads.map((thread) => thread.id)}::text[])
      AND koala_can_read_thread(id,${userId})`;
  const visible = new Set(rows.map((row) => row.id));
  return threads.filter((thread) => visible.has(thread.id));
}

/** Filter account-owned links across its companies without exposing an agent's existence. */
export async function koalaVisibleBotReferences<T extends { botId: string }>(
  db: Db,
  userId: string,
  rows: readonly T[],
): Promise<T[]> {
  return runAsSystem("filter account agent links by current company access", async () => {
    const visible = new Set(
      (
        await koalaVisibleBots(
          db,
          { userId },
          rows.map((row) => ({ id: row.botId })),
        )
      ).map((row) => row.id),
    );
    return rows.filter((row) => visible.has(row.botId));
  });
}

export async function koalaBotContentCounts(db: Db, spaceIds: string[], userId: string) {
  const rows = await db.$queryRaw<Array<{ spaceId: string; count: number }>>`
    SELECT "spaceId", count(*)::int AS count FROM bots
    WHERE "spaceId"=ANY(${spaceIds}::text[])
      AND id IN (SELECT bot_id FROM koala_effective_bot_access_rows(${userId},NULL,false) WHERE access->>'level'<>'hidden')
    GROUP BY "spaceId"`;
  return rows.map((row) => ({ spaceId: row.spaceId, _count: { _all: row.count } }));
}

export function koalaGroupContentSpaces(db: Db, spaceIds: string[], userId: string) {
  return db.$queryRaw<Array<{ spaceId: string }>>`
    SELECT DISTINCT "spaceId" FROM chat_groups WHERE "spaceId"=ANY(${spaceIds}::text[])
      AND koala_can_see_group(id,${userId})`;
}

export async function koalaRequireVisibleThread(
  db: Db,
  scope: KoalaAccessScope,
  threadId: string,
): Promise<void> {
  const [row] = await db.$queryRaw<Array<{ visible: boolean }>>`
    SELECT koala_can_read_thread(id,${scope.userId}) AS visible
    FROM threads WHERE id=${threadId} AND "spaceId"=${scope.spaceId}`;
  if (!row?.visible) throw new IsolationError();
}

/** Notifications may fan out only to supplied recipients who can still open this chat. */
export async function koalaVisibleThreadRecipients(
  db: Db,
  threadId: string,
  userIds: readonly string[],
  source: { runId?: string; messageId?: string } = {},
): Promise<string[]> {
  if (!userIds.length) return [];
  return runAsSystem("filter chat notification recipients by current agent access", async () => {
    const rows = await db.$queryRaw<Array<{ userId: string }>>`
      SELECT DISTINCT "userId" FROM unnest(${[...userIds]}::text[]) AS recipients("userId")
      WHERE EXISTS (SELECT 1 FROM koala_chats_access_rows("userId") a WHERE a.thread_id=${threadId}
        AND (a.full_history OR EXISTS (SELECT 1 FROM messages m JOIN threads t ON t.id=m."threadId"
          WHERE m.id=${source.messageId ?? null} AND m."threadId"=${threadId}
            AND m."createdAt">=koala_chats_privacy_since(t."spaceId",recipients."userId"))
          OR EXISTS (SELECT 1 FROM runs r WHERE r.id=${source.runId ?? null} AND r."threadId"=${threadId}
            AND r."createdAt">=koala_chats_privacy_since(r."spaceId",recipients."userId")
            AND (r."sourceMessageId" IS NULL OR koala_chats_can_read_message(r."sourceMessageId",recipients."userId")))))`;
    return rows.map((row) => row.userId);
  });
}
