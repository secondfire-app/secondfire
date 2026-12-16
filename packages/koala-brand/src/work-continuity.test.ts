import { expect, it } from "vitest";
import {
  markerLine,
  parseWorkMarker,
  pickWorkStatus,
  reopenWaitingBotNotes,
  scratchpadStatusForPhase,
  visibleWorkNotes,
  workPhase,
} from "./work-continuity.js";

it("reads only a machine line in the first line of the notes", () => {
  expect(parseWorkMarker('work-continuity: phase=waiting_bot peer="Contabilità"')).toEqual({
    phase: "waiting_bot",
    peer: "Contabilità",
  });
  expect(parseWorkMarker("work-continuity: phase=in_progress")).toEqual({ phase: "in_progress" });
  expect(parseWorkMarker("please continue")).toBeNull();
  expect(workPhase({ status: "open", notes: "a normal note" })).toBeNull();
});

it("treats a checked-off item as finished even when the line is stale", () => {
  expect(
    workPhase({ status: "done", notes: "work-continuity: phase=in_progress\nstill written" }),
  ).toBe("done");
  expect(scratchpadStatusForPhase("in_progress")).toBe("open");
  expect(scratchpadStatusForPhase("waiting_user")).toBe("parked");
  expect(scratchpadStatusForPhase("waiting_bot")).toBe("parked");
  expect(scratchpadStatusForPhase("done")).toBe("done");
});

it("hides the machine line and reopens work that was waiting on a bot", () => {
  const notes = 'work-continuity: phase=waiting_bot peer="Contabilità"\nFattura Mexal';
  expect(visibleWorkNotes(notes)).toBe("Fattura Mexal");
  expect(visibleWorkNotes("work-continuity: phase=in_progress")).toBe("");
  expect(reopenWaitingBotNotes(notes)).toBe("work-continuity: phase=in_progress\nFattura Mexal");
  expect(reopenWaitingBotNotes("work-continuity: phase=waiting_user\nneed a file")).toBeNull();
  expect(markerLine("waiting_bot", 'Say "hi"')).toBe('work-continuity: phase=waiting_bot peer="Say hi"');
});

it("picks in-progress work ahead of waiting, and ignores ordinary notes", () => {
  expect(
    pickWorkStatus([
      { title: "Note", status: "open", notes: "just a note" },
      {
        title: "Books",
        status: "parked",
        notes: 'work-continuity: phase=waiting_bot peer="Contabilità"',
      },
      { title: "Invoice", status: "open", notes: "work-continuity: phase=in_progress" },
    ]),
  ).toEqual({ phase: "in_progress", title: "Invoice" });
  expect(
    pickWorkStatus([
      { title: "Question", status: "parked", notes: "work-continuity: phase=waiting_user" },
      { title: "Old", status: "done", notes: "work-continuity: phase=in_progress" },
    ]),
  ).toEqual({ phase: "waiting_user", title: "Question" });
});
