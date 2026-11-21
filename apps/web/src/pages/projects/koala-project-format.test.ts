import { describe, expect, it } from "vitest";
import {
  koalaChatTime,
  koalaDaysUntil,
  koalaDueText,
  koalaLongDay,
  koalaSortAgents,
} from "./koala-project-format";

const words = {
  dueToday: "scade oggi",
  dueOn: (when: string) => `scade ${when}`,
  dueWas: (when: string) => `scadeva il ${when}`,
  doneOn: (when: string) => `finito il ${when}`,
};
// Saturday 21 November 2026, 15:00 local time.
const now = new Date(2026, 10, 21, 15, 0);
const due = (dueDate: string | null, stage = "in_progress", doneAt: string | null = null) =>
  koalaDueText({ stage, dueDate, doneAt }, now, "it-IT", words);

describe("koalaDueText", () => {
  it("is red only today and after", () => {
    expect(due("2026-11-21")).toEqual({ text: "scade oggi", tone: "late" });
    expect(due("2026-11-20")).toEqual({ text: "scadeva il 20 nov", tone: "late" });
    expect(due("2026-11-22")?.tone).toBe("plain");
  });
  it("names the weekday within a week, as the draft shows", () => {
    expect(due("2026-11-28")?.text).toBe("scade sab 28 nov");
    expect(due("2026-12-01")?.text).toBe("scade 1 dic");
  });
  it("says when a done project finished, and nothing without a due date", () => {
    expect(due("2026-11-20", "done", new Date(2026, 10, 14, 10).toISOString())).toEqual({
      text: "finito il 14 nov",
      tone: "plain",
    });
    expect(due(null)).toBeNull();
  });
});

describe("dates of the project page and the chat rows", () => {
  it("counts whole days", () => {
    expect(koalaDaysUntil("2026-11-28", now)).toBe(7);
    expect(koalaDaysUntil("2026-11-21", new Date(2026, 10, 21, 23, 59))).toBe(0);
  });
  it("writes the long day", () => {
    expect(koalaLongDay("2026-11-28", "it-IT")).toBe("sab 28 novembre");
  });
  it("writes the time of a chat", () => {
    const yesterday = { yesterday: "ieri" };
    expect(koalaChatTime(new Date(2026, 10, 21, 9, 5).toISOString(), now, "it-IT", yesterday)).toBe(
      "9:05",
    );
    expect(koalaChatTime(new Date(2026, 10, 20, 9).toISOString(), now, "it-IT", yesterday)).toBe(
      "ieri",
    );
    expect(koalaChatTime(new Date(2026, 10, 1, 9).toISOString(), now, "it-IT", yesterday)).toBe(
      "1 nov",
    );
  });
  it("lists agents before teams", () => {
    expect(
      koalaSortAgents([
        { kind: "team", name: "Squadra web" },
        { kind: "agent", name: "Mario" },
      ]).map((agent) => agent.name),
    ).toEqual(["Mario", "Squadra web"]);
  });
});
