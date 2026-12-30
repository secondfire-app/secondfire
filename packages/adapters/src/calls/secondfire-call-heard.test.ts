import { expect, it, vi } from "vitest";
import { CallHeard } from "./secondfire-call-heard.js";

const ANSWER = "There are seven red books.";

/** A voice that was given an answer to say, and a device that numbers what it gets. */
function voice(text = ANSWER, numbers = true) {
  const saved = vi.fn(async () => undefined);
  const heard = new CallHeard(saved);
  let seq = 0;
  const give = (messageId = "answer", words = text) =>
    heard.give({ kind: "aside", text: words, messageId });
  const make = (ms = 4_000, itemId?: string) => {
    const payload = Buffer.alloc(ms * 48).toString("base64");
    const sound = { type: "audio" as const, payload, itemId };
    heard.made(sound);
    return () => heard.sent(sound, numbers ? ++seq : undefined);
  };
  /** One line, with its sound and its words under the same name. */
  const line = (words: string, ms = 4_000, itemId = "a") => {
    for (const part of ms ? [ms / 2, ms / 2] : []) make(part, itemId)();
    heard.complete(itemId);
    heard.says(words, itemId);
  };
  const played = (from = 1, to = seq) => heard.played({ from, to });
  give();
  return { heard, give, make, line, played, read: () => heard.messages.has("answer"), saved };
}

it("is an answer the device played to its end, whichever is known first", () => {
  const { line, played, read, saved } = voice();
  line(ANSWER);
  expect(read()).toBe(false);
  played();
  expect(read()).toBe(true);
  const early = voice();
  early.make(4_000, "a")();
  early.played();
  early.heard.complete("a");
  expect(early.read()).toBe(false);
  early.heard.says(ANSWER, "a");
  expect(early.read()).toBe(true);
  return Promise.all([
    vi.waitFor(() => expect(saved).toHaveBeenCalledTimes(1)),
    vi.waitFor(() => expect(early.saved).toHaveBeenCalledTimes(1)),
  ]);
});

it.each([
  ["only its beginning", 1, 1],
  ["only its end", 2, 2],
  ["sound that was never sent", 1, 9],
  ["a stretch that ends before it begins", 2, 1],
  ["no numbers", "1", undefined],
])("is not known when the device reports %s", (_, from, to) => {
  const { heard, line, read } = voice();
  line(ANSWER);
  heard.played({ from, to } as never);
  expect(read()).toBe(false);
});

it("is not known from two stretches with a break between them", () => {
  const { line, played, read } = voice();
  line(ANSWER);
  played(1, 1);
  played(2, 2);
  expect(read()).toBe(false);
});

it("is not known from the report of another answer", () => {
  const { give, heard, line, played } = voice();
  line(ANSWER);
  give("second", "Nine blue pens lie there.");
  line("Nine blue pens lie there.", 4_000, "b");
  played(3, 4);
  expect([...heard.messages]).toEqual(["second"]);
});

it("is not known from a device that gets no numbers", () => {
  const { line, played, read } = voice(ANSWER, false);
  line(ANSWER);
  played(1, 2);
  expect(read()).toBe(false);
});

it("is not known when a piece never got to the device, whatever it reports", () => {
  const { heard, line, played, read } = voice();
  heard.missed(2);
  line(ANSWER);
  played();
  expect(read()).toBe(false);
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
])("needs the words of the answer: %s", (_, words, ms, text, is) => {
  const { line, played, read } = voice(text);
  line(words, ms);
  played();
  expect(read()).toBe(is);
});

it.each([ANSWER, "Seven."])("never takes the sound of another line for it: %s", (text) => {
  for (const first of [8_000, 0]) {
    const { heard, line, make, played, read } = voice(text);
    if (first) make(first, "a")();
    heard.cut();
    // The next line, and then the service still closes the one that was cut off.
    make(700, "b")();
    heard.complete("a");
    heard.says(text, "a");
    line("All right.", 0, "b");
    if (first) played(2, 2);
    else played();
    expect(read()).toBe(false);
  }
});

it.each([
  ["sound and words have no name", undefined, undefined],
  ["only the sound has a name", "a", undefined],
  ["only the words have a name", undefined, "a"],
  ["they have different names", "a", "b"],
])("is not known when %s", (_, sound, words) => {
  const { heard, make, played, read } = voice();
  make(4_000, sound)();
  for (const id of ["a", "b"]) heard.complete(id);
  heard.says(ANSWER, words);
  played();
  expect(read()).toBe(false);
});

it("is not known when some of its sound was kept from the device", () => {
  const { heard, make, played, read } = voice();
  make(2_000, "a")();
  const kept = make(2_000, "a");
  heard.complete("a");
  heard.says(ANSWER, "a");
  played();
  expect(read()).toBe(false);
  kept();
  expect(read()).toBe(false);
  played();
  expect(read()).toBe(true);
});

it("is not known from a line that began before the voice got it", () => {
  const { heard, give, make, played, read } = voice("Something else entirely.");
  make(4_000, "a")();
  give("answer", ANSWER);
  heard.complete("a");
  heard.says(ANSWER, "a");
  played();
  expect(read()).toBe(false);
});

it("stays unknown after an interruption, also when the voice says it once more", () => {
  const { heard, line, make, played, read } = voice();
  make(1_000, "a")();
  heard.cut();
  line(ANSWER, 4_000, "b");
  played();
  expect(read()).toBe(false);
});

it("is known when they cut in after its end, and the report comes only then", () => {
  const { heard, line, played, read } = voice();
  // They also spoke before the voice began with it.
  heard.cut();
  line(ANSWER);
  heard.cut();
  expect(read()).toBe(false);
  played();
  expect(read()).toBe(true);
});

it("names lines afresh in a new session, and keeps what was said in the last one", () => {
  const [said, half] = [voice(), voice()];
  said.line(ANSWER);
  half.make(1_000, "a")();
  for (const { heard } of [said, half]) heard.reset();
  half.line(ANSWER);
  for (const { played } of [said, half]) played();
  expect([said.read(), half.read()]).toEqual([true, false]);
});
