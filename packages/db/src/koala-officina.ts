import { randomUUID } from "node:crypto";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { IsolationError } from "./database/scope.js";
import { createKoalaChatsService } from "./koala-chats-service.js";
import { setKoalaJohnnyFollow } from "./koala-johnny-follow.js";

/**
 * Koala fork, «Officina» (23/11/2026), asked by the owner: the chats Johnny follows have a place
 * of their own at the top of the sidebar and are called «tavoli». Inside the chat nothing fixed
 * says that Johnny reads: a person is told once, by a sheet, and confirms with «Ho capito». The
 * confirmation is kept here, per person and per table, and until it is there the person cannot
 * write in the table.
 *
 * Everything runs as the system after explicit checks of the person in `scope`: the table of the
 * confirmations has no policy for people.
 */
export type KoalaOfficinaScope = { spaceId: string; userId: string };
type Reader = Pick<PrismaClient, "$queryRaw">;

export const KOALA_OFFICINA_PREVIEW_MAX = 140;

/** Officina exists where Johnny has an account: without one no chat can be followed. */
export function koalaOfficinaAvailable(prisma: Reader, spaceId: string): Promise<boolean> {
  return runAsSystem("officina: whether Johnny has an account in the space", async () => {
    const [row] = await prisma.$queryRaw<Array<{ available: boolean }>>`
      SELECT EXISTS (SELECT 1 FROM koala_support_people WHERE "spaceId" = ${spaceId}) AS available`;
    return row?.available === true;
  });
}

export type KoalaOfficinaChat = {
  /** Johnny follows this chat: it is a table. */
  table: boolean;
  /**
   * This person has been told that Johnny reads every message here. An account that acts as
   * Johnny in the space needs no telling: it is the one that reads.
   */
  acknowledged: boolean;
};

async function chatFacts(db: Reader, scope: KoalaOfficinaScope, threadId: string) {
  const [row] = await db.$queryRaw<Array<KoalaOfficinaChat & { readable: boolean }>>`
    SELECT koala_can_read_thread(t.id, ${scope.userId}) AS readable,
      koala_officina_table(t.id) AS "table",
      (EXISTS (SELECT 1 FROM koala_officina_notices n
          WHERE n."threadId" = t.id AND n."userId" = ${scope.userId})
        OR EXISTS (SELECT 1 FROM koala_support_people p
          WHERE p."spaceId" = t."spaceId" AND p."userId" = ${scope.userId})) AS acknowledged
    FROM threads t WHERE t.id = ${threadId} AND t."spaceId" = ${scope.spaceId}`;
  return row;
}

/** One chat as a reader of it sees it: whether it is a table, and whether they were told. */
export function koalaOfficinaChat(
  prisma: Reader,
  scope: KoalaOfficinaScope,
  threadId: string,
): Promise<KoalaOfficinaChat> {
  return runAsSystem("officina: one chat, for a reader of it", async () => {
    const row = await chatFacts(prisma, scope, threadId);
    if (!row?.readable) throw new IsolationError();
    return { table: row.table, acknowledged: row.acknowledged };
  });
}

/**
 * Whether this person may write in the chat as far as Officina goes: always in a chat that is
 * not a table, and in a table once they have confirmed.
 */
export function koalaOfficinaMayWrite(
  prisma: Reader,
  scope: KoalaOfficinaScope,
  threadId: string,
): Promise<boolean> {
  return runAsSystem("officina: whether a person was told before writing", async () => {
    const row = await chatFacts(prisma, scope, threadId);
    return !row?.table || row.acknowledged;
  });
}

/** «Ho capito»: saved once, for this person and this table. Saying it again changes nothing. */
export function acknowledgeKoalaOfficina(
  prisma: Pick<PrismaClient, "$queryRaw" | "$executeRaw">,
  scope: KoalaOfficinaScope,
  threadId: string,
  source: "person" | "creator" = "person",
): Promise<KoalaOfficinaChat> {
  return runAsSystem("officina: a reader of the table confirms for themselves", async () => {
    const row = await chatFacts(prisma, scope, threadId);
    if (!row?.readable) throw new IsolationError();
    if (!row.table) throw new ClientError("BAD_REQUEST", "This chat is not a table");
    await prisma.$executeRaw`INSERT INTO koala_officina_notices ("threadId","userId","spaceId",source)
      VALUES (${threadId},${scope.userId},${scope.spaceId},${source})
      ON CONFLICT ("threadId","userId") DO NOTHING`;
    return { table: true, acknowledged: true };
  });
}

export type KoalaOfficinaPreview = {
  threadId: string;
  /** The last thing said at the table, cut short; empty when nobody has written yet. */
  text: string;
  /** Who said it: the person's or the agent's name. */
  by: string;
  at: string | null;
  acknowledged: boolean;
};

function wordsOf(blocks: unknown): string {
  if (!Array.isArray(blocks)) return "";
  const text = (blocks as Array<{ kind?: string; text?: string; name?: string }>)
    .map((block) =>
      block.kind === "text" && typeof block.text === "string"
        ? block.text
        : (block.kind === "file" || block.kind === "image") && block.name
          ? block.name
          : "",
    )
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > KOALA_OFFICINA_PREVIEW_MAX
    ? `${text.slice(0, KOALA_OFFICINA_PREVIEW_MAX - 1)}…`
    : text;
}

