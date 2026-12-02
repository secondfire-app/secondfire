import type { MessageBlock } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { IsolationError } from "./database/scope.js";
import { KoalaJohnnyLimitError, koalaJohnnyPassCase } from "./koala-johnny.js";

/**
 * Koala fork, «Johnny segue questa chat» (22/11/2026), asked by the owner: he and Jack talk with
 * Johnny (the direction) inside Koala. Until now Johnny got a message only when it said
 * «@Johnny». In a shared chat where Johnny is among the people, whoever opened the chat or an
 * administrator turns on «Johnny segue questa chat»: every message of a person there reaches the
 * direction as a case, the chat's agent answers only when named, and Johnny's answers wake no
 * agent. Messages one person writes within a short window are one case.
 *
 * Everything here runs as the system after explicit checks of the person in `scope`: the table
 * has no policy for people.
 */
export type KoalaJohnnyFollowScope = { spaceId: string; userId: string };
type Reader = Pick<PrismaClient, "$queryRaw">;

/** Messages of one person this close together are one case for the direction. */
export const KOALA_JOHNNY_FOLLOW_WINDOW_SECONDS = 25;
export const KOALA_JOHNNY_FOLLOW_NOTE =
  "Johnny segue questa chat: risponde anche senza essere nominato.";
export const KOALA_JOHNNY_FOLLOW_OFF_NOTE = "Johnny non segue più questa chat.";
const WORDS_MAX = 600;

type Facts = {
  botId: string | null;
  groupId: string | null;
  readable: boolean;
  opener: boolean;
  admin: boolean;
  shared: boolean;
  follows: boolean;
  johnnyInChat: boolean;
};

/**
 * What decides the option for one chat. Johnny is «among the people» when one of his accounts
 * opened the chat or the chat is shared with him (by name, with a team of his, or with everyone);
 * in a group, when he can read it. Being an administrator who may look into a chat is not enough.
 */
async function facts(db: Reader, scope: KoalaJohnnyFollowScope, threadId: string) {
  const [row] = await db.$queryRaw<Facts[]>`
    SELECT t."botId", t."groupId",
      koala_can_read_thread(t.id, ${scope.userId}) AS readable,
      COALESCE(c."ownerUserId", g."userId") = ${scope.userId} AS opener,
      COALESCE(koala_company_role(t."spaceId", ${scope.userId}) IN ('owner','companyAdmin'), false) AS admin,
      (g.id IS NOT NULL OR c."teamId" IS NOT NULL
        OR EXISTS (SELECT 1 FROM koala_chats_shares s WHERE s."threadId" = t.id)) AS shared,
      EXISTS (SELECT 1 FROM koala_johnny_follows f WHERE f."threadId" = t.id) AS follows,
      EXISTS (SELECT 1 FROM koala_support_people p
        WHERE p."spaceId" = t."spaceId" AND (
          c."ownerUserId" = p."userId"
          OR EXISTS (SELECT 1 FROM koala_chats_shares s WHERE s."threadId" = t.id AND (
            (s."userId" = p."userId" AND koala_can_read_thread(t.id,p."userId")) OR (koala_levels_internal_member(t."spaceId",p."userId")
            AND (s.recipient = 'everyone' OR EXISTS (SELECT 1 FROM koala_access_team_members m
              WHERE m."spaceId"=t."spaceId" AND m."teamId" = s."teamId" AND m."userId" = p."userId")))))
          OR (g.id IS NOT NULL AND koala_can_read_thread(t.id, p."userId")))) AS "johnnyInChat"
    FROM threads t
    LEFT JOIN koala_chats c ON c."threadId" = t.id AND c."spaceId" = t."spaceId"
    LEFT JOIN chat_groups g ON g.id = t."groupId"
    WHERE t.id = ${threadId} AND t."spaceId" = ${scope.spaceId}`;
  return row;
}

export type KoalaJohnnyFollowView = {
  /** Johnny is among the people of this shared chat: the option exists. */
  available: boolean;
  follows: boolean;
  /** Whoever opened the chat, or the owner and the company administrators. */
  canChange: boolean;
};

/** The option as a person who reads the chat sees it. */
export function koalaJohnnyFollowView(
  prisma: Reader,
  scope: KoalaJohnnyFollowScope,
  threadId: string,
): Promise<KoalaJohnnyFollowView> {
  return runAsSystem("johnny segue la chat: the option, for a reader of the chat", async () => {
    const row = await facts(prisma, scope, threadId);
    if (!row?.readable) throw new IsolationError();
    const available = row.shared && row.johnnyInChat;
    return {
      available,
      follows: available && row.follows,
      canChange: available && (row.opener || row.admin),
    };
  });
}

/** Whether a person's message in this chat goes to Johnny without naming him. */
export function koalaJohnnyFollows(
  prisma: Reader,
  spaceId: string,
  threadId: string,
): Promise<boolean> {
  return runAsSystem("johnny segue la chat: whether a chat is followed", async () => {
    const row = await facts(prisma, { spaceId, userId: "" }, threadId);
    return Boolean(row?.follows && row.shared && row.johnnyInChat);
  });
}

