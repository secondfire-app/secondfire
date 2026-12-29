import { AsyncLocalStorage } from "node:async_hooks";
import { callIdFromClientNonce } from "@secondfire/core";
import type { Prisma } from "../database/client.js";

interface Spot {
  place: number;
  /** The one message that goes there. */
  clientNonce: string;
  /** What that message was written before. */
  before?: string[];
}

const spots = new AsyncLocalStorage<Spot>();

/**
 * A live call takes a place in the chat as words are first heard, and writes them there later.
 * The message carrying `clientNonce` that `write` creates gets that place in its own
 * transaction, with its read positions, run and event.
 */
export function atCallPlace<T>(
  place: number | undefined,
  clientNonce: string,
  write: () => Promise<T>,
): Promise<T> {
  return place === undefined ? write() : spots.run({ place, clientNonce }, write);
}

/** Holds the chat still and says where the message goes, if a call took a place for it. */
export async function callPlace(
  tx: Prisma.TransactionClient,
  threadId: string,
  clientNonce: string | undefined,
) {
  const spot = spots.getStore();
  if (!spot || spot.clientNonce !== clientNonce) return undefined;
  const thread = await tx.thread.update({
    where: { id: threadId },
    data: { nextMessageSeq: { increment: 0 } },
    select: { spaceId: true, historyCompactedUpToSeq: true },
  });
  // A chat cleared or summarized meanwhile no longer has the place; the words go at the end.
  if ((thread.historyCompactedUpToSeq ?? -1) >= spot.place) return undefined;
  const later = await tx.message.findMany({
    where: { threadId, seq: { gt: spot.place } },
    orderBy: { seq: "asc" },
    select: { id: true },
  });
  spot.before = later.map(({ id }) => id);
  return {
    thread: { spaceId: thread.spaceId, nextMessageSeq: spot.place + 1 },
    /** Something was written after the words, which their writer has not necessarily seen. */
    later: later.length > 0,
  };
}

/**
 * What the event of a call's message says about it. A placed one carries its position, so a chat
 * already on screen, or opened later at an older page, shows it there.
 */
export function callPlaceFields(message: { seq: number; clientNonce: string | null }) {
  const callId = callIdFromClientNonce(message.clientNonce);
  const spot = spots.getStore();
  if (!spot || spot.clientNonce !== message.clientNonce || spot.place !== message.seq) {
    return { callId };
  }
  return {
    callId,
    seq: message.seq,
    ...(spot.before?.length ? { placeBefore: spot.before } : {}),
  };
}
