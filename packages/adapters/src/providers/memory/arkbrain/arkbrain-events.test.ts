import { expect, it } from "vitest";
import type { ArkbrainClient } from "./arkbrain-client.js";
import { ArkbrainRequestError } from "./arkbrain-client.js";
import { arkbrainEventFailure, writeArkbrainEvent } from "./arkbrain-events.js";

it("accepts the minimal unreadable acknowledgement from an idempotent write", async () => {
  const client: ArkbrainClient = async (_method, _path, schema) =>
    schema.parse({ id: "00000000-0000-4000-8000-000000000001", readable: false, sensitivity: 3 });
  await expect(writeArkbrainEvent(client, {})).resolves.toBe(
    "Memory saved, but this agent cannot read it.",
  );
});

it.each([
  [404, "not_found", "Arkbrain could not confirm whether the memory was saved."],
  [410, "event_deleted", "This memory was already deleted."],
])("settles an event write after HTTP %i with %s", async (status, code, notice) => {
  const client: ArkbrainClient = async () => {
    throw new ArkbrainRequestError(status, undefined, code);
  };
  await expect(writeArkbrainEvent(client, {})).resolves.toBe(notice);
});

it.each([
  [401, "unauthorized", true],
  [404, "not_found", true],
  [503, "unavailable", false],
  [429, "rate_limited", false],
  [413, undefined, true],
  [422, "sensitivity_raised", true],
])("classifies an event failure with status %i", (status, code, terminal) => {
  expect(arkbrainEventFailure(new ArkbrainRequestError(status, 1_000, code)).terminal).toBe(
    terminal,
  );
});