/** Turns the option on or off: whoever opened the chat, or an administrator. */
export function setKoalaJohnnyFollow(
  prisma: PrismaClient,
  scope: KoalaJohnnyFollowScope,
  input: { threadId: string; enabled: boolean },
): Promise<{ follows: boolean; changed: boolean; botId: string | null }> {
  return runAsSystem("johnny segue la chat: the option changed by who may", () =>
    prisma.$transaction(async (tx) => {
      const row = await facts(tx, scope, input.threadId);
      if (!row?.readable) throw new IsolationError();
      if (!(row.opener || row.admin))
        throw new ClientError(
          "FORBIDDEN",
          "Only the person who opened this chat or an administrator can change this",
        );
      if (input.enabled && !(row.shared && row.johnnyInChat))
        throw new ClientError("BAD_REQUEST", "Johnny is not among the people of this chat");
      const changed = input.enabled
        ? await tx.$executeRaw`INSERT INTO koala_johnny_follows ("threadId","spaceId","enabledByUserId")
            VALUES (${input.threadId},${scope.spaceId},${scope.userId}) ON CONFLICT ("threadId") DO NOTHING`
        : await tx.$executeRaw`DELETE FROM koala_johnny_follows WHERE "threadId" = ${input.threadId}`;
      return { follows: input.enabled, changed: changed > 0, botId: row.botId };
    }),
  );
}

/**
 * The case for a person's message in a followed chat. A message the same person wrote in the
 * same chat within the window joins the case already open for it: one case, read whole when it
 * is handed to the direction.
 */
export async function koalaJohnnyFollowCase(
  prisma: PrismaClient,
  scope: KoalaJohnnyFollowScope,
  input: {
    chatThreadId: string;
    chatBotId: string | null;
    chatGroupId: string | null;
    sourceMessageRef: string | null;
    summary: string;
    checked: string;
  },
  windowSeconds = KOALA_JOHNNY_FOLLOW_WINDOW_SECONDS,
): Promise<{ id: string; grouped: boolean } | undefined> {
  const [open] = await runAsSystem(
    "johnny segue la chat: the case of this short window",
    () =>
      prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM koala_support_requests
      WHERE "spaceId" = ${scope.spaceId} AND kind = 'follow'
        AND "chatThreadId" = ${input.chatThreadId} AND "requestedByUserId" = ${scope.userId}
        AND "createdAt" > CURRENT_TIMESTAMP - make_interval(secs => ${windowSeconds})
      ORDER BY "createdAt" DESC LIMIT 1`,
  );
  if (open) return { id: open.id, grouped: true };
  try {
    const passed = await koalaJohnnyPassCase(prisma, scope, { kind: "follow", ...input });
    return { id: passed.id, grouped: passed.already };
  } catch (error) {
    // Past the hour's limit the words still stay in the chat.
    if (error instanceof KoalaJohnnyLimitError) return undefined;
    throw error;
  }
}

function wordsOf(blocks: unknown): string {
  if (!Array.isArray(blocks)) return "";
  return (blocks as MessageBlock[])
    .map((block) =>
      block.kind === "text"
        ? block.text
        : block.kind === "file" || block.kind === "image"
          ? `[file: ${block.name}]`
          : "",
    )
    .filter(Boolean)
    .join(" ");
}

/**
 * What the person wrote in the window of a follow case, joined, for the line handed to the
 * direction. Read as the system: only that person's own messages, in that chat, in that window.
 */
export function koalaJohnnyFollowWords(
  prisma: PrismaClient,
  row: {
    spaceId: string;
    chatThreadId: string | null;
    requestedByUserId: string | null;
    createdAt: Date;
    summary: string;
  },
): Promise<string> {
  if (!row.chatThreadId || !row.requestedByUserId) return Promise.resolve(row.summary);
  const from = new Date(new Date(row.createdAt).getTime() - 5_000);
  const to = new Date(
    new Date(row.createdAt).getTime() + KOALA_JOHNNY_FOLLOW_WINDOW_SECONDS * 1_000,
  );
  return runAsSystem("johnny segue la chat: the person's words of one case", async () => {
    const messages = await prisma.message.findMany({
      where: {
        threadId: row.chatThreadId!,
        thread: { spaceId: row.spaceId },
        role: "user",
        authorUserId: row.requestedByUserId!,
        createdAt: { gte: from, lte: to },
      },
      orderBy: { seq: "asc" },
      select: { blocks: true },
      take: 20,
    });
    const words = messages
      .map((message) => wordsOf(message.blocks))
      .filter(Boolean)
      .join(" · ");
    const text = words || row.summary;
    return text.length > WORDS_MAX ? `${text.slice(0, WORDS_MAX - 1)}…` : text;
  });
}
