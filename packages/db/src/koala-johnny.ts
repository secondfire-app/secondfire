import { randomUUID } from "node:crypto";
import type { RealtimeFanout } from "@rakazo/adapter-kit";
import type { MessageBlock } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "./database/client.js";
import { IsolationError } from "./database/scope.js";
import { THREAD_LOCK_TRANSACTION_OPTIONS } from "./database/transaction-retry.js";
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
  db: Pick<PrismaClient, "$executeRaw">,
  scope: KoalaJohnnyScope,
  botId: string,
) {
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
  kind: "handoff" | "mention";
  agentBotId?: string | null;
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
      "chatThreadId","chatBotId","chatGroupId","sourceRunRef","sourceMessageRef","requestedByUserId",
      summary,checked,"turnRunRef","turnAt","turnError")
      VALUES (${id},${scope.spaceId},${input.kind},${input.agentBotId ?? null},${input.chatThreadId ?? null},
        ${input.chatBotId ?? null},${input.chatGroupId ?? null},${input.sourceRunRef ?? null},
        ${input.sourceMessageRef ?? null},${scope.userId},
        ${clip(input.summary, KOALA_JOHNNY_SUMMARY_MAX)},${clip(input.checked, KOALA_JOHNNY_CHECKED_MAX)},
        ${input.turnRunRef ? clip(input.turnRunRef, 64) : null},${input.turnAt ?? null},
        ${input.turnError ? clip(input.turnError, KOALA_JOHNNY_ERROR_MAX) : null})`;
  } catch (error) {
    if (errorText(error).includes("hand-off limit reached")) throw new KoalaJohnnyLimitError();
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

function errorText(error: unknown): string {
  if (!(error instanceof Error)) return "";
  const meta = (error as { meta?: unknown }).meta;
  return `${error.message} ${String((error as { code?: unknown }).code ?? "")} ${meta ? JSON.stringify(meta) : ""}`;
}

export type KoalaJohnnyCase = {
  id: string;
  spaceId: string;
  kind: "handoff" | "mention";
  agentBotId: string | null;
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
};

/** Open cases of this company, oldest first, or one case by id. */
export function koalaJohnnyCases(
  db: Pick<PrismaClient, "$queryRaw">,
  options: { id?: string; openOnly?: boolean } = {},
): Promise<KoalaJohnnyCase[]> {
  return db.$queryRaw<KoalaJohnnyCase[]>`
    SELECT r.id, r."spaceId", r.kind, r."agentBotId", r."chatThreadId", r."chatBotId", r."chatGroupId",
      r."requestedByUserId", u.name AS "requestedByName", r.summary, r.checked, r."turnRunRef",
      r."turnAt", r."turnError", r.status, r."createdAt", r."closedAt"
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

/**
 * The direction's answer: one message in the case's chat, written by the person in the context,
 * and the case closed, in one transaction. The chat must be writable for them, as any message.
 */
export async function koalaJohnnyAnswerCase(
  db: Pick<PrismaClient, "$transaction">,
  scope: KoalaJohnnyScope,
  input: { id: string; text: string },
) {
  const text = input.text.trim();
  if (!text) throw new ClientError("BAD_REQUEST", "The answer is empty");
  if (text.length > KOALA_JOHNNY_REPLY_MAX)
    throw new ClientError("BAD_REQUEST", "The answer is too long");
  return db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<
      Array<{
        status: string;
        chatThreadId: string | null;
        chatBotId: string | null;
        chatGroupId: string | null;
      }>
    >`SELECT status, "chatThreadId", "chatBotId", "chatGroupId" FROM koala_support_requests
      WHERE id = ${input.id} AND "spaceId" = ${scope.spaceId} FOR UPDATE`;
    if (!row) throw new IsolationError();
    if (row.status !== "open") throw new ClientError("CONFLICT", "The case is already closed");
    if (!row.chatThreadId) throw new ClientError("CONFLICT", "The case's chat no longer exists");
    const [writable] = await tx.$queryRaw<Array<{ ok: boolean }>>`
      SELECT koala_chats_thread_space(${row.chatThreadId},${scope.userId})=${scope.spaceId}
        AND koala_can_write_thread(${row.chatThreadId},${scope.userId}) AS ok`;
    if (!writable?.ok) throw new ClientError("FORBIDDEN", "This chat is read-only for you");
    const posted = await koalaJohnnyPostQuietMessage(
      tx,
      scope,
      { threadId: row.chatThreadId, botId: row.chatBotId, groupId: row.chatGroupId },
      [{ kind: "text", text }],
      `koala-johnny-answer:${input.id}`,
    );
    await tx.$executeRaw`UPDATE koala_support_requests SET status = 'closed', reply = ${text},
      "repliedByUserId" = ${scope.userId}, "replyMessageRef" = ${posted.message.id}
      WHERE id = ${input.id}`;
    return { threadId: row.chatThreadId, eventSeq: posted.eventSeq, messageId: posted.message.id };
  }, THREAD_LOCK_TRANSACTION_OPTIONS);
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
