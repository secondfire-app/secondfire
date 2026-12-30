import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CallHeard } from "./secondfire-call-heard.js";

const ANSWER = "There are seven red books.";
/** A player starts a little behind. */
const PLAYED = 4_100;

/** A voice that was given an answer to say. */
function voice(text = ANSWER) {
  const saved = vi.fn(async () => undefined);
  const heard = new CallHeard(saved);
  const give = (messageId = "answer", words = text) =>
    heard.give({ kind: "aside", text: words, messageId });
  const make = (ms = 4_000, itemId?: string) => {
    const payload = Buffer.alloc(ms * 48).toString("base64");
    const sound = { type: "audio" as const, payload, itemId };
    heard.made(sound);
    return () => heard.sound(sound);
  };
  /** One line, with its sound and its words under the same name. */
  const line = (words: string, ms = 4_000, itemId = "a") => {
    if (ms) make(ms, itemId)();
    heard.complete(itemId);
    heard.says(words, itemId);
  };
  give();
  return { heard, give, make, line, read: () => heard.messages.has("answer"), saved };
}

describe("what the caller heard", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const later = () => vi.advanceTimersByTimeAsync(60_000);

  it("is an answer played to its end, also when they say nothing more", async () => {
    const { line, read, saved } = voice();
    line(ANSWER);
    vi.advanceTimersByTime(PLAYED);
    expect(read()).toBe(false);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(read()).toBe(true);
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it("is an answer they reply to or hang up on after its end, and not before", async () => {
    for (const [after, whole] of [
      [PLAYED, true],
      [3_900, false],
    ] as const) {
      const [spoke, left] = [voice(), voice()];
      for (const { line } of [spoke, left]) line(ANSWER);
      vi.advanceTimersByTime(after);
      spoke.heard.cut();
      await left.heard.end(false);
      await later();
      expect([spoke.read(), left.read()]).toEqual([whole, whole]);
    }
  });

  it.each([
    ["another sentence", "One moment.", 4_000, ANSWER, false],
    ["a summary", "You have some books.", 4_000, ANSWER, false],
    ["only its beginning", "There are seven", 4_000, ANSWER, false],
    ["its words without their sound", ANSWER, 0, ANSWER, false],
    ["its words with too little sound for them", ANSWER, 100, ANSWER, false],
    ["its words among others", "So, there are seven red books. All right?", 4_000, ANSWER, true],
    ["two words inside another sentence", "I am not all done yet.", 4_000, "All done.", false],
    ["two words as a line of their own", "All done!", 4_000, "All done.", true],
  ])("needs the words of the answer: %s", async (_, words, ms, text, is) => {
    const { line, read } = voice(text);
    line(words, ms);
    await later();
    expect(read()).toBe(is);
  });

  it.each([ANSWER, "Seven."])("never takes the sound of another line for it: %s", async (text) => {
    for (const first of [8_000, 0]) {
      const { heard, line, make, read } = voice(text);
      if (first) make(first, "a")();
      heard.cut();
      // The next line, and then the service still closes the one that was cut off.
      make(700, "b")();
      heard.complete("a");
      heard.says(text, "a");
      line("All right.", 0, "b");
      vi.advanceTimersByTime(850);
      await heard.end(false);
      expect(read()).toBe(false);
    }
  });

  it.each([
    ["sound and words have no name", undefined, undefined],
    ["only the sound has a name", "a", undefined],
    ["only the words have a name", undefined, "a"],
    ["they have different names", "a", "b"],
  ])("is not known when %s", async (_, sound, words) => {
    const { heard, make, read } = voice();
    make(4_000, sound)();
    for (const id of ["a", "b"]) heard.complete(id);
    heard.says(ANSWER, words);
    await later();
    expect(read()).toBe(false);
  });

  it("is not known until the service says that the line has no more sound", async () => {
    const { heard, make, read } = voice();
    make(4_000, "a")();
    heard.says(ANSWER, "a");
    await later();
    expect(read()).toBe(false);
    heard.complete("a");
    await later();
    expect(read()).toBe(true);
  });

  it("is not known when some of its sound was kept from the device", async () => {
    const { heard, make, read } = voice();
    make(2_000, "a")();
    const kept = make(2_000, "a");
    heard.complete("a");
    heard.says(ANSWER, "a");
    await later();
    expect(read()).toBe(false);
    kept();
    await later();
    expect(read()).toBe(true);
  });

  it("is not known from a line that began before the voice got it", async () => {
    const { heard, give, make, read } = voice("Something else entirely.");
    make(4_000, "a")();
    give("answer", ANSWER);
    heard.complete("a");
    heard.says(ANSWER, "a");
    await later();
    expect(read()).toBe(false);
  });

  it("stays unknown after an interruption, also when the voice says it once more", async () => {
    const { heard, line, make, read } = voice();
    make(1_000, "a")();
    heard.cut();
    line(ANSWER, 4_000, "b");
    await later();
    expect(read()).toBe(false);
  });

  it("is known when the caller spoke before the voice began with it", async () => {
    const { heard, line, read } = voice();
    heard.cut();
    line(ANSWER);
    await later();
    expect(read()).toBe(true);
  });

  it("names lines afresh in a new session, and keeps what was proven in the last one", async () => {
    const [proven, half] = [voice(), voice()];
    proven.line(ANSWER);
    half.make(1_000, "a")();
    for (const { heard } of [proven, half]) heard.reset();
    half.line(ANSWER);
    await later();
    expect([proven.read(), half.read()]).toEqual([true, false]);
  });

  it("is not known when the device was out of reach before its end", async () => {
    const lost = voice();
    lost.line(ANSWER);
    vi.advanceTimersByTime(5_000);
    // It is noticed only now, and never comes back.
    await lost.heard.end(true);
    const [replayed, meanwhile, after] = [voice(), voice(), voice()];
    replayed.line(ANSWER);
    for (const { heard } of [replayed, meanwhile, after]) heard.leave();
    meanwhile.line(ANSWER);
    await later();
    for (const { heard } of [replayed, meanwhile, after]) heard.back(4_000);
    // What it missed plays first.
    after.line(ANSWER);
    vi.advanceTimersByTime(2 * 4_000);
    expect(after.read()).toBe(false);
    await later();
    expect([lost, replayed, meanwhile, after].map(({ read }) => read())).toEqual([
      ...[false, false, false],
      true,
    ]);
  });

  it("is played later when the device had gaps, and not known when it got only a part", async () => {
    const [late, part] = [voice(), voice()];
    for (const { line } of [late, part]) line(ANSWER);
    late.heard.gap(1_000);
    part.heard.doubt();
    vi.advanceTimersByTime(PLAYED);
    late.heard.cut();
    await later();
    expect([late.read(), part.read()]).toEqual([false, false]);
  });
});
