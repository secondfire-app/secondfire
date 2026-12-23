import {
  createLogger,
  createTestSink,
  getLogger,
  installLogger,
  runWithLogContext,
} from "@rakazo/logging";
import { expect, it } from "vitest";
import { recordVoiceTiming } from "./secondfire-voice-timing.js";

it("keeps playback measurements separate from request and account identifiers", () => {
  const previous = getLogger();
  const sink = createTestSink();
  installLogger(createLogger({ service: "test", sinks: [sink] }));
  try {
    runWithLogContext({ userId: "private-user", threadId: "private-thread" }, () => {
      for (const mode of ["regular", "fallback"] as const) {
        recordVoiceTiming({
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
