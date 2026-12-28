import type { NormalizedAppTriggerEvent } from "@secondfire/adapter-kit";
import { ClientError } from "@secondfire/core";
import { warnExpectedFailure } from "@secondfire/logging";
import { screenGmailEventBatch } from "../mcp/secondfire-mail-screen.js";

// A catalog can provide the app separately or derive it from the event slug.
function isGoogle(name: string) {
  const id = name.trim().toLowerCase();
  return id.startsWith("google") || id.startsWith("gmail");
}

export async function screenAppTriggerEvent(
  event: NormalizedAppTriggerEvent,
): Promise<NormalizedAppTriggerEvent | undefined> {
  if (!isGoogle(event.app) && !isGoogle(event.event)) return event;
  const { fields, payload, summaryText } = event;
  try {
    // The screen logs refusals. Keep webhook data out of its log label.
    const [screened] = await screenGmailEventBatch(
      "https://gmailmcp.googleapis.com",
      "google_app_trigger",
      [{ eventId: event.idempotencyKey, timestamp: "", data: { fields, payload, summaryText } }],
    );
    return screened && { ...event, ...screened.data };
  } catch (error) {
    if (!(error instanceof ClientError)) throw error;
    if (error.kind !== "SERVICE_UNAVAILABLE") return;
    // Propagate 503 before the cursor moves so the sender can retry.
    warnExpectedFailure("secondfire.gmail_screen.event_deferred", error);
    throw error;
  }
}
