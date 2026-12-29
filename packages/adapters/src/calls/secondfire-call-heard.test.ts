import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CallHeard } from "./secondfire-call-heard.js";

const sound = (ms: number) => Buffer.alloc(ms * 48).toString("base64");
const ANSWER = "There are seven red books.";

/** The voice was given an answer, and says these lines with this much sound for each. */
function saying(lines: string[], ms = 4_000, text = ANSWER) {
  const saved = vi.fn(async () => undefined);
  const heard = new CallHeard(saved);
  heard.give({ kind: "aside", text, messageId: "answer" });
  for (const line of lines) {
    if (ms) heard.sound(sound(ms));
    heard.says(line);
  }
  return { heard, read: () => heard.messages.has("answer"), saved };
}

describe("what the caller heard", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("is an answer played to its end, also when they say nothing more", async () => {
    const { read, saved } = saying([ANSWER]);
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
      const spoke = saying([ANSWER]);
      const left = saying([ANSWER]);
      vi.advanceTimersByTime(after);
      spoke.heard.cut();
      // The service can close the line of a reply that was cut off.
      spoke.heard.says(ANSWER);
      await left.heard.end(false);
      vi.advanceTimersByTime(10_000);
      expect([spoke.read(), left.read()]).toEqual([whole, whole]);
    }
  });

  it.each([
    ["another sentence", ["One moment."], 4_000, ANSWER, false],
    ["a summary", ["You have some books."], 4_000, ANSWER, false],
    ["only its beginning", ["There are seven"], 4_000, ANSWER, false],
    ["its words without their sound", [ANSWER], 0, ANSWER, false],
    ["its words with too little sound for them", [ANSWER], 100, ANSWER, false],
    ["its words in two lines and among others", ["So, there are seven", "red books. All right?"]],
    ["two words inside another sentence", ["I am not all done yet."], 4_000, "All done.", false],
    ["two words as a line of their own", ["All done!"], 4_000, "All done."],
  ])(
    "needs the words of the answer: %s",
    async (_, lines, ms = 4_000, text = ANSWER, is = true) => {
      const { read } = saying(lines, ms, text);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(read()).toBe(is);
    },
  );

  it("is not known while the device is out of reach", async () => {
    const lost = saying([ANSWER]);
    vi.advanceTimersByTime(5_000);
    // It is noticed only now, and never comes back.
    await lost.heard.end(true);
    expect(lost.read()).toBe(false);

    const [replayed, told, missed] = [saying([ANSWER]), saying([ANSWER]), saying([ANSWER])];
    for (const { heard } of [replayed, told, missed]) heard.leave();
    vi.advanceTimersByTime(10_000);
    expect(replayed.read()).toBe(false);
    replayed.heard.back({ replayMs: 2_000, missedMs: 2_000 });
    told.heard.back({ replayMs: 0, missedMs: 2_000 });
    missed.heard.back({ replayMs: 0, missedMs: 200 });
    vi.advanceTimersByTime(10_000);
    expect([replayed.read(), told.read(), missed.read()]).toEqual([true, false, false]);
  });
});