/**
 * The tables a person reads in full, with the last message of each for the sidebar. Only the
 * tables: the other chats keep their own list. A table of another space, or one the person is
 * not in, is never here: the same rows that give the full reading of a chat decide it.
 */
export function koalaOfficinaPreviews(
  prisma: PrismaClient,
  scope: KoalaOfficinaScope,
): Promise<KoalaOfficinaPreview[]> {
  return runAsSystem("officina: the tables a person reads, with their last message", async () => {
    const tables = await prisma.$queryRaw<Array<{ threadId: string; acknowledged: boolean }>>`
      SELECT c."threadId",
        (EXISTS (SELECT 1 FROM koala_officina_notices n
            WHERE n."threadId" = c."threadId" AND n."userId" = ${scope.userId})
          OR EXISTS (SELECT 1 FROM koala_support_people p
            WHERE p."spaceId" = c."spaceId" AND p."userId" = ${scope.userId})) AS acknowledged
      FROM koala_chats c
      JOIN koala_chats_access_rows(${scope.userId}) a ON a.thread_id = c."threadId"
      WHERE c."spaceId" = ${scope.spaceId} AND c."deletedAt" IS NULL AND a.full_history
        AND koala_officina_table(c."threadId")`;
    const previews: KoalaOfficinaPreview[] = [];
    for (const table of tables) {
      const last = await prisma.message.findFirst({
        where: {
          threadId: table.threadId,
          thread: { spaceId: scope.spaceId },
          role: { in: ["user", "bot"] },
        },
        orderBy: { seq: "desc" },
        select: { blocks: true, role: true, botId: true, authorUserId: true, createdAt: true },
      });
      const [author] =
        last?.role === "user" && last.authorUserId
          ? await prisma.$queryRaw<Array<{ name: string }>>`
              SELECT name FROM "user" WHERE id = ${last.authorUserId}`
          : last?.botId
            ? await prisma.$queryRaw<Array<{ name: string }>>`
                SELECT name FROM bots WHERE id = ${last.botId} AND "spaceId" = ${scope.spaceId}`
            : [];
      previews.push({
        threadId: table.threadId,
        text: last ? wordsOf(last.blocks) : "",
        by: author?.name ?? "",
        at: last?.createdAt.toISOString() ?? null,
        acknowledged: table.acknowledged,
      });
    }
    return previews;
  });
}

export type KoalaOfficinaPerson = { id: string; name: string; johnny: boolean };

/**
 * Who a person of the company may put at a new table: the other people of the company, with
 * the accounts that act as Johnny marked. Who has no part in the company (no company role)
 * gets nobody and makes no table.
 */
export function koalaOfficinaPeople(
  prisma: Reader,
  scope: KoalaOfficinaScope,
): Promise<{ canCreate: boolean; people: KoalaOfficinaPerson[] }> {
  return runAsSystem("officina: the company's people, for a person of the company", async () => {
    const [me] = await prisma.$queryRaw<Array<{ role: string | null }>>`
      SELECT koala_company_role(${scope.spaceId}, ${scope.userId}) AS role`;
    if (!me?.role) return { canCreate: false, people: [] };
    const people = await prisma.$queryRaw<KoalaOfficinaPerson[]>`
      SELECT m."userId" AS id, u.name,
        EXISTS (SELECT 1 FROM koala_support_people p
          WHERE p."spaceId" = m."spaceId" AND p."userId" = m."userId") AS johnny
      FROM space_members m JOIN "user" u ON u.id = m."userId"
      WHERE m."spaceId" = ${scope.spaceId} AND m."userId" <> ${scope.userId}
        AND koala_company_role(m."spaceId", m."userId") IS NOT NULL
      ORDER BY u.name, m."userId"`;
    return { canCreate: true, people };
  });
}

/**
 * «Nuovo tavolo»: a shared chat with an agent, Johnny among its people, followed from the
 * start. Johnny's accounts are always added; the person who makes the table knows what it is
 * and counts as told. Who may: whoever may open a chat with that agent and share it with
 * Johnny, which is who can turn «Johnny segue questa chat» on today.
 */
export async function createKoalaOfficinaTable(
  prisma: PrismaClient,
  scope: KoalaOfficinaScope,
  input: { title: string; botId: string; people: readonly string[] },
): Promise<{ threadId: string; botId: string }> {
  const johnny = await runAsSystem(
    "officina: Johnny's accounts in the space",
    () =>
      prisma.$queryRaw<Array<{ userId: string }>>`
      SELECT "userId" FROM koala_support_people WHERE "spaceId" = ${scope.spaceId}`,
  );
  if (!johnny.length) throw new ClientError("NOT_FOUND", "Johnny is not in this space");
  const people = [...new Set([...input.people, ...johnny.map((row) => row.userId)])].filter(
    (userId) => userId !== scope.userId,
  );
  // Johnny alone at his own table: there is nobody to share it with.
  if (!people.length)
    throw new ClientError("BAD_REQUEST", "A table needs at least one more person");
  const created = await createKoalaChatsService(prisma).createShared(scope, {
    botId: input.botId,
    clientNonce: randomUUID(),
    title: input.title,
    people,
  });
  await setKoalaJohnnyFollow(prisma, scope, { threadId: created.threadId, enabled: true });
  await acknowledgeKoalaOfficina(prisma, scope, created.threadId, "creator");
  return { threadId: created.threadId, botId: input.botId };
}
