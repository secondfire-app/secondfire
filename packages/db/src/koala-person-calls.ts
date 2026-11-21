import type { Actor, PersonCall, PersonCallChat } from "@rakazo/contracts";
import type { PersonMention } from "@rakazo/core";
import type { Prisma, PrismaClient } from "./database/client.js";
import { Prisma as Sql } from "./database/client.js";
import { runAsSystem, runAsSystemInTransaction } from "./database/row-security.js";
import { IsolationError } from "./database/scope.js";

export type PersonCallMentionInput =
  | string
  | { kind: string; id: string; ranges?: Array<{ start: number; end: number }> };

/** Identity comes exclusively from actual membership of this space, never organization accounts. */
export async function validPersonMentions(
  db: Pick<PrismaClient, "spaceMember">,
  actor: Actor,
  mentions: readonly PersonCallMentionInput[] = [],
  text = "",
): Promise<PersonMention[]> {
  const people = mentions.filter(
    (mention): mention is PersonMention =>
      typeof mention !== "string" && mention.kind === "user" && mention.id !== actor.userId,
  );
  if (!people.length) return [];
  const members = await db.spaceMember.findMany({
    where: { spaceId: actor.spaceId, userId: { in: people.map((person) => person.id) } },
    select: { userId: true, member: { select: { user: { select: { name: true } } } } },
  });
  const names = new Map(
    members.map((member) => [member.userId, member.member.user.name.trim() || "Persona"]),
  );
  return people.filter((person) => {
    const name = names.get(person.id);
    return (
      name &&
      person.ranges?.length &&
      person.ranges.every(
        ({ start, end }) =>
          Number.isInteger(start) &&
          Number.isInteger(end) &&
          start >= 0 &&
          end <= text.length &&
          end > start &&
          text.slice(start, end) === `@${name}`,
      )
    );
  });
}

/** Validate membership and occurrence identity inside the message transaction. */
export async function validatePersonCallInput<
  T extends { text?: string; mentions?: PersonCallMentionInput[] },
>(
  db: Pick<PrismaClient, "spaceMember">,
  actor: Actor,
  input: T,
): Promise<{ input: T; people: PersonMention[] }> {
  if (!input.mentions?.some((mention) => typeof mention !== "string" && mention.kind === "user"))
    return { input, people: [] };
  const people = await validPersonMentions(db, actor, input.mentions, input.text);
  return {
    people,
    input: {
      ...input,
      mentions: [
        ...(input.mentions ?? []).filter(
          (mention) => typeof mention === "string" || mention.kind !== "user",
        ),
        ...people,
      ],
    },
  };
}

/** Commit with the message; retries cannot create two calls or leave a call without its message. */
export async function savePersonCalls(
  tx: Prisma.TransactionClient,
  actor: Actor,
  message: { id: string; threadId: string },
  text: string,
  mentions: readonly PersonMention[],
) {
  if (!mentions.length) return [];
  const offset = text.length - text.trimStart().length;
  const body = text.trim();
  const byUser = new Map<string, PersonCall["ranges"]>();
  const occupied: PersonCall["ranges"] = [];
  for (const mention of mentions) {
    const ranges = byUser.get(mention.id) ?? [];
    for (const range of mention.ranges ?? []) {
      const start = range.start - offset;
      const end = range.end - offset;
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 0 ||
        end <= start + 1 ||
        end > body.length ||
        body[start] !== "@" ||
        occupied.some((other) => start < other.end && end > other.start)
      )
        continue;
      const valid = { start, end };
      ranges.push(valid);
      occupied.push(valid);
    }
    if (ranges.length) byUser.set(mention.id, ranges);
  }
  const saved: string[] = [];
  await runAsSystemInTransaction(
    tx,
    "save person calls for verified members of the message space",
    async () => {
      for (const [userId, ranges] of byUser) {
        const count = await tx.$executeRaw`
      INSERT INTO koala_person_calls ("threadId", "spaceId", "userId", "messageId", ranges)
      SELECT t.id, t."spaceId", sm."userId", m.id, ${JSON.stringify(ranges)}::jsonb
      FROM messages m JOIN threads t ON t.id = m."threadId"
      JOIN space_members sm ON sm."spaceId" = t."spaceId" AND sm."userId" = ${userId}
      WHERE m.id = ${message.id} AND t.id = ${message.threadId} AND t."spaceId" = ${actor.spaceId}
        AND sm."userId" <> ${actor.userId}
        AND koala_can_read_thread(t.id, sm."userId")
      ON CONFLICT ("messageId", "userId") DO NOTHING`;
        if (count) saved.push(userId);
      }
    },
  );
  return saved;
}

