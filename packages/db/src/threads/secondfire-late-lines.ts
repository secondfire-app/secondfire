import type { Prisma } from "../database/client.js";

/** Far more than happens between two reads that were asked for together. */
const RECENT_EVENTS = 1_000;

interface LastEvent {
  seq: number;
  /** Messages a call wrote before others that were there already (`callPlaceFields`). */
  late: string[];
}

/**
 * The last event of a chat, and the lines that calls wrote late in the events after `since`. A
 * chat that catches up with a page instead of with those events cannot tell that it lacks them.
 * `since`: the last event it has, `null` when it has none and reads a page at the same time.
 */
export async function lastEventWithLateLines(
  tx: Prisma.TransactionClient,
  threadId: string,
  since: number | null,
): Promise<LastEvent | undefined> {
  const [last] = await tx.$queryRaw<LastEvent[]>`
    SELECT last.seq, ARRAY(
      SELECT payload->>'messageId' FROM events
      WHERE "threadId" = ${threadId} AND seq > COALESCE(${since}::int, last.seq - ${RECENT_EVENTS}::int)
        AND type = 'thread.message.created' AND payload->>'late' = 'true'
    ) AS late
    FROM (
      SELECT seq FROM events WHERE "threadId" = ${threadId} ORDER BY seq DESC LIMIT 1
    ) last`;
  return last;
}
