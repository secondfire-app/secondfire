import { AsyncLocalStorage } from "node:async_hooks";
import { callIdFromClientNonce } from "@secondfire/core";
import type { Prisma } from "../database/client.js";

interface CallRow {
  text: string;
  /** The position taken as these words began; without one they go at the end. */
  place?: number;
  clientNonce: string;
}

/** Whose call it is, and which of the bot's messages they heard in it. */
export interface CallListener {
  threadId: string;
  userId: string;
  callId: string;
  heard: ReadonlySet<string>;
}

interface CallWrite {
  listener: CallListener;
  /** In the order they were said. The first is the message being written, the others join it. */
  rows: CallRow[];
  /** What each row was written before, by its nonce. */
  before: Map<string, string[]>;
}

const writes = new AsyncLocalStorage<CallWrite>();

/**
 * A live call takes a place in the chat as words begin, and writes them there later. The message
 * that `write` creates with the nonce of a row gets the place of that row in its own transaction,
 * with its read positions, run and event.
 */
export function atCallPlaces<T>(
  listener: CallListener,
  rows: CallRow[],
  write: () => Promise<T>,
): Promise<T> {
  return writes.run({ listener, rows, before: new Map() }, write);
}

/** The words of a call being written now, if any. */
export function callWrite() {
  return writes.getStore();
}

/** Holds the chat still and says where the message of a call goes. */
export async function callPlace(
  tx: Prisma.TransactionClient,
  threadId: string,
  clientNonce: string | undefined,
) {
  const write = writes.getStore();
  const row = write?.rows.find((one) => one.clientNonce === clientNonce);
  if (!write || !row) return undefined;
  const { userId } = write.listener;
  const { place } = row;
  if (place === undefined) return { userId };
  const thread = await tx.thread.update({
    where: { id: threadId },
    data: { nextMessageSeq: { increment: 0 } },
    select: { spaceId: true, historyCompactedUpToSeq: true },
  });
  // A chat cleared or summarized meanwhile no longer has the place; the words go at the end.
  if ((thread.historyCompactedUpToSeq ?? -1) >= place) return { userId };
  const later = await tx.message.findMany({
    where: { threadId, seq: { gt: place } },
    orderBy: { seq: "asc" },
    select: { id: true },
  });
  write.before.set(
    row.clientNonce,
    later.map(({ id }) => id),
  );
  return { userId, thread: { spaceId: thread.spaceId, nextMessageSeq: place + 1 } };
}

/** What the event of a call's message says about it, so any open chat shows it in its call card, at its place. */
export function callPlaceFields(message: { seq: number; clientNonce: string | null }) {
  const callId = callIdFromClientNonce(message.clientNonce);
  const write = writes.getStore();
  if (!write?.rows.some((row) => row.clientNonce === message.clientNonce)) return { callId };
  const placeBefore = write.before.get(message.clientNonce ?? "");
  return { callId, seq: message.seq, ...(placeBefore?.length ? { placeBefore, late: true } : {}) };
}
