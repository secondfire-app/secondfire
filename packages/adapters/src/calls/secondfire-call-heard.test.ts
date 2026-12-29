import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIVE_VOICE_DELEGATION_REPLIES } from "./live-voice.prompt.js";
import { CallHeard } from "./secondfire-call-heard.js";

const sound = (ms: number) => Buffer.alloc(ms * 48).toString("base64");
const answer = { kind: "aside", text: "Two.", messageId: "answer" } as const;

/** The voice reads out an answer that takes four seconds. */
function reading(text = "Two.") {
  const saved = vi.fn(async () => undefined);
  const heard = new CallHeard(saved);
  const given = {};
  heard.give(answer, text, given);
  heard.sound(sound(4_000));
  heard.readOut(given);
  return {
    given,
    heard,
    read: () => heard.messages.has("answer"),
    saved,
  };
}

describe("what the caller heard", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("is an answer played to its end, also when they say nothing more", async () => {
    const { read, saved } = reading();
    vi.advanceTimersByTime(4_000);
    expect(read()).toBe(false);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(read()).toBe(true);
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it("is an answer they reply to or hang up on after its end, and not before", async () => {
    for (const [after, whole] of [
      [4_000, true],
      [3_000, false],
    ] as const) {
      const spoke = reading();
      const left = reading();
      vi.advanceTimersByTime(after);
      spoke.heard.cut();
      // The service can close the line of a reply that was cut off.
      spoke.heard.readOut(spoke.given);
      await left.heard.end(false);
      vi.advanceTimersByTime(10_000);
      expect([spoke.read(), left.read()]).toEqual([whole, whole]);
    }
  });

  it("is not an answer the voice was given only a part of, or has not read out", () => {
    const { read } = reading(`One. ${LIVE_VOICE_DELEGATION_REPLIES.restInChat}`);
    const other = new CallHeard(async () => undefined);
    other.give(answer, "Two.", {});
    other.sound(sound(1_000));
    // It read another text, such as that something failed.
    other.readOut({});
    vi.advanceTimersByTime(60_000);
    expect(read()).toBe(false);
    expect(other.messages.size).toBe(0);
  });

  it("is not known while the device is out of reach", async () => {
    const lost = reading();
    vi.advanceTimersByTime(5_000);
    // It is noticed only now, and never comes back.
    await lost.heard.end(true);
    expect(lost.read()).toBe(false);

    const replayed = reading();
    const told = reading();
    for (const { heard } of [replayed, told]) heard.leave();
    vi.advanceTimersByTime(10_000);
    expect(replayed.read()).toBe(false);
    replayed.heard.back({ replayMs: 2_000 });
    told.heard.back({ replayMs: 0, unheard: "Two." });
    vi.advanceTimersByTime(10_000);
    expect([replayed.read(), told.read()]).toEqual([true, false]);
  });
});
