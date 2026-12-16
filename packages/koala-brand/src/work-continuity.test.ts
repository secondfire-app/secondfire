import { expect, it } from "vitest";
import {
  bumpWorkSpent,
  markerLine,
  parseWorkMarker,
  pickWorkStatus,
  reopenWaitingBotNotes,
  scratchpadStatusForPhase,
  visibleWorkNotes,
  workPhase,
} from "./work-continuity.js";

it("reads only a machine line in the first line of the notes", () => {
  expect(parseWorkMarker('work-continuity: phase=waiting_bot peer="Accounting"')).toEqual({
    phase: "waiting_bot",
    peer: "Accounting",
    spent: 0,
  });
  expect(parseWorkMarker('work-continuity: phase=in_progress thread="chat-1" spent=4')).toEqual({
    phase: "in_progress",
    threadId: "chat-1",
    spent: 4,
  });
  expect(parseWorkMarker("work-continuity: phase=in_progress")).toEqual({
    phase: "in_progress",
    spent: 0,
  });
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

it("hides the machine line and reopens only the bot that was waited on", () => {
  const notes =
    'work-continuity: phase=waiting_bot peer="Accounting" thread="chat-1" spent=4\nInvoice';
  expect(visibleWorkNotes(notes)).toBe("Invoice");
  expect(visibleWorkNotes("work-continuity: phase=in_progress")).toBe("");
  expect(reopenWaitingBotNotes(notes, "Accounting")).toBe(
    'work-continuity: phase=in_progress thread="chat-1" spent=4\nInvoice',
  );
  expect(reopenWaitingBotNotes(notes, "Other")).toBeNull();
  expect(reopenWaitingBotNotes(notes)).toBe(
    'work-continuity: phase=in_progress thread="chat-1" spent=4\nInvoice',
  );
  expect(reopenWaitingBotNotes("work-continuity: phase=waiting_bot\nInvoice", "Accounting")).toBe(
    "work-continuity: phase=in_progress\nInvoice",
  );
  expect(reopenWaitingBotNotes("work-continuity: phase=waiting_user\nneed a file")).toBeNull();
  expect(markerLine("waiting_bot", 'Say "hi"')).toBe(
    'work-continuity: phase=waiting_bot peer="Say hi"',
  );
  expect(
    bumpWorkSpent('work-continuity: phase=in_progress thread="chat-1" spent=4\nInvoice', "chat-1"),
  ).toBe('work-continuity: phase=in_progress thread="chat-1" spent=5\nInvoice');
  expect(
    bumpWorkSpent('work-continuity: phase=in_progress thread="other"\nInvoice', "chat-1"),
  ).toBeNull();
});

it("picks in-progress work for this chat ahead of waiting, and ignores ordinary notes", () => {
  expect(
    pickWorkStatus(
      [
        { title: "Note", status: "open", notes: "just a note" },
        {
          title: "Books",
          status: "parked",
          notes: 'work-continuity: phase=waiting_bot peer="Accounting"',
        },
        {
          title: "Elsewhere",
          status: "open",
          notes: 'work-continuity: phase=in_progress thread="other"',
        },
        {
          title: "Invoice",
          status: "open",
          notes: 'work-continuity: phase=in_progress thread="chat-1"',
        },
      ],
      "chat-1",
    ),
  ).toEqual({ phase: "in_progress", title: "Invoice" });
  expect(
    pickWorkStatus([
      { title: "Question", status: "parked", notes: "work-continuity: phase=waiting_user" },
      { title: "Old", status: "done", notes: "work-continuity: phase=in_progress" },
      {
        title: "Elsewhere",
        status: "open",
        notes: 'work-continuity: phase=in_progress thread="other"',
      },
    ]),
  ).toEqual({ phase: "waiting_user", title: "Question" });
});
