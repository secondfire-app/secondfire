import {
  createLogger,
  createTestSink,
  getLogger,
  installLogger,
  runWithLogContext,
} from "@rakazo/logging";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { callTurnOf, logCallTurn, noteCallTurn, takeCallTurn } from "./secondfire-call-turns.js";

const KEY = "11111111-1111-4111-8111-111111111111";
const run = { id: "run-1", userId: "user-1" };
beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => vi.useRealTimers());

it("logs how long the server took for a turn, under the app's key and nothing else", () => {
  const previous = getLogger();
  const sink = createTestSink();
  installLogger(createLogger({ service: "test", sinks: [sink] }));
  try {
    noteCallTurn("user-1", "call:c1:n1", { key: KEY });
    const turn = callTurnOf(run, "call:c1:n1");
    runWithLogContext({ userId: "user-1", runId: "run-1" }, () => {
      logCallTurn(turn, {
        startedAt: 1_000_200,
        fields: { "run.model_request_ms": 300, "run.first_text_ms": 900, "run.model_calls": 2 },
        answeredAt: 1_002_000,
        endedAt: 1_003_000,
      });
      logCallTurn(undefined, { startedAt: 0, fields: {}, endedAt: 0 });
    });
    expect(sink.events).toHaveLength(1);
    expect(sink.events[0]).toMatchObject({
      message: "voice.turn",
      key: KEY,
      startMs: 200,
      modelRequestMs: 500,
      firstTextMs: 1_100,
      answerMs: 2_000,
      endMs: 3_000,
      modelCalls: 2,
    });
    expect(JSON.stringify(sink.events[0])).not.toMatch(/user-1|run-1|c1|n1/);
  } finally {
    installLogger(previous);
  }
});

it("finds a turn only for the person who sent it, also when it answered the bot's question", () => {
  noteCallTurn("user-1", "call:c1:n2", { key: KEY, heard: "Friday…" });
  expect(callTurnOf({ id: "run-1", userId: "user-2" }, "call:c1:n2")).toBeUndefined();
  expect(callTurnOf(run, "call:c1:n2")).toMatchObject({ key: KEY, heard: "Friday…" });

  noteCallTurn("user-1", "run-1", { key: KEY.replaceAll("1", "2") });
  expect(callTurnOf(run, "call:c1:n2")?.key).toBe(KEY.replaceAll("1", "2"));
});

it("measures a turn once, also when its work goes on later after an approval", () => {
  const approved = { id: "run-4", userId: "user-1" };
  noteCallTurn("user-1", "call:c1:n6", { key: KEY });
  expect(takeCallTurn(approved, "call:c1:n6")?.key).toBe(KEY);
  expect(takeCallTurn(approved, "call:c1:n6")).toBeUndefined();
});

it("forgets old turns and takes requests without one", () => {
  noteCallTurn("user-1", "call:c1:n3", undefined);
  noteCallTurn("user-1", undefined, { key: KEY });
  expect(callTurnOf({ id: "run-3", userId: "user-1" }, "call:c1:n3")).toBeUndefined();
  noteCallTurn("user-1", "call:c1:n4", { key: KEY });
  vi.advanceTimersByTime(60 * 60_000);
  noteCallTurn("user-1", "call:c1:n5", { key: KEY });
  expect(callTurnOf({ id: "run-3", userId: "user-1" }, "call:c1:n4")).toBeUndefined();
});
