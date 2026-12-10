import { afterEach, expect, it, vi } from "vitest";
import type { PrismaClient } from "../database/client.js";
import { callAnswerText, ringingCallForThread } from "./koala-call-text.js";
import {
  redactRestrictedThreadPreviews,
  restrictedMemoryThreadIds,
} from "./koala-thread-previews.js";

const db = {
  $queryRaw: vi.fn(async () => [{ id: "reserved" }]),
} as unknown as Pick<PrismaClient, "$queryRaw">;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("clears preview blocks for marked threads and leaves other threads intact", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const blocks = [{ kind: "text", text: "Sample project update" }];
  const rows = [
    { threadId: "reserved", blocks },
    { threadId: "ordinary", blocks },
  ];
  await expect(redactRestrictedThreadPreviews(db, rows)).resolves.toEqual([
    { threadId: "reserved", blocks: [] },
    rows[1],
  ]);
  expect(rows[0]?.blocks).toEqual(blocks);
});

it("keeps ringing and pickup metadata while clearing the marked thread's call text", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const now = new Date("2026-08-20T00:00:00Z");
  vi.spyOn(Date, "now").mockReturnValue(now.getTime());
  const text = { reason: "Sample follow-up", opening: "Sample greeting" };
  const ring = { callId: "call-1", expiresAt: "2026-08-20T00:00:45Z" };
  const block = { kind: "call_request", status: "ringing", ...text, ...ring };
  const message = { threadId: "reserved", role: "bot", blocks: [block] };
  const restricted = await restrictedMemoryThreadIds(db, ["reserved", "ordinary"]);

  expect(ringingCallForThread(message, restricted)).toEqual({ ...ring, reason: "", opening: "" });
  expect(ringingCallForThread({ ...message, threadId: "ordinary" }, restricted)).toEqual({
    ...ring,
    ...text,
  });
  expect(
    ringingCallForThread(
      { ...message, blocks: [{ ...block, expiresAt: now.toISOString() }] },
      restricted,
    ),
  ).toBeNull();
  await expect(callAnswerText(db, "reserved", block)).resolves.toEqual({ reason: "", opening: "" });
  await expect(callAnswerText(db, "ordinary", block)).resolves.toEqual(text);
});
