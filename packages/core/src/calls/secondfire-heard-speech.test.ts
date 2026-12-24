import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { isCallBargeIn } from "./barge-in.js";
import { spokenMemory } from "./echo.js";
import { createHeardSpeech } from "./secondfire-heard-speech.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const asked = { role: "user" as const, text: "What is on Friday?" };
const answer = "Friday is free. On Monday you have the dentist at ten in the morning. Bye.";

it("keeps of a reply cut short only what the caller can have heard", () => {
  const heard = createHeardSpeech();
  const exchanges = [asked, { role: "bot" as const, text: answer }];
  heard.starts(exchanges, "Friday is free.");
  vi.advanceTimersByTime(1_000);
  heard.starts(exchanges, "On Monday you have the dentist at ten in the morning.");
  vi.advanceTimersByTime(1_100);
  expect(heard.cut(exchanges)).toEqual([
    asked,
    { role: "bot", text: "Friday is free. On Monday you…" },
  ]);
});

it("drops a reply cut before its first word, and leaves earlier replies as they were", () => {
  const heard = createHeardSpeech();
  const first = [asked, { role: "bot" as const, text: "Friday is free." }];
  heard.starts(first, "Friday is free.");
  vi.advanceTimersByTime(5_000);
  const second = [...first, asked, { role: "bot" as const, text: "Monday too." }];
  expect(heard.cut(second)).toEqual([...first, asked]);
  expect(heard.cut([asked])).toEqual([asked]);
});

it.each(["Aspetta!", "Fermati", "basta", "Scusa", "ferma ferma"])(
  "takes %s for the caller cutting in",
  (words) => {
    spokenMemory.clear();
    expect(isCallBargeIn(words)).toBe(true);
  },
);

it.each(["sì", "ok", "certo", "mh"])("does not take %s for the caller cutting in", (words) => {
  expect(isCallBargeIn(words)).toBe(false);
});

it("hands over once which reply was cut off and how far it was heard", () => {
  const heard = createHeardSpeech();
  const exchanges = [{ role: "bot" as const, text: "Friday is free. Monday is full." }];
  expect(heard.takeCut()).toBeUndefined();
  heard.starts(exchanges, "Friday is free. Monday is full.");
  vi.advanceTimersByTime(600);
  heard.cut(exchanges, "reply-1");
  expect(heard.takeCut()).toEqual({ messageId: "reply-1", chars: 7 });
  expect(heard.takeCut()).toBeUndefined();

  // Cut before a word was heard.
  heard.clear();
  heard.starts(exchanges, "Friday is free.");
  heard.cut(exchanges, "reply-1");
  expect(heard.takeCut()).toEqual({ messageId: "reply-1", chars: 0 });
});

it("points at nothing when the voice said other words than the reply's, or no saved reply", () => {
  const heard = createHeardSpeech();
  const exchanges = [{ role: "bot" as const, text: "A long report, line after line." }];
  heard.starts(exchanges, "In short, all is well.");
  vi.advanceTimersByTime(1_000);
  heard.cut(exchanges, "reply-1");
  expect(heard.takeCut()).toBeUndefined();
  heard.clear();
  heard.starts(exchanges, "A long report, line after line.");
  heard.cut(exchanges);
  expect(heard.takeCut()).toBeUndefined();
});

it("keeps nothing of a cut once the call is over", () => {
  const heard = createHeardSpeech();
  const exchanges = [{ role: "bot" as const, text: "Friday is free." }];
  heard.starts(exchanges, "Friday is free.");
  heard.cut(exchanges, "reply-1");
  heard.clear();
  expect(heard.takeCut()).toBeUndefined();
});
