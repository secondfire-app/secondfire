import type { NativeDeviceOperation } from "@secondfire/contracts";
import { expect, it, vi } from "vitest";
import { unaskedReadNotice } from "./secondfire-unasked-read.js";
import { verifyMacClaim } from "./verify-claim.js";

const reads: NativeDeviceOperation[] = [
  { action: "read_mac_messages", input: {} },
  { action: "search_mac_mail", input: { query: "invoice" } },
  { action: "read_mac_mail", input: { messageId: "<a@example.test>" } },
];

function verify(operation: NativeDeviceOperation, answer: object, refused = vi.fn()) {
  const request = {
    botId: "bot",
    id: "id",
    runId: "run",
    threadId: "thread",
    remainingMs: 5000,
    deviceKey: "mac-v1:00000000-0000-4000-8000-000000000000",
    operation,
  };
  // The page's own claim that the owner was asked counts for nothing.
  return verifyMacClaim(
    "https://app.example/chat",
    { ...request, ownerAsked: true },
    "attempt",
    new AbortController().signal,
    async () => Response.json({ json: { ...request, ...answer } }),
    refused,
  );
}

it.each(reads)("reads only when the server says the owner was asked: $action", async (read) => {
  const refused = vi.fn();
  expect(await verify(read, {}, refused)).toBe(false);
  expect(refused).toHaveBeenCalledWith("run");
  expect(await verify(read, { ownerAsked: true })).toBe(true);
});

it("leaves the other Mac apps alone with an older server", async () => {
  const refused = vi.fn();
  expect(await verify({ action: "search_notes", input: { query: "club" } }, {}, refused)).toBe(
    true,
  );
  expect(refused).not.toHaveBeenCalled();
});

it("explains the refusal once per run", () => {
  const show = vi.fn(async () => undefined);
  const notice = unaskedReadNotice(show);
  for (const run of ["one", "one", "two"]) notice(run);
  expect(show).toHaveBeenCalledTimes(2);
});
