import { randomUUID } from "node:crypto";
import type { RealtimeFanout } from "@rakazo/adapter-kit";
import type { MessageBlock } from "@rakazo/contracts";
import { ClientError, QUEUE_HOLDING_RUN_STATUSES } from "@rakazo/core";
import type { Prisma, PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { IsolationError } from "./database/scope.js";
import { THREAD_LOCK_TRANSACTION_OPTIONS } from "./database/transaction-retry.js";
import { HOLDS_CHAT } from "./runs/chat-holding-runs.js";
import { appendEventInTransaction } from "./threads/events.js";
import { createThreadMessageInTransaction, loadMessageAuthor } from "./threads/messages.js";

/**
 * Koala fork, Johnny (20/11/2026): the support agent of a company and the hand-off of a case to
 * the direction of the project. Every read and write runs in the caller's tenant context; the
 * policies and the koala_johnny_* functions of migration 29990125000000 decide what it sees.
 */
export type KoalaJohnnyScope = { spaceId: string; userId: string };
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "$transaction">;
type Reader = Pick<Prisma.TransactionClient, "$queryRaw">;

/** SQLSTATE the hand-off trigger raises when the hourly limit is reached. */
export const KOALA_JOHNNY_LIMIT_SQLSTATE = "53400";
export const KOALA_JOHNNY_SUMMARY_MAX = 600;
export const KOALA_JOHNNY_CHECKED_MAX = 1_500;
export const KOALA_JOHNNY_ERROR_MAX = 1_000;
export const KOALA_JOHNNY_REPLY_MAX = 4_000;

export class KoalaJohnnyLimitError extends Error {
  constructor() {
    super("Hand-off limit reached for this hour");
    this.name = "KoalaJohnnyLimitError";
  }
}

/** An agent already called Johnny, or a person wrote «@Johnny», in this chat a moment ago. */
export class KoalaJohnnyChatWaitError extends Error {
  constructor() {
    super("Johnny was called from this chat in the last 10 minutes");
    this.name = "KoalaJohnnyChatWaitError";
  }
}

/** The turn answers a message of Johnny: an agent never calls him back from it. */
export class KoalaJohnnyLoopError extends Error {
  constructor() {
    super("An agent never calls Johnny in answer to Johnny");
    this.name = "KoalaJohnnyLoopError";
  }
}

/**
 * Johnny's diagnosis reads: one read-only transaction, so not even a mistaken query of a
 * diagnosis tool can change a row. The caller must be the owner or an administrator.
 */
export async function koalaJohnnyRead<T>(db: Db, read: (tx: Reader) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const [allowed] = await tx.$queryRaw<
      Array<{ ok: boolean }>
    >`SELECT koala_johnny_manager() AS ok`;
    if (!allowed?.ok) throw new IsolationError();
    return read(tx);
  });
}

/** Whether the person in the context may use this agent as Johnny: it is Johnny, they manage. */
export async function koalaJohnnyMayUse(db: Pick<PrismaClient, "$queryRaw">, botId: string) {
  const [row] = await db.$queryRaw<
    Array<{ ok: boolean }>
  >`SELECT koala_johnny_may_use(${botId}) AS ok`;
  return row?.ok === true;
}

/** The company's Johnny agents, for owner and administrators; empty for everyone else. */
export async function koalaJohnnyAgents(db: Pick<PrismaClient, "$queryRaw">): Promise<string[]> {
  const rows = await db.$queryRaw<Array<{ id: string }>>`SELECT koala_johnny_agents() AS id`;
  return rows.map((row) => row.id);
}

