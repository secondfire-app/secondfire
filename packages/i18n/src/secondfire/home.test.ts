import { i18n } from "@lingui/core";
import { beforeEach, describe, expect, it } from "vitest";
import {
  approvalDeadlineText,
  clockText,
  dateText,
  endedText,
  greetingText,
  hourText,
  startText,
  waitText,
} from "./home";

const NOW = new Date(2027, 0, 12, 14, 36);
const at = (day: number, hour: number, minute = 0) => new Date(2027, 0, day, hour, minute);
const speak = (locale: string) => i18n.loadAndActivate({ locale, messages: {} });
// Some languages join a time with a space that does not break.
const plain = (text: string) => text.replace(/\s/g, " ");

describe("the words of time on Home", () => {
  beforeEach(() => speak("it"));

  it("distinguishes an elapsed deadline from one today or tomorrow", () => {
    const deadline = (due: Date) => approvalDeadlineText(due.toISOString(), NOW);
    expect([NOW, at(12, 17), at(13, 9, 25)].map(deadline)).toEqual([
      "Expired",
      "Due 17",
      "Due on tomorrow 9:25",
    ]);
  });

  it("writes an hour without the zero in front, as people say it", () => {
    expect([at(12, 9, 40), at(12, 0, 5), at(12, 20, 0)].map(clockText)).toEqual([
      "9:40",
      "0:05",
      "20:00",
    ]);
    expect(hourText(9)).toBe("9:00");
    expect(hourText(20, "compact")).toBe("20");
    speak("en");
    expect(plain(clockText(at(12, 9, 40)))).toBe("9:40 AM");
    expect(plain(hourText(9))).toBe("9 AM");
    expect(plain(hourText(20, "compact"))).toBe("8 PM");
  });

  it("wishes a good morning for as long as each language does", () => {
    const greets = (hours: number[]) => hours.map((hour) => greetingText(at(12, hour), ""));
    const noon = [11, 12, 13];
    expect(greets(noon)).toEqual(["Good morning.", "Good morning.", "Good afternoon."]);
    speak("en");
    expect(greets(noon)).toEqual(["Good morning.", "Good afternoon.", "Good afternoon."]);
    expect(greets([4, 5, 17, 18])).toEqual([
      "Good evening.",
      "Good morning.",
      "Good afternoon.",
      "Good evening.",
    ]);
  });

  it("starts the date like a sentence", () => {
    expect(dateText(NOW)).toBe("Martedì 12 gennaio.");
  });

  it("names the day only when it is not today", () => {
    speak("en");
    const ended = (when: Date) => plain(endedText(when.toISOString(), NOW));
    expect([ended(at(12, 9)), ended(at(11, 23, 59)), ended(at(8, 9))]).toEqual([
      "9:00 AM",
      "yesterday",
      "Fri, Jan 8",
    ]);
    const starts = (when: Date) => plain(startText(when, NOW));
    expect([starts(at(12, 17)), starts(at(13, 8)), starts(at(15, 8))]).toEqual([
      "5:00 PM",
      "tomorrow 8:00 AM",
      "Fri, Jan 15, 8:00 AM",
    ]);
  });

  it("says a wait in its largest whole unit", () => {
    const waits = (since: Date) => waitText(since.toISOString(), NOW);
    const since = [NOW, at(12, 14, 28), at(12, 13, 10), at(10, 9)];
    expect(since.map(waits)).toEqual(["now", "8 min", "1 h", "2 d"]);
  });
});
