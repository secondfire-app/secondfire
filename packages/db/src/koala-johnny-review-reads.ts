import type { KoalaReviewToolCall } from "@rakazo/core";
import { ACTIVE_RUN_STATUSES } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { koalaText } from "./encryption/koala-text.js";

/**
 * Koala fork, Johnny revisore (21/11/2026), experimental: what Johnny's account reads of a space's
 * chats, private ones included, in read only. Every function runs as the system and keeps to the
 * one space it is given; the API calls them only after its checks (Johnny's account, the
 * installation's Johnny, the switch of that space on) and records each chat read in the security
 * log. Nothing here writes, and Johnny gets no membership of any chat.
 */
type Reader = Pick<
  PrismaClient,
  "$queryRaw" | "thread" | "message" | "run" | "event" | "auditEvent" | "user" | "bot" | "chatGroup"
>;

const REASON = "koala johnny review: Johnny reads the chats of a space with the switch on";
const TOOL_EVENTS = ["agent.tool.called", "agent.tool.completed"];

export type KoalaJohnnyReviewChat = {
  threadId: string;
  kind: "primary" | "personal" | "group";
  botId: string | null;
  botName: string | null;
  groupId: string | null;
  groupName: string | null;
  ownerUserId: string;
  ownerName: string | null;
  title: string | null;
};

/** The readable text of a message: its text and question blocks, in order. */
export function koalaJohnnyReviewBlockText(blocks: unknown): string {
  if (!Array.isArray(blocks)) return "";
  return blocks
    .flatMap((block) => {
      if (!block || typeof block !== "object") return [];
      const { kind, text } = block as { kind?: unknown; text?: unknown };
      return (kind === "text" || kind === "ask" || kind === "meta") && typeof text === "string"
        ? [text]
        : [];
    })
    .join("\n");
}

function isDelivery(blocks: unknown) {
  return (
    Array.isArray(blocks) &&
    blocks.some((block) => (block as { kind?: unknown } | null)?.kind === "delivery")
  );
}

async function chatOf(db: Reader, spaceId: string, threadId: string) {
  const thread = await db.thread.findFirst({
    where: { id: threadId, spaceId },
    select: {
      id: true,
      botId: true,
      groupId: true,
      isPrimary: true,
      userId: true,
      bot: { select: { name: true } },
      group: { select: { name: true } },
    },
  });
  if (!thread) return null;
  const [chat] = await db.$queryRaw<Array<{ title: string; ownerName: string }>>`
    SELECT title, "ownerName" FROM koala_chats WHERE "threadId" = ${thread.id}
      AND "spaceId" = ${spaceId}`;
  const owner = chat
    ? null
    : await db.user.findUnique({ where: { id: thread.userId }, select: { name: true } });
  return {
    threadId: thread.id,
    kind: thread.groupId ? "group" : thread.isPrimary ? "primary" : "personal",
    botId: thread.botId,
    botName: thread.bot?.name ?? null,
    groupId: thread.groupId,
    groupName: thread.group?.name ?? null,
    ownerUserId: thread.userId,
    ownerName: chat?.ownerName ?? owner?.name ?? null,
    // The title is content: the column holds its envelope, opened like the chats' own list does.
    title:
      (chat?.title &&
        (await koalaText(db, "koala_chats", thread.id, spaceId).open("title", chat.title))) ||
      null,
  } satisfies KoalaJohnnyReviewChat;
}

/** The chat behind an id: a chat's own id, a group, or an agent (its main chat). */
export function koalaJohnnyReviewFindChat(
  prisma: Reader,
  spaceId: string,
  chatId: string,
): Promise<KoalaJohnnyReviewChat | null> {
  return runAsSystem(REASON, async () => {
    const direct = await chatOf(prisma, spaceId, chatId);
    if (direct) return direct;
    const group = await prisma.chatGroup.findFirst({
      where: { id: chatId, spaceId },
      select: { thread: { select: { id: true } } },
    });
    if (group?.thread) return chatOf(prisma, spaceId, group.thread.id);
    const bot = await prisma.bot.findFirst({
      where: { id: chatId, spaceId },
      select: { thread: { select: { id: true } } },
    });
    return bot?.thread ? chatOf(prisma, spaceId, bot.thread.id) : null;
  });
}