/** Mark an agent of the company as Johnny. Owner or administrator only (the policies say so). */
export async function koalaJohnnyEnable(
  db: Pick<PrismaClient, "$executeRaw" | "$queryRaw">,
  scope: KoalaJohnnyScope,
  botId: string,
) {
  // Koala fork, altro spazio (21/11/2026): an agent this space does not see is «not found», not
  // the database's refusal surfacing as an internal error.
  const [bot] = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM bots WHERE id = ${botId} AND "spaceId" = ${scope.spaceId}`;
  if (!bot) throw new IsolationError();
  await db.$executeRaw`INSERT INTO koala_support_agents ("botId","spaceId","createdByUserId")
    VALUES (${botId},${scope.spaceId},${scope.userId}) ON CONFLICT ("botId") DO NOTHING`;
}

export type KoalaJohnnyTurn = {
  runId: string;
  botId: string;
  agentName: string;
  status: string;
  trigger: string;
  error: string | null;
  createdAt: Date;
  completedAt: Date | null;
  threadId: string;
};

export function koalaJohnnyTurnErrors(
  tx: Reader,
  options: { max?: number; runId?: string; threadId?: string } = {},
): Promise<KoalaJohnnyTurn[]> {
  return tx.$queryRaw<KoalaJohnnyTurn[]>`
    SELECT * FROM koala_johnny_turn_errors(${options.max ?? 10}::int, ${options.runId ?? null}::text,
      ${options.threadId ?? null}::text)`;
}

export type KoalaJohnnyDecision = {
  createdAt: Date;
  botId: string | null;
  purpose: string;
  toolName: string | null;
  dataClass: string;
  destination: string;
  outcome: string;
  reason: string | null;
  durationMs: bigint | null;
  excludedCount: number;
  usedRequested: boolean;
};

export function koalaJohnnyModelDecisions(
  tx: Reader,
  options: { max?: number; runId?: string } = {},
): Promise<KoalaJohnnyDecision[]> {
  return tx.$queryRaw<KoalaJohnnyDecision[]>`
    SELECT * FROM koala_johnny_model_decisions(${options.max ?? 10}::int, ${options.runId ?? null}::text)`;
}

export type KoalaJohnnyComputer = {
  botId: string;
  agentName: string;
  kind: string | null;
  state: string | null;
  runningSince: Date | null;
  updatedAt: Date | null;
  diskUsedBytes: bigint | null;
  diskFreeBytes: bigint | null;
};

export function koalaJohnnyComputers(tx: Reader): Promise<KoalaJohnnyComputer[]> {
  return tx.$queryRaw<KoalaJohnnyComputer[]>`SELECT * FROM koala_johnny_computers()`;
}

export async function koalaJohnnyQueue(tx: Reader) {
  const [row] = await tx.$queryRaw<
    Array<{ queuedLate: bigint; leaseExpired: bigint; failedLastHour: bigint }>
  >`SELECT * FROM koala_johnny_queue()`;
  return {
    queuedLate: Number(row?.queuedLate ?? 0),
    leaseExpired: Number(row?.leaseExpired ?? 0),
    failedLastHour: Number(row?.failedLastHour ?? 0),
  };
}

export type KoalaJohnnyCaseInput = {
  kind: "handoff" | "mention" | "agent" | "follow";
  agentBotId?: string | null;
  /** The agent that calls Johnny, for a case of kind "agent". */
  callerBotId?: string | null;
  chatThreadId?: string | null;
  chatBotId?: string | null;
  chatGroupId?: string | null;
  sourceRunRef?: string | null;
  sourceMessageRef?: string | null;
  summary?: string;
  checked?: string;
  turnRunRef?: string | null;
  turnAt?: Date | null;
  turnError?: string | null;
};

function clip(text: string | null | undefined, max: number) {
  const value = (text ?? "").replace(/\s+/g, " ").trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** A case for the direction, passed by the person in the context. The trigger limits the hour. */
export async function koalaJohnnyPassCase(
  db: Pick<PrismaClient, "$executeRaw" | "$queryRaw">,
  scope: KoalaJohnnyScope,
  input: KoalaJohnnyCaseInput,
): Promise<{ id: string; already: boolean }> {
  // One case per message of a person: asking twice in the same message passes it once.
  if (input.sourceMessageRef) {
    const [existing] = await db.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM koala_support_requests WHERE "sourceMessageRef" = ${input.sourceMessageRef}
        AND "spaceId" = ${scope.spaceId} LIMIT 1`;
    if (existing) return { id: existing.id, already: true };
  }
  const id = randomUUID();
  try {
    await db.$executeRaw`INSERT INTO koala_support_requests (id,"spaceId",kind,"agentBotId",
      "callerBotId","chatThreadId","chatBotId","chatGroupId","sourceRunRef","sourceMessageRef",
      "requestedByUserId",summary,checked,"turnRunRef","turnAt","turnError")
      VALUES (${id},${scope.spaceId},${input.kind},${input.agentBotId ?? null},${input.callerBotId ?? null},
        ${input.chatThreadId ?? null},${input.chatBotId ?? null},${input.chatGroupId ?? null},${input.sourceRunRef ?? null},
        ${input.sourceMessageRef ?? null},${scope.userId},
        ${clip(input.summary, KOALA_JOHNNY_SUMMARY_MAX)},${clip(input.checked, KOALA_JOHNNY_CHECKED_MAX)},
        ${input.turnRunRef ? clip(input.turnRunRef, 64) : null},${input.turnAt ?? null},
        ${input.turnError ? clip(input.turnError, KOALA_JOHNNY_ERROR_MAX) : null})`;
  } catch (error) {
    const text = errorText(error);
    if (text.includes("hand-off limit reached")) throw new KoalaJohnnyLimitError();
    if (text.includes("one call per chat every")) throw new KoalaJohnnyChatWaitError();
    if (text.includes("never calls Johnny in answer to Johnny")) throw new KoalaJohnnyLoopError();
    if (input.sourceMessageRef && /23505|unique/i.test(errorText(error))) {
      const [existing] = await db.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM koala_support_requests WHERE "sourceMessageRef" = ${input.sourceMessageRef}
          AND "spaceId" = ${scope.spaceId} LIMIT 1`;
      if (existing) return { id: existing.id, already: true };
    }
    throw error;
  }
  return { id, already: false };
}

/**
 * Koala fork, collaudo 21/11/2026: whether a case left this chat within the window in which the
 * database refuses an agent's call (`koala_support_chat_window`, 10 minutes). Asked as the system:
 * a member does not read the cases, only this yes or no for the chat of their own turn.
 */
export function koalaJohnnyChatWaiting(
  prisma: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
  threadId: string,
): Promise<boolean> {
  return runAsSystem("koala johnny: the chat's call window", async () => {
    const [row] = await prisma.$queryRaw<Array<{ waiting: boolean }>>`
      SELECT EXISTS (SELECT 1 FROM koala_support_requests WHERE "spaceId" = ${spaceId}
        AND "chatThreadId" = ${threadId}
        AND "createdAt" > CURRENT_TIMESTAMP - koala_support_chat_window()) AS waiting`;
    return row?.waiting === true;
  });
}

function errorText(error: unknown): string {
  if (!(error instanceof Error)) return "";
  const meta = (error as { meta?: unknown }).meta;
  return `${error.message} ${String((error as { code?: unknown }).code ?? "")} ${meta ? JSON.stringify(meta) : ""}`;
}

export type KoalaJohnnyCase = {
  id: string;
  spaceId: string;
  kind: "handoff" | "mention" | "agent" | "follow";
  agentBotId: string | null;
  callerBotId: string | null;
  callerName: string | null;
  chatThreadId: string | null;
  chatBotId: string | null;
  chatGroupId: string | null;
  requestedByUserId: string | null;
  requestedByName: string | null;
  summary: string;
  checked: string;
  turnRunRef: string | null;
  turnAt: Date | null;
  turnError: string | null;
  status: "open" | "closed";
  createdAt: Date;
  closedAt: Date | null;
  /** Koala fork, lo stato di Johnny si vede (22/11/2026): the bridge confirmed the hand-over. */
  deliveredAt: Date | null;
};

/** Open cases of this company, oldest first, or one case by id. */
export function koalaJohnnyCases(
  db: Pick<PrismaClient, "$queryRaw">,
  options: { id?: string; openOnly?: boolean } = {},
): Promise<KoalaJohnnyCase[]> {
  return db.$queryRaw<KoalaJohnnyCase[]>`
    SELECT r.id, r."spaceId", r.kind, r."agentBotId", r."callerBotId", r."callerName",
      r."chatThreadId", r."chatBotId", r."chatGroupId",
      r."requestedByUserId", u.name AS "requestedByName", r.summary, r.checked, r."turnRunRef",
      r."turnAt", r."turnError", r.status, r."createdAt", r."closedAt", r."deliveredAt"
    FROM koala_support_requests r LEFT JOIN "user" u ON u.id = r."requestedByUserId"
    WHERE r."spaceId" = NULLIF(current_setting('app.space_id', true), '')
      AND (${options.id ?? null}::text IS NULL OR r.id = ${options.id ?? null}::text)
      AND (${options.openOnly === true} = false OR r.status = 'open')
    ORDER BY r."createdAt" ASC
    LIMIT 100`;
}

/**
 * A message in a chat that wakes no agent: the person's words stay where they wrote them. Used
 * for the direction's answer and for a message that only calls Johnny.
 */
export async function koalaJohnnyPostQuietMessage(
  tx: Prisma.TransactionClient,
  scope: KoalaJohnnyScope,
  chat: { threadId: string; botId?: string | null; groupId?: string | null },
  blocks: MessageBlock[],
  clientNonce?: string,
) {
  await tx.$queryRaw`SELECT id FROM threads WHERE id = ${chat.threadId} FOR UPDATE`;
  const author = await loadMessageAuthor(tx, scope.userId);
  const message = await createThreadMessageInTransaction(tx, {
    threadId: chat.threadId,
    role: "user",
    authorUserId: scope.userId,
    blocks,
    clientNonce,
  });
  if (chat.groupId)
    await tx.chatGroup.update({ where: { id: chat.groupId }, data: { updatedAt: new Date() } });
  const event = await appendEventInTransaction(tx, {
    spaceId: scope.spaceId,
    threadId: chat.threadId,
    // A group event names no agent; the thread id is the group's neutral identity.
    botId: chat.botId ?? chat.threadId,
    type: "thread.message.created",
    payload: {
      messageId: message.id,
      seq: message.seq,
      role: "user",
      blocks: message.blocks,
      author,
      runIds: [],
      personCallOnly: true,
    },
  });
  return { message, eventSeq: event.seq };
}

/** A note in the chat where Johnny was called: he answers in his own chat, opened by its link. */
export async function koalaJohnnyPostElsewhereNote(
  tx: Prisma.TransactionClient,
  scope: KoalaJohnnyScope,
  chat: { threadId: string; botId?: string | null },
  johnnyBotId: string,
) {
  const blocks: MessageBlock[] = [
    { kind: "meta", text: "Johnny ti risponde nella sua chat →", koalaJohnnyBotId: johnnyBotId },
  ];
  const message = await createThreadMessageInTransaction(tx, {
    threadId: chat.threadId,
    role: "system",
    blocks,
    ...(chat.botId ? { botId: chat.botId } : {}),
  });
  const event = await appendEventInTransaction(tx, {
    spaceId: scope.spaceId,
    threadId: chat.threadId,
    botId: chat.botId ?? chat.threadId,
    type: "thread.message.created",
    payload: { messageId: message.id, seq: message.seq, role: "system", blocks },
  });
  return { message, eventSeq: event.seq };
}

/** Remember that the person in the context is Johnny in this company (owner or admin only). */
export async function koalaJohnnyMarkPerson(
  db: Pick<PrismaClient, "$executeRaw">,
  scope: KoalaJohnnyScope,
) {
  await db.$executeRaw`INSERT INTO koala_support_people ("spaceId","userId")
    VALUES (${scope.spaceId},${scope.userId}) ON CONFLICT DO NOTHING`;
}

/** Whether Johnny wrote this message of the company in the context: never answered back to. */
export async function koalaJohnnyWrote(
  db: Pick<PrismaClient, "$queryRaw"> | Reader,
  messageId: string,
): Promise<boolean> {
  const [row] = await db.$queryRaw<
    Array<{ ok: boolean }>
  >`SELECT koala_johnny_wrote(${messageId}) AS ok`;
  return row?.ok === true;
}

/** Whether this account acts as Johnny in the company of the context. Owner and admins only. */
export async function koalaJohnnyIsPerson(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaJohnnyScope,
): Promise<boolean> {
  const rows = await db.$queryRaw<Array<{ userId: string }>>`
    SELECT "userId" FROM koala_support_people
    WHERE "spaceId" = ${scope.spaceId} AND "userId" = ${scope.userId}`;
  return rows.length > 0;
}

export type KoalaJohnnyOpenCase = {
  /** Koala fork, «Johnny segue questa chat»: "follow" is a message in a chat Johnny follows. */
  kind: string;
  chatThreadId: string;
  chatBotId: string | null;
  chatGroupId: string | null;
  /** The agent that opened the case with call_johnny; null when a person did. */
  callerBotId: string | null;
};

/** The chat of an open case of this company, for the direction's answer. */
export async function koalaJohnnyOpenCase(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaJohnnyScope,
  id: string,
): Promise<KoalaJohnnyOpenCase> {
  const [row] = await db.$queryRaw<
    Array<{
      kind: string;
      status: string;
      chatThreadId: string | null;
      chatBotId: string | null;
      chatGroupId: string | null;
      callerBotId: string | null;
    }>
  >`SELECT kind, status, "chatThreadId", "chatBotId", "chatGroupId", "callerBotId"
    FROM koala_support_requests WHERE id = ${id} AND "spaceId" = ${scope.spaceId}`;
  if (!row) throw new IsolationError();
  if (row.status !== "open") throw new ClientError("CONFLICT", "The case is already closed");
  if (!row.chatThreadId) throw new ClientError("CONFLICT", "The case's chat no longer exists");
  return {
    kind: row.kind,
    chatThreadId: row.chatThreadId,
    chatBotId: row.chatBotId,
    chatGroupId: row.chatGroupId,
    callerBotId: row.callerBotId,
  };
}

/** Close an open case with the answer already written in its chat, by who wrote it. */
export async function koalaJohnnyCloseCase(
  db: Pick<PrismaClient, "$executeRaw">,
  scope: KoalaJohnnyScope,
  input: { id: string; text: string; messageId: string },
) {
  const changed = await db.$executeRaw`UPDATE koala_support_requests SET status = 'closed',
    reply = ${clip(input.text, KOALA_JOHNNY_REPLY_MAX)}, "repliedByUserId" = ${scope.userId},
    "replyMessageRef" = ${input.messageId}
    WHERE id = ${input.id} AND "spaceId" = ${scope.spaceId} AND status = 'open'`;
  if (changed !== 1) throw new ClientError("CONFLICT", "The case is already closed");
}

/**
 * Collaudo 21/11/2026: the person whose chat an open case came from, and its agent, read as the
 * system so the API can tell whether that person's turn can start. Nothing of the chat itself.
 */
export async function koalaJohnnyCaseChatOwner(
  prisma: PrismaClient,
  scope: KoalaJohnnyScope,
  id: string,
): Promise<{ userId: string; botId: string } | null> {
  const [row] = await runAsSystem(
    "koala johnny: whose chat an open case came from",
    () =>
      prisma.$queryRaw<Array<{ userId: string; botId: string }>>`
      SELECT t."userId", t."botId" FROM koala_support_requests r
      JOIN threads t ON t.id = r."chatThreadId" AND t."spaceId" = r."spaceId" AND t."botId" = r."chatBotId"
      WHERE r.id = ${id} AND r."spaceId" = ${scope.spaceId} AND r.status = 'open'`,
  );
  return row ?? null;
}

export type KoalaJohnnyCaseAnswer = {
  messageId: string;
  /** The agent's turn the answer starts, in the name of the person whose chat it is. */
  runId: string | null;
  eventSeq: number | null;
  threadId: string;
};

/**
 * Koala fork, collaudo 21/11/2026, decision of the direction: Johnny never reads a person's
 * private chat. His answer to an open case enters the case's chat through the case itself: that
 * chat only, only while the case is open, only as a message of Johnny, and the case closes with
 * it. Johnny gets no right to read the chat, and nothing of it comes back but the message's id.
 * The agent wakes as for any message, in a turn of the person whose chat it is (the run reads the
 * chat with their rights; the turn is still one that answers Johnny). Without `wake`, or with a
 * turn of the agent already holding the chat, the words stay in the chat for its next turn.
 * Run as the system: the API checked that the actor manages the company and acts as Johnny.
 */
export function koalaJohnnyAnswerThroughCase(
  prisma: PrismaClient,
  scope: KoalaJohnnyScope,
  input: { id: string; text: string; clientNonce: string; wake: boolean },
): Promise<KoalaJohnnyCaseAnswer> {
  return runAsSystem("koala johnny: an answer through its open case", () =>
    prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<
        Array<{ status: string; chatThreadId: string | null; chatBotId: string | null }>
      >`SELECT status, "chatThreadId", "chatBotId" FROM koala_support_requests
        WHERE id = ${input.id} AND "spaceId" = ${scope.spaceId} FOR UPDATE`;
      if (!row) throw new IsolationError();
      if (row.status !== "open") throw new ClientError("CONFLICT", "The case is already closed");
      if (!row.chatThreadId || !row.chatBotId)
        throw new ClientError("CONFLICT", "The case's chat no longer exists");
      await tx.$queryRaw`SELECT id FROM threads WHERE id = ${row.chatThreadId} FOR UPDATE`;
      const thread = await tx.thread.findFirst({
        where: {
          id: row.chatThreadId,
          spaceId: scope.spaceId,
          botId: row.chatBotId,
          bot: { archivedAt: null },
        },
        select: { id: true, userId: true, botId: true },
      });
      if (!thread?.botId) throw new ClientError("CONFLICT", "The case's chat no longer exists");
      const blocks: MessageBlock[] = [{ kind: "text", text: input.text }];
      const author = await loadMessageAuthor(tx, scope.userId);
      const message = await createThreadMessageInTransaction(tx, {
        threadId: thread.id,
        role: "user",
        authorUserId: scope.userId,
        blocks,
        clientNonce: input.clientNonce,
      });
      const busy =
        input.wake &&
        (await tx.run.findFirst({
          where: {
            threadId: thread.id,
            botId: thread.botId,
            status: { in: [...QUEUE_HOLDING_RUN_STATUSES] },
            ...HOLDS_CHAT,
          },
          select: { id: true },
        }));
      let runId: string | null = null;
      if (input.wake && !busy) {
        const task = await tx.task.create({
          data: {
            spaceId: scope.spaceId,
            botId: thread.botId,
            threadId: thread.id,
            userId: thread.userId,
            prompt: input.text,
            status: "queued",
          },
        });
        const run = await tx.run.create({
          data: {
            spaceId: scope.spaceId,
            botId: thread.botId,
            threadId: thread.id,
            taskId: task.id,
            userId: thread.userId,
            status: "queued",
            trigger: "user",
            sourceMessageId: message.id,
          },
          select: { id: true },
        });
        runId = run.id;
        await tx.message.update({ where: { id: message.id }, data: { runId } });
      }
      const event = await appendEventInTransaction(tx, {
        spaceId: scope.spaceId,
        threadId: thread.id,
        botId: thread.botId,
        type: "thread.message.created",
        ...(runId ? { runId } : {}),
        payload: {
          messageId: message.id,
          seq: message.seq,
          role: "user",
          blocks: message.blocks,
          author,
          runIds: runId ? [runId] : [],
        },
      });
      const closed = await tx.$executeRaw`UPDATE koala_support_requests SET status = 'closed',
        reply = ${clip(input.text, KOALA_JOHNNY_REPLY_MAX)}, "repliedByUserId" = ${scope.userId},
        "replyMessageRef" = ${message.id}
        WHERE id = ${input.id} AND "spaceId" = ${scope.spaceId} AND status = 'open'`;
      if (closed !== 1) throw new ClientError("CONFLICT", "The case is already closed");
      return { messageId: message.id, runId, eventSeq: event.seq, threadId: thread.id };
    }, THREAD_LOCK_TRANSACTION_OPTIONS),
  );
}

/** The topic the case trigger announces on; the payload is only the case's id. */
export function koalaJohnnyCaseTopic(spaceId: string) {
  return `koala-support:${spaceId}`;
}

export const KOALA_JOHNNY_READY = Symbol("koala johnny follow ready");

export interface KoalaJohnnyEvents {
  /** First KOALA_JOHNNY_READY once listening, then each new or changed case id of the company. */
  follow(spaceId: string, signal?: AbortSignal): AsyncGenerator<string | typeof KOALA_JOHNNY_READY>;
}

/** Without a realtime fanout the stream says ready and stays open and empty. */
export function createKoalaJohnnyEvents(realtime?: RealtimeFanout): KoalaJohnnyEvents {
  return {
    async *follow(spaceId, signal) {
      const queue: string[] = [];
      const waiters = new Set<() => void>();
      const unsubscribe = realtime
        ? await realtime
            .subscribe(koalaJohnnyCaseTopic(spaceId), (id) => {
              if (!id || id.length > 64) return;
              queue.push(id);
              for (const wake of [...waiters]) wake();
            })
            .catch(() => async () => {})
        : async () => {};
      try {
        yield KOALA_JOHNNY_READY;
        while (!signal?.aborted) {
          const next = queue.shift();
          if (next) {
            yield next;
            continue;
          }
          await new Promise<void>((resolve) => {
            const wake = () => {
              waiters.delete(wake);
              signal?.removeEventListener("abort", wake);
              resolve();
            };
            waiters.add(wake);
            signal?.addEventListener("abort", wake, { once: true });
            if (signal?.aborted) wake();
          });
        }
      } finally {
        waiters.clear();
        await unsubscribe();
      }
    },
  };
}
