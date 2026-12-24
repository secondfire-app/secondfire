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

it("logs the app's own times under the key the server uses for the same turn", () => {
  const previous = getLogger();
  const sink = createTestSink();
  installLogger(createLogger({ service: "test", sinks: [sink] }));
  try {
    const turnKey = "11111111-1111-4111-8111-111111111111";
    const times = { heardMs: 1_800, transcribeMs: 600, cueStartMs: 1_500, replyReadyMs: 3_500 };
    recordVoiceTiming({
      mode: "regular",
      outcome: "playing",
      surface: "desktop",
      elapsedMs: 3_750,
      ...times,
      turnKey,
    });
    expect(sink.events[0]).toMatchObject({ key: turnKey, ...times });
  } finally {
    installLogger(previous);
  }
});
