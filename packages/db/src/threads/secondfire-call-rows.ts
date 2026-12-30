import type { MessageAuthor } from "@secondfire/contracts";
import { CALL_CLIENT_NONCE_PREFIX } from "@secondfire/core";
import type { Prisma, PrismaClient } from "../database/client.js";
import {
  THREAD_LOCK_TRANSACTION_OPTIONS,
  withTransactionRetry,
} from "../database/transaction-retry.js";
import type { AppendEventInput } from "./events.js";
import { storedMessageBlocks } from "./message-blocks.js";
import { createThreadMessageInTransaction } from "./messages.js";
import type { CallListener } from "./secondfire-call-place.js";
import { callPlaceFields, callWrite } from "./secondfire-call-place.js";
import { withoutPeerRunMessages } from "./visible-messages.js";

export { callPlaceFields };

type Sent<Event, Busy> = {
  input: { spaceId: string; threadId: string; botId: string; userId: string; clientNonce?: string };
  author: MessageAuthor | undefined;
  /** The work these words start, or else the one in progress. */
  run: { id: string } | null | undefined;
  busy: Busy | null | undefined;
  /** Whether the work in progress takes them; if not they wait for a later one. */
  steersRun: (busy: Busy) => boolean;
  event: Event;
};

/**
 * Words handed to the bot together are one piece of work, also when something was written between
 * them. The rows after the first join its run in the same transaction, as if typed right after.
 */
export async function sendCallRows<Event, Busy extends { id: string }>(
  tx: Prisma.TransactionClient,
  { input, author, run, busy, steersRun, event }: Sent<Event, Busy>,
  appendEvent: (
    tx: Prisma.TransactionClient,
    event: AppendEventInput & { botId: string },
  ) => Promise<Event>,
): Promise<Event> {
  const write = callWrite();
  if (!write || write.rows[0]?.clientNonce !== input.clientNonce) return event;
  const { spaceId, threadId, botId, userId } = input;
  const runId = run?.id ?? busy?.id;
  const held = !run && !!busy && !steersRun(busy);
  let last = event;
  for (const { text, clientNonce } of write.rows.slice(1)) {
    const blocks = [{ kind: "text" as const, text }];
    const message = await createThreadMessageInTransaction(tx, {
      ...{ threadId, role: "user", blocks, clientNonce },
      authorUserId: write.listener.userId,
    });
    await tx.steeringMessage.create({
      data: { messageId: message.id, botId, userId, runId: held ? null : runId },
    });
    await tx.message.update({ where: { id: message.id }, data: { runId } });
    last = await appendEvent(tx, {
      ...{ spaceId, threadId, botId, runId, type: "thread.message.created" },
      payload: { messageId: message.id, role: "user", blocks, author, ...callPlaceFields(message) },
    });
  }
  await readToFirstUnknown(tx, write.listener);
  return last;
}

/**
 * Moves the caller's read position up to the first message they neither wrote, said, saw nor
 * heard. Speaking in the chat is not reading it. Says whether the chat became read.
 */
export async function readToFirstUnknown(
  tx: Prisma.TransactionClient,
  { threadId, userId, callId, heard }: CallListener,
): Promise<boolean> {
  const [thread] = await tx.$queryRaw<Array<{ nextMessageSeq: number }>>`
    SELECT "nextMessageSeq" FROM threads WHERE id = ${threadId} FOR SHARE`;
  const [read] = await tx.$queryRaw<Array<{ unread: boolean; lastReadSeq: number }>>`
    SELECT unread, "lastReadSeq" FROM thread_reads
    WHERE "threadId" = ${threadId} AND "userId" = ${userId} FOR UPDATE`;
  if (!thread || !read) return false;
  const spoken = `${CALL_CLIENT_NONCE_PREFIX}${callId}:`;
  const notes = [`${spoken}marker`, `${spoken}request`];
  let unknown: number | undefined;
  for (let after = read.lastReadSeq; read.unread && unknown === undefined; ) {
    const page = await tx.message.findMany({
      where: { threadId, seq: { gt: after } },
      orderBy: { seq: "asc" },
      take: 32,
    });
    const known = (row: (typeof page)[number]) =>
      row.authorUserId === userId ||
      (row.clientNonce?.startsWith(spoken) && !notes.includes(row.clientNonce)) ||
      // Files and cards of an answer cannot be heard.
      (heard.has(row.id) &&
        storedMessageBlocks(row).every(({ kind }) => kind === "text" || kind === "steps"));
    const unseen = page.filter((row) => !known(row));
    unknown = (await withoutPeerRunMessages(tx, unseen))[0]?.seq;
    if (page.length < 32) break;
    after = page.at(-1)!.seq;
  }
  const unread = unknown !== undefined;
  await tx.threadRead.update({
    where: { threadId_userId: { threadId, userId } },
    data: {
      unread,
      lastReadSeq: Math.max(read.lastReadSeq, (unknown ?? thread.nextMessageSeq) - 1),
    },
  });
  return read.unread && !unread;
}

/** The caller heard one more answer. */
export function markHeardInCall(prisma: PrismaClient, listener: CallListener): Promise<boolean> {
  return withTransactionRetry(() =>
    prisma.$transaction((tx) => readToFirstUnknown(tx, listener), THREAD_LOCK_TRANSACTION_OPTIONS),
  );
}
