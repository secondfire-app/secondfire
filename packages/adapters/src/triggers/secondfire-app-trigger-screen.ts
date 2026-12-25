import type { NormalizedAppTriggerEvent } from "@rakazo/adapter-kit";
import { ClientError } from "@rakazo/core";
import { screenGmailEventBatch } from "../mcp/secondfire-mail-screen.js";

/**
 * An email that starts a routine passes the same screen as one a bot opens. A refused email starts
 * nothing. When the screen does not answer, the error makes the sender deliver the event again.
 */
export async function screenAppTriggerEvent(
  event: NormalizedAppTriggerEvent,
): Promise<NormalizedAppTriggerEvent | undefined> {
  if (event.app !== "gmail") return event;
  const { fields, payload, summaryText } = event;
  try {
    const [screened] = await screenGmailEventBatch("https://gmailmcp.googleapis.com", event.event, [
      { eventId: event.idempotencyKey, timestamp: "", data: { fields, payload, summaryText } },
    ]);
    return screened && { ...event, ...screened.data };
  } catch (error) {
    if (error instanceof ClientError && error.kind !== "SERVICE_UNAVAILABLE") return;
    throw error;
  }
}
