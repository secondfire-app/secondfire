import { expect, it } from "vitest";
import {
  decideWorkContinuation,
  evaluateWorkContinuation,
  MAX_WORK_CONTINUATIONS_PER_ITEM,
  MAX_WORK_CONTINUATIONS_PER_RUN,
  workToolName,
} from "./work-continuity.js";

const open = {
  status: "open",
  notes: "work-continuity: phase=in_progress\nInvoice",
};
const waitingBot = {
  status: "parked",
  notes: 'work-continuity: phase=waiting_bot peer="Accounting"',
};
const waitingUser = { status: "parked", notes: "work-continuity: phase=waiting_user" };
const base = {
  trigger: "user",
  guest: false,
  continuations: 0,
  aborted: false,
  pausePending: false,
  text: "Done.",
  toolNames: [] as string[],
  items: [] as { status: string; notes: string | null }[],
  threadId: "thread-1",
  group: false,
  reserved: false,
  quiet: false,
  scratchpadOffered: true,
};

it("restarts open work and stops at the cap", () => {
  expect(decideWorkContinuation({ ...base, items: [open] })).toBe("continue");
  expect(
    decideWorkContinuation({
      ...base,
      items: [open],
      continuations: MAX_WORK_CONTINUATIONS_PER_RUN,
    }),
  ).toBeNull();
  expect(decideWorkContinuation({ ...base, items: [open], continuations: 2 })).toBe("continue");
});

it("does not restart a background trigger, a guest, a stop, or a question to the user", () => {
  const promise = "Ora procedo da solo, ci vorranno alcuni minuti.";
  for (const trigger of [
    "routine",
    "reaction",
    "webhook",
    "helper",
    "tickets",
    "created",
    "messaging",
    "call_end",
    "phone_call",
  ]) {
    expect(decideWorkContinuation({ ...base, trigger, text: promise, items: [open] })).toBeNull();
  }
  expect(decideWorkContinuation({ ...base, guest: true, items: [open] })).toBeNull();
  expect(decideWorkContinuation({ ...base, aborted: true, items: [open] })).toBeNull();
  expect(decideWorkContinuation({ ...base, pausePending: true, text: promise })).toBeNull();
  expect(decideWorkContinuation({ ...base, toolNames: ["ask_user"], text: promise })).toBeNull();
  expect(
    decideWorkContinuation({ ...base, toolNames: ["request_takeover"], items: [open] }),
  ).toBeNull();
  expect(decideWorkContinuation({ ...base, group: true, items: [open], text: promise })).toBeNull();
  expect(
    decideWorkContinuation({ ...base, reserved: true, items: [open], text: promise }),
  ).toBeNull();
  expect(decideWorkContinuation({ ...base, quiet: true, items: [open], text: promise })).toBeNull();
  expect(
    decideWorkContinuation({ ...base, scratchpadOffered: false, items: [open], text: promise }),
  ).toBeNull();
});

it("follows a promise only, and leaves a saved correction and a finished line alone", () => {
  expect(decideWorkContinuation({ ...base, text: "I'll continue on the invoice." })).toBe(
    "continue",
  );
  expect(decideWorkContinuation({ ...base, text: "I will proceed with the export." })).toBe(
    "continue",
  );
  expect(decideWorkContinuation({ ...base, text: "Done." })).toBeNull();
  expect(decideWorkContinuation({ ...base, text: "non proseguo" })).toBeNull();
  expect(decideWorkContinuation({ ...base, text: "I lavori proseguono domani." })).toBeNull();
  expect(
    decideWorkContinuation({ ...base, text: "I got stuck calling List files with the same input" }),
  ).toBeNull();
  expect(
    decideWorkContinuation({
      ...base,
      toolNames: ["remember"],
      text: "Fatto. Sarò più veloce.",
    }),
  ).toBe("continue");
  expect(
    decideWorkContinuation({
      ...base,
      toolNames: ["update_bot"],
      text: "Ok, ho salvato la correzione.",
    }),
  ).toBeNull();
  expect(decideWorkContinuation({ ...base, toolNames: ["remember"], text: "Done." })).toBeNull();
  expect(workToolName("use_tool", { name: "remember" })).toBe("remember");
  const post = workToolName("message_group", { group_id: "team", message: "Done." });
  expect(decideWorkContinuation({ ...base, items: [open], toolNames: [post] })).toBe("continue");
  expect(workToolName("message_group", { group_id: "team", bot_id: "ada" })).toBe("message_group");
});