function eventCalls(
  events: ReadonlyArray<{ type: string; payload: unknown }>,
): KoalaReviewToolCall[] {
  const calls = new Map<string, KoalaReviewToolCall>();
  for (const event of events) {
    const payload = (event.payload ?? {}) as Record<string, unknown>;
    const id = typeof payload.executionId === "string" ? payload.executionId : null;
    const tool = typeof payload.name === "string" ? payload.name : "strumento";
    if (!id) continue;
    if (event.type === "agent.tool.called") {
      if (!calls.has(id)) calls.set(id, { tool, outcome: "unknown" });
      continue;
    }
    const outcome =
      payload.outcome === "succeeded" || payload.outcome === "paused"
        ? payload.outcome
        : payload.outcome === "error"
          ? "error"
          : "unknown";
    calls.set(id, {
      tool: calls.get(id)?.tool ?? tool,
      outcome,
      error: payload.error == null ? null : String(payload.error),
      refusal: typeof payload.refusal === "string" ? payload.refusal : null,
    });
  }
  return [...calls.values()];
}

/** The tool calls of these turns, in the order they were made. */
export async function koalaJohnnyReviewRunCalls(
  prisma: Reader,
  spaceId: string,
  runIds: readonly string[],
): Promise<Map<string, KoalaReviewToolCall[]>> {
  if (!runIds.length) return new Map();
  const events = await runAsSystem(REASON, () =>
    prisma.event.findMany({
      where: { spaceId, runId: { in: [...runIds] }, type: { in: TOOL_EVENTS } },
      select: { runId: true, type: true, payload: true },
      orderBy: [{ createdAt: "asc" }, { seq: "asc" }],
      take: 5_000,
    }),
  );
  const byRun = new Map<string, Array<{ type: string; payload: unknown }>>();
  for (const event of events) {
    if (!event.runId) continue;
    byRun.set(event.runId, [...(byRun.get(event.runId) ?? []), event]);
  }
  return new Map([...byRun].map(([runId, list]) => [runId, eventCalls(list)]));
}

export type KoalaJohnnyReviewTurn = {
  runId: string;
  status: string;
  error: string | null;
  trigger: string;
  createdAt: Date;
  endedAt: Date | null;
  chat: KoalaJohnnyReviewChat;
  personName: string | null;
  personLocale: string | null;
  requestMessageId: string | null;
  request: string | null;
  replies: string[];
  tools: KoalaReviewToolCall[];
  denied: Array<{ tool: string; reason: string | null }>;
};