/** Public message decoration within an already authorized chat; personal inbox rows stay private. */
export async function listPersonCalls(
  prisma: PrismaClient,
  actor: Actor,
  threadId: string,
  messageIds: string[],
): Promise<PersonCall[]> {
  const member = await prisma.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } },
    select: { userId: true },
  });
  const thread =
    member &&
    (await prisma.thread.findFirst({
      where: { id: threadId, spaceId: actor.spaceId },
      select: { id: true },
    }));
  // Koala fork, altro spazio (21/11/2026): another space's chat, or a colleague's private chat,
  // is «not found» here as everywhere else, not an empty list.
  if (!thread) throw new IsolationError();
  const [readable] = await runAsSystem(
    "check that this space member reads the chat",
    () =>
      prisma.$queryRaw<Array<{ ok: boolean }>>`
      SELECT koala_can_read_thread(${threadId}, ${actor.userId}) AS ok`,
  );
  if (!readable?.ok) throw new IsolationError();
  if (!messageIds.length) return [];
  return runAsSystem("render saved person calls in a chat visible to this space member", () =>
    prisma.$queryRaw<PersonCall[]>(Sql.sql`
    SELECT c."messageId", c."userId", c.ranges FROM koala_person_calls c
    JOIN messages m ON m.id = c."messageId" AND m."threadId" = c."threadId"
    WHERE c."spaceId" = ${actor.spaceId} AND c."threadId" = ${threadId} AND c."messageId" IN (${Sql.join(messageIds)})
      AND koala_can_read_thread(c."threadId", ${actor.userId})`),
  );
}

/** One space index: all decorated chats, with only the current member's unread state. */
export async function unreadPersonCalls(prisma: PrismaClient, actor: Actor) {
  const rows = await personCallChatIndex(prisma, actor.userId, actor.spaceId);
  return rows.map(({ spaceId: _spaceId, ...chat }) => chat);
}

/** Bound every index lookup to one authorized space; never expose another member's inbox. */
export async function personCallChatIndex(prisma: PrismaClient, userId: string, spaceId: string) {
  return runAsSystem("summarize person calls only in this user's current spaces", () =>
    prisma.$queryRaw<Array<PersonCallChat & { spaceId: string }>>(Sql.sql`
      SELECT c."spaceId", c."threadId", t."botId", t."groupId",
        count(*)::text || ':' || max(m.seq)::text AS revision,
        coalesce(bool_or(c."userId" = ${userId} AND c."readAt" IS NULL AND r.unread), false) AS unread
      FROM koala_person_calls c
      JOIN threads t ON t.id = c."threadId" AND t."spaceId" = c."spaceId"
      LEFT JOIN bots b ON b.id = t."botId"
      LEFT JOIN chat_groups g ON g.id = t."groupId"
      JOIN messages m ON m.id = c."messageId" AND m."threadId" = c."threadId"
      LEFT JOIN thread_reads r ON r."threadId" = c."threadId" AND r."spaceId" = c."spaceId" AND r."userId" = ${userId}
      WHERE c."spaceId" = ${spaceId}
        AND koala_can_read_thread(t.id, ${userId})
        AND EXISTS (SELECT 1 FROM space_members sm WHERE sm."spaceId" = ${spaceId} AND sm."userId" = ${userId})
        AND ((b.id IS NOT NULL AND b."archivedAt" IS NULL) OR
          (g.id IS NOT NULL AND g."archivedAt" IS NULL AND
            (SELECT count(*) FROM chat_group_members gm JOIN bots gb ON gb.id = gm."botId"
             WHERE gm."groupId" = g.id AND gb."archivedAt" IS NULL) >= 2))
      GROUP BY c."spaceId", c."threadId", t."botId", t."groupId"
      ORDER BY c."spaceId", c."threadId"`),
  );
}