it("waits for a bot instead of sending the same request again", () => {
  expect(
    decideWorkContinuation({ ...base, toolNames: ["message_bot"], text: "Ora procedo." }),
  ).toBeNull();
  expect(decideWorkContinuation({ ...base, items: [open], toolNames: ["run_subagent"] })).toBe(
    "mark-waiting",
  );
  expect(decideWorkContinuation({ ...base, items: [open], toolNames: ["message_group"] })).toBe(
    "mark-waiting",
  );
  expect(decideWorkContinuation({ ...base, items: [waitingBot], text: "Proseguo." })).toBeNull();
  expect(
    decideWorkContinuation({ ...base, items: [waitingUser], text: "I'll proceed." }),
  ).toBeNull();
  expect(decideWorkContinuation({ ...base, trigger: "bot_message", items: [open] })).toBe(
    "continue",
  );
  expect(decideWorkContinuation({ ...base, trigger: "helper_result", items: [open] })).toBe(
    "continue",
  );
});

it("stops an item that has already spent its steps, including when the reply promises more", () => {
  const spent = (count: number, thread = "thread-1") => ({
    status: "open",
    notes: `work-continuity: phase=in_progress thread="${thread}" spent=${count}\nInvoice`,
  });
  expect(
    decideWorkContinuation({
      ...base,
      items: [spent(MAX_WORK_CONTINUATIONS_PER_ITEM)],
      text: "I'll continue.",
    }),
  ).toBeNull();
  expect(decideWorkContinuation({ ...base, items: [spent(8)] })).toBe("continue");
  expect(
    decideWorkContinuation({ ...base, items: [spent(0, "other-thread")], text: "Done." }),
  ).toBeNull();
  expect(
    decideWorkContinuation({ ...base, items: [spent(9, "other-thread")], text: "I'll continue." }),
  ).toBe("continue");
});

it("distinguishes run_cap, item_cap, and normal completion in evaluateWorkContinuation", () => {
  expect(
    evaluateWorkContinuation({
      ...base,
      items: [open],
      continuations: MAX_WORK_CONTINUATIONS_PER_RUN,
    }),
  ).toEqual({ action: "stop", stopReason: "run_cap", openItemCount: 1, maxSpent: 0 });
  expect(
    evaluateWorkContinuation({
      ...base,
      items: [
        {
          status: "open",
          notes: `work-continuity: phase=in_progress thread="thread-1" spent=${MAX_WORK_CONTINUATIONS_PER_ITEM}`,
        },
      ],
      continuations: MAX_WORK_CONTINUATIONS_PER_RUN,
    }),
  ).toEqual({
    action: "stop",
    stopReason: "item_cap",
    openItemCount: 1,
    maxSpent: MAX_WORK_CONTINUATIONS_PER_ITEM,
  });
  expect(
    evaluateWorkContinuation({
      ...base,
      items: [{ status: "done", notes: open.notes }],
      continuations: MAX_WORK_CONTINUATIONS_PER_RUN,
      text: "Done.",
    }),
  ).toEqual({ action: "stop", openItemCount: 0, maxSpent: 0 });
  expect(
    evaluateWorkContinuation({
      ...base,
      continuations: MAX_WORK_CONTINUATIONS_PER_RUN,
      text: "Ora procedo da solo.",
    }),
  ).toEqual({ action: "stop", stopReason: "run_cap", openItemCount: 0, maxSpent: 0 });
});

it("keeps ordinary open work subject to its caps after a series answer", () => {
  const item = {
    ...open,
    id: "series",
    notes: 'work-continuity: phase=in_progress thread="thread-1"',
  };
  for (const questionSeries of [{}, { itemId: item.id }]) {
    const turn = { ...base, items: [item], questionSeries };
    expect(decideWorkContinuation(turn)).toBe("continue");
    const foreign = { ...item, notes: item.notes.replace("thread-1", "thread-2") };
    expect(decideWorkContinuation({ ...turn, items: [foreign] })).toBe(
      "itemId" in questionSeries ? null : "check-questions",
    );
    expect(
      evaluateWorkContinuation({ ...turn, continuations: MAX_WORK_CONTINUATIONS_PER_RUN }),
    ).toMatchObject({ action: "stop", stopReason: "run_cap" });
    expect(
      evaluateWorkContinuation({
        ...turn,
        items: [{ ...item, notes: `${item.notes} spent=${MAX_WORK_CONTINUATIONS_PER_ITEM}` }],
      }),
    ).toMatchObject({ action: "stop", stopReason: "item_cap" });
    expect(decideWorkContinuation({ ...turn, pausePending: true })).toBeNull();
    expect(decideWorkContinuation({ ...turn, aborted: true })).toBeNull();
    for (const items of [
      [open],
      [{ ...item, status: "parked" }],
      [item, waitingBot],
      [item, waitingUser],
      [item, { ...item, id: "second" }],
    ]) {
      expect(decideWorkContinuation({ ...turn, items })).toBeNull();
    }
  }
  expect(
    decideWorkContinuation({ ...base, items: [item], questionSeries: { itemId: "other" } }),
  ).toBeNull();
});
