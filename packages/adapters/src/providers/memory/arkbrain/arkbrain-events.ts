import { chatHistoryRetentionDays } from "@secondfire/db";
import * as z from "zod";
import type { ArkbrainClient } from "./arkbrain-client.js";
import { ArkbrainRequestError } from "./arkbrain-client.js";
import { arkbrainSensitivity } from "./arkbrain-documents.js";

import {
  memoryEventAlreadyDeleted,
  memoryEventTooLarge,
  memorySavedWithMasking,
  memorySavedWithoutRead,
  memorySensitivityRaised,
  memoryTemporarilyUnavailable,
  memoryWriteConflict,
  memoryWriteUnconfirmed,
} from "./arkbrain-events.prompt.js";

const eventHandle = z.object({
  id: z.uuid(),
  readable: z.boolean(),
  sensitivity: arkbrainSensitivity,
  masked: z.boolean().optional(),
});

export async function writeArkbrainEvent(
  client: ArkbrainClient,
  body: Record<string, unknown>,
  protect?: (handle: z.infer<typeof eventHandle>) => Promise<boolean>,
) {
  try {
    const handle = await client("POST", "/v1/events", eventHandle, body);
    const readable = protect ? await protect(handle) : handle.readable;
    if (!readable) return memorySavedWithoutRead;
    if (handle.masked) return memorySavedWithMasking;
  } catch (error) {
    if (error instanceof ArkbrainRequestError) {
      if (error.status === 404 && error.code === "not_found") return memoryWriteUnconfirmed;
      if (error.status === 410 && error.code === "event_deleted") return memoryEventAlreadyDeleted;
    }
    throw error;
  }
}

export function arkbrainEventFailure(error: unknown) {
  if (error instanceof ArkbrainRequestError) {
    if (error.status === 401 || error.status === 404 || error.code === "consent_required")
      return { error: memoryTemporarilyUnavailable, terminal: true };
    if (error.status === 413) return { error: memoryEventTooLarge, terminal: true };
    if (error.code === "sensitivity_raised")
      return { error: memorySensitivityRaised, terminal: true };
    if (error.code === "idempotency_conflict")
      return { error: memoryWriteConflict, terminal: true };
  }
  return { error: memoryTemporarilyUnavailable, terminal: false };
}

export function conversationExpiry(occurredAt: string) {
  const days = chatHistoryRetentionDays();
  return days === null
    ? undefined
    : new Date(Date.parse(occurredAt) + days * 86_400_000).toISOString();
}
