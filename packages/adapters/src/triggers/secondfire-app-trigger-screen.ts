import type { NormalizedAppTriggerEvent } from "@rakazo/adapter-kit";
import { ClientError } from "@rakazo/core";
import { warnExpectedFailure } from "@rakazo/logging";
import { screenGmailEventBatch } from "../mcp/secondfire-mail-screen.js";
import { defaultModelArmorClient } from "../mcp/secondfire-model-armor.js";

// A catalog can provide the app separately or derive it from the event slug.
// Unknown Google events must not start a routine while screening is configured.
const gmailEvents = new Set([
  "gmail_new_gmail_message",
  "googlesuper_new_message",
  "gmail-new-email-received",
  "google_mail-new-email",
]);

/**
 * An email that starts a routine passes the same screen as one a bot opens. A refused email starts
 * nothing. When the screen does not answer, the request answers 503 so the sender delivers the
 * event again.
 */
export async function screenAppTriggerEvent(
  event: NormalizedAppTriggerEvent,
): Promise<NormalizedAppTriggerEvent | undefined> {
  const app = event.app.trim().toLowerCase();
  const slug = event.event.trim().toLowerCase();
  if (!(app === "gmail" && slug === "message.received") && !gmailEvents.has(slug)) {
    const google = [app, slug].some((id) => id.startsWith("google") || id.startsWith("gmail"));
    return google && defaultModelArmorClient() ? undefined : event;
  }
  const { fields, payload, summaryText } = event;
  try {
    const [screened] = await screenGmailEventBatch("https://gmailmcp.googleapis.com", event.event, [
      { eventId: event.idempotencyKey, timestamp: "", data: { fields, payload, summaryText } },
    ]);
    return screened && { ...event, ...screened.data };
  } catch (error) {
    if (!(error instanceof ClientError)) throw error;
    if (error.kind !== "SERVICE_UNAVAILABLE") return;
    warnExpectedFailure("secondfire.gmail_screen.event_deferred", error);
    throw error;
  }
}