/** One turn of the space as the review reads it, or null when it is not there. */
export function koalaJohnnyReviewTurn(
  prisma: Reader,
  spaceId: string,
  runId: string,
): Promise<KoalaJohnnyReviewTurn | null> {
  return runAsSystem(REASON, async () => {
    const run = await prisma.run.findFirst({
      where: { id: runId, spaceId },
      select: {
        id: true,
        status: true,
        error: true,
        trigger: true,
        createdAt: true,
        completedAt: true,
        updatedAt: true,
        userId: true,
        threadId: true,
        sourceMessageId: true,
      },
    });
    if (!run) return null;
    const chat = await chatOf(prisma, spaceId, run.threadId);
    if (!chat) return null;
    const [person, source, replies, audits, calls] = await Promise.all([
      prisma.user.findUnique({ where: { id: run.userId }, select: { name: true, locale: true } }),
      run.sourceMessageId
        ? prisma.message.findFirst({
            where: { id: run.sourceMessageId, threadId: run.threadId },
            select: { blocks: true },
          })
        : null,
      prisma.message.findMany({
        where: { runId: run.id, threadId: run.threadId, role: "bot" },
        select: { blocks: true },
        orderBy: { seq: "asc" },
        take: 50,
      }),
      prisma.auditEvent.findMany({
        where: { runId: run.id, spaceId, action: "tool.call", outcome: "denied" },
        select: { targetId: true, metadata: true },
        orderBy: { createdAt: "asc" },
        take: 50,
      }),
      koalaJohnnyReviewRunCalls(prisma, spaceId, [run.id]),
    ]);
    return {
      runId: run.id,
      status: run.status,
      error: run.error,
      trigger: run.trigger,
      createdAt: run.createdAt,
      endedAt: run.completedAt ?? (ACTIVE_STATUSES.has(run.status) ? null : run.updatedAt),
      chat,
      personName: person?.name ?? null,
      personLocale: person?.locale ?? null,
      requestMessageId: run.sourceMessageId,
      request: source ? koalaJohnnyReviewBlockText(source.blocks) : null,
      replies: replies.map((reply) => koalaJohnnyReviewBlockText(reply.blocks)).filter(Boolean),
      tools: calls.get(run.id) ?? [],
      denied: audits.map((audit) => ({
        tool: audit.targetId ?? "strumento",
        reason:
          typeof (audit.metadata as { reason?: unknown } | null)?.reason === "string"
            ? ((audit.metadata as { reason: string }).reason ?? null)
            : null,
      })),
    };
  });
}

const ACTIVE_STATUSES: ReadonlySet<string> = new Set(ACTIVE_RUN_STATUSES);
const ENDED = ["completed", "failed", "cancelled"];

/** The space's turns that ended in (from, to], oldest first. */
export function koalaJohnnyReviewEndedRuns(
  prisma: Reader,
  spaceId: string,
  window: { from: Date; to: Date },
  limit = 200,
): Promise<Array<{ id: string; threadId: string }>> {
  return runAsSystem(REASON, () =>
    prisma.run.findMany({
      where: {
        spaceId,
        status: { in: ENDED },
        OR: [
          { completedAt: { gt: window.from, lte: window.to } },
          { completedAt: null, updatedAt: { gt: window.from, lte: window.to } },
        ],
      },
      select: { id: true, threadId: true },
      orderBy: { updatedAt: "asc" },
      take: limit,
    }),
  );
}

export type KoalaJohnnyReviewUnanswered = {
  messageId: string;
  threadId: string;
  runId: string | null;
  text: string;
  createdAt: Date;
};

/**
 * A person's messages written in (from, to] that no agent answered and no turn is still working
 * on. In a group only a message that asked an agent counts; a message that only calls a person,
 * and Johnny's own messages, never count.
 */
export function koalaJohnnyReviewUnanswered(
  prisma: Reader,
  spaceId: string,
  window: { from: Date; to: Date; skipAuthors: readonly string[] },
): Promise<KoalaJohnnyReviewUnanswered[]> {
  return runAsSystem(REASON, async () => {
    const messages = await prisma.message.findMany({
      where: {
        role: "user",
        authorUserId: { not: null, notIn: [...window.skipAuthors] },
        createdAt: { gt: window.from, lte: window.to },
        thread: { spaceId },
      },
      select: {
        id: true,
        threadId: true,
        seq: true,
        blocks: true,
        createdAt: true,
        thread: { select: { groupId: true } },
      },
      orderBy: { createdAt: "asc" },
      take: 200,
    });
    const found: KoalaJohnnyReviewUnanswered[] = [];
    for (const message of messages) {
      if (isDelivery(message.blocks)) continue;
      const answered = await prisma.message.findFirst({
        where: { threadId: message.threadId, seq: { gt: message.seq }, role: "bot" },
        select: { id: true },
      });
      if (answered) continue;
      const working = await prisma.run.findFirst({
        where: { threadId: message.threadId, status: { in: [...ACTIVE_RUN_STATUSES] } },
        select: { id: true },
      });
      if (working) continue;
      const run = await prisma.run.findFirst({
        where: { sourceMessageId: message.id, spaceId },
        select: { id: true, groupReplyOptional: true },
        orderBy: { createdAt: "desc" },
      });
      if (message.thread.groupId && (!run || run.groupReplyOptional)) continue;
      const created = await prisma.event.findFirst({
        where: {
          threadId: message.threadId,
          type: "thread.message.created",
          payload: { path: ["messageId"], equals: message.id },
        },
        select: { payload: true },
      });
      if ((created?.payload as { personCallOnly?: unknown } | null)?.personCallOnly === true)
        continue;
      found.push({
        messageId: message.id,
        threadId: message.threadId,
        runId: run?.id ?? null,
        text: koalaJohnnyReviewBlockText(message.blocks) || "(messaggio senza testo)",
        createdAt: message.createdAt,
      });
    }
    return found;
  });
}

