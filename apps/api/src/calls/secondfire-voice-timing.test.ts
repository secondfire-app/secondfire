import { callTurnKey } from "@secondfire/adapters";
import type { PrismaClient } from "@secondfire/db";
import {
  createLogger,
  createTestSink,
  getLogger,
  installLogger,
  runWithLogContext,
} from "@secondfire/logging";
import { expect, it, vi } from "vitest";
import { recordVoiceTiming } from "./secondfire-voice-timing.js";

it("keeps playback measurements separate from request and account identifiers", async () => {
  const previous = getLogger();
  const sink = createTestSink();
  installLogger(createLogger({ service: "test", sinks: [sink] }));
  try {
    await runWithLogContext({ userId: "private-user", threadId: "private-thread" }, async () => {
      for (const mode of ["regular", "fallback"] as const) {
        await recordVoiceTiming({} as PrismaClient, "private-user", {
          mode,
          outcome: "playing",
          provider: "other",
          surface: "ios",
          elapsedMs: 700,
          playbackStartMs: 700,
        });
      }
    });
    expect(sink.events.map((e) => e.mode)).toEqual(["regular", "fallback"]);
    expect(new Set(sink.events.map((e) => e.key)).size).toBe(2);
    for (const event of sink.events) {
      expect(event).toMatchObject({
        outcome: "playing",
        provider: "other",
        device: "ios",
        playbackStartMs: 700,
        delegated: false,
      });
      expect(event).not.toHaveProperty("userId");
      expect(event).not.toHaveProperty("threadId");
    }
  } finally {
    installLogger(previous);
  }
});

const NONCE = "call:11111111-1111-4111-8111-111111111111:n1";
const turn = { threadId: "thread-1", clientNonce: NONCE };
const sample = { mode: "regular", outcome: "playing", surface: "desktop", elapsedMs: 9 } as const;

async function recorded(userId: string, inputs: Parameters<typeof recordVoiceTiming>[2][]) {
  const findFirst = vi.fn(async ({ where }: { where: Record<string, string> }) =>
    where.threadId === "thread-1" && where.authorUserId === "user-1" && where.clientNonce === NONCE
      ? { id: "message-1" }
      : null,
  );
  const prisma = { message: { findFirst } } as unknown as PrismaClient;
  const previous = getLogger();
  const sink = createTestSink();
  installLogger(createLogger({ service: "test", sinks: [sink] }));
  try {
    for (const input of inputs) await recordVoiceTiming(prisma, userId, input);
  } finally {
    installLogger(previous);
  }
  return { events: sink.events, findFirst };
}

it("logs the app's own times under the key the server uses for the same turn", async () => {
  const times = { heardMs: 1_800, transcribeMs: 600, cueStartMs: 1_500, replyReadyMs: 3_500 };
  const { events } = await recorded("user-1", [{ ...sample, ...times, turn }]);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ key: callTurnKey(NONCE), ...times });
  expect(JSON.stringify(events[0])).not.toMatch(/thread-1|user-1|11111111/);
});

it("keeps another person's turn, or one that never was, apart from the server's own times", async () => {
  const stranger = await recorded("user-2", [{ ...sample, turn }]);
  const invented = await recorded("user-3", [
    { ...sample, turn: { ...turn, clientNonce: "call:c1:made-up" } },
  ]);
  for (const { events } of [stranger, invented]) {
    expect(events).toHaveLength(1);
    expect(events[0]?.key).not.toBe(callTurnKey(NONCE));
  }
});

it("stops logging one person who reports without end, and nobody else", async () => {
  const flood = Array.from({ length: 200 }, () => ({ ...sample, turn }));
  const { events, findFirst } = await recorded("flooding-user", flood);
  expect(events).toHaveLength(60);
  expect(findFirst).toHaveBeenCalledTimes(60);
  expect((await recorded("user-1", [{ ...sample, turn }])).events).toHaveLength(1);
});
