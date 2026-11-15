import type { Actor, PersonCall } from "@rakazo/contracts";
import type { PersonMention } from "@rakazo/core";
import type { Prisma, PrismaClient } from "./client.js";
import { Prisma as Sql } from "./client.js";
import { runAsSystem, runAsSystemInTransaction } from "./row-security.js";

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

/** Revalidate both before model admission and inside the message transaction. */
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
  if (!mentions.length) return;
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
    byUser.set(mention.id, ranges);
  }
  await runAsSystemInTransaction(
    tx,
    "save person calls for verified members of the message space",
    async () => {
      for (const [userId, ranges] of byUser)
        await tx.$executeRaw`
      INSERT INTO koala_person_calls ("threadId", "spaceId", "userId", "messageId", ranges)
      SELECT t.id, t."spaceId", sm."userId", m.id, ${JSON.stringify(ranges)}::jsonb
      FROM messages m JOIN threads t ON t.id = m."threadId"
      JOIN space_members sm ON sm."spaceId" = t."spaceId" AND sm."userId" = ${userId}
      WHERE m.id = ${message.id} AND t.id = ${message.threadId} AND t."spaceId" = ${actor.spaceId}
        AND sm."userId" <> ${actor.userId}
      ON CONFLICT ("messageId", "userId") DO NOTHING`;
    },
  );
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
  if (!thread || !messageIds.length) return [];
  return runAsSystem("render saved person calls in a chat visible to this space member", () =>
    prisma.$queryRaw<PersonCall[]>(Sql.sql`
    SELECT c."messageId", c."userId", c.ranges FROM koala_person_calls c
    JOIN messages m ON m.id = c."messageId" AND m."threadId" = c."threadId"
    WHERE c."spaceId" = ${actor.spaceId} AND c."threadId" = ${threadId} AND c."messageId" IN (${Sql.join(messageIds)})`),
  );
}

export async function unreadPersonCalls(
  prisma: PrismaClient,
  actor: Actor,
  target?: { kind: "bot" | "group"; id: string },
) {
  return prisma.$queryRaw<
    Array<{ threadId: string; botId: string | null; groupId: string | null }>
  >`
    SELECT DISTINCT c."threadId", t."botId", t."groupId" FROM koala_person_calls c
    JOIN threads t ON t.id = c."threadId" AND t."spaceId" = c."spaceId"
    JOIN thread_reads r ON r."threadId" = c."threadId" AND r."userId" = c."userId" AND r."spaceId" = c."spaceId"
    WHERE c."spaceId" = ${actor.spaceId} AND c."userId" = ${actor.userId} AND c."readAt" IS NULL AND r.unread
      ${target ? (target.kind === "group" ? Sql.sql`AND t."groupId" = ${target.id}` : Sql.sql`AND t."botId" = ${target.id}`) : Sql.empty}`;
}