export type KoalaJohnnyReviewMessage = {
  seq: number;
  role: string;
  createdAt: Date;
  who: string;
  text: string;
  runId: string | null;
  runStatus: string | null;
  runError: string | null;
  tools: KoalaReviewToolCall[];
};

/** The last messages of a chat, oldest first, with each turn's steps and error. */
export function koalaJohnnyReviewMessages(
  prisma: Reader,
  spaceId: string,
  chat: KoalaJohnnyReviewChat,
  last: number,
): Promise<KoalaJohnnyReviewMessage[]> {
  return runAsSystem(REASON, async () => {
    const rows = await prisma.message.findMany({
      where: { threadId: chat.threadId, thread: { spaceId } },
      select: {
        seq: true,
        role: true,
        createdAt: true,
        blocks: true,
        authorUserId: true,
        botId: true,
        runId: true,
      },
      orderBy: { seq: "desc" },
      take: last,
    });
    const messages = rows.reverse();
    const runIds = [...new Set(messages.flatMap((row) => (row.runId ? [row.runId] : [])))];
    const userIds = [...new Set(messages.flatMap((row) => row.authorUserId ?? []))];
    const botIds = [...new Set(messages.flatMap((row) => row.botId ?? []))];
    const [runs, users, bots, calls] = await Promise.all([
      prisma.run.findMany({
        where: { id: { in: runIds }, spaceId },
        select: { id: true, status: true, error: true },
      }),
      prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }),
      prisma.bot.findMany({
        where: { id: { in: botIds }, spaceId },
        select: { id: true, name: true },
      }),
      koalaJohnnyReviewRunCalls(prisma, spaceId, runIds),
    ]);
    const runById = new Map(runs.map((run) => [run.id, run]));
    const nameOf = new Map([...users, ...bots].map((row) => [row.id, row.name]));
    // A turn's steps are shown once, on its first message in the window.
    const shown = new Set<string>();
    return messages.map((row) => {
      const run = row.runId ? runById.get(row.runId) : undefined;
      const first = Boolean(row.runId && row.role === "bot" && !shown.has(row.runId));
      if (first && row.runId) shown.add(row.runId);
      return {
        seq: row.seq,
        role: row.role,
        createdAt: row.createdAt,
        who:
          (row.authorUserId && nameOf.get(row.authorUserId)) ||
          (row.botId && nameOf.get(row.botId)) ||
          (row.role === "bot" ? (chat.botName ?? "agente") : row.role),
        text: koalaJohnnyReviewBlockText(row.blocks),
        runId: row.runId,
        runStatus: run?.status ?? null,
        runError: run?.error ?? null,
        tools: first && row.runId ? (calls.get(row.runId) ?? []) : [],
      };
    });
  });
}

/** The accounts that act as Johnny in this space: their own messages are never «unanswered». */
export async function koalaJohnnyReviewJohnnyAccounts(
  prisma: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
): Promise<string[]> {
  const rows = await runAsSystem(
    REASON,
    () =>
      prisma.$queryRaw<Array<{ userId: string }>>`
      SELECT "userId" FROM koala_support_people WHERE "spaceId" = ${spaceId}`,
  );
  return rows.map((row) => row.userId);
}
