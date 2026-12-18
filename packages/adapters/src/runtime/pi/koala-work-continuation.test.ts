import { createLogger, createTestSink, installLogger } from "@rakazo/logging";
import { expect, it } from "vitest";
import { createWorkContinuation, notedWorkTool } from "./koala-work-continuation.js";

function openWork(
  extra: Partial<Parameters<typeof createWorkContinuation>[0]> = {},
): ReturnType<typeof createWorkContinuation> {
  return createWorkContinuation({
    trigger: "user",
    guest: false,
    threadId: "thread-1",
    group: false,
    reserved: false,
    quiet: false,
    scratchpadOffered: true,
    loadItems: async () => [],
    ...extra,
  });
}

it("restarts a promise three times and then stops", async () => {
  const continueOpenWork = openWork();
  const turn = {
    text: "Ora procedo da solo.",
    toolNames: [],
    aborted: false,
    pausePending: false,
  };
  expect(await continueOpenWork(turn)).toContain("The work is still open");
  expect(await continueOpenWork(turn)).toContain("The work is still open");
  expect(await continueOpenWork(turn)).toContain("The work is still open");
  expect(await continueOpenWork(turn)).toBeNull();
});

it("still catches a promise when the scratchpad cannot be read", async () => {
  const continueOpenWork = openWork({
    loadItems: async () => {
      throw new Error("no table");
    },
  });
  expect(
    await continueOpenWork({
      text: "Done.",
      toolNames: [],
      aborted: false,
      pausePending: false,
    }),
  ).toBeNull();
  expect(
    await continueOpenWork({
      text: "Ci vorranno alcuni minuti.",
      toolNames: [],
      aborted: false,
      pausePending: false,
    }),
  ).toContain("The work is still open");
});

it("asks the bot to mark that it is waiting after it already wrote to another bot", async () => {
  const continueOpenWork = openWork({
    loadItems: async () => [
      { status: "open", notes: "work-continuity: phase=in_progress\nInvoice" },
    ],
  });
  expect(
    await continueOpenWork({
      text: "Ho scritto a Accounting.",
      toolNames: [notedWorkTool("use_tool", { name: "message_bot" })],
      aborted: false,
      pausePending: false,
    }),
  ).toContain("Do not send another message");
});

it("records one spent step when it schedules another, and stays quiet on NO_RESPONSE", async () => {
  const seen: string[] = [];
  const continueOpenWork = openWork({
    loadItems: async () => [
      { id: "item-1", status: "open", notes: "work-continuity: phase=in_progress\nInvoice" },
    ],
    noteSpent: async (items) => {
      seen.push(items.map((item) => item.id ?? "").join(","));
    },
  });
  expect(
    await continueOpenWork({
      text: "NO_RESPONSE",
      toolNames: [],
      aborted: false,
      pausePending: false,
    }),
  ).toBeNull();
  expect(seen).toEqual([]);
  expect(
    await continueOpenWork({
      text: "Done.",
      toolNames: [],
      aborted: false,
      pausePending: false,
    }),
  ).toContain("The work is still open");
  expect(seen).toEqual(["item-1"]);
});

it("emits a privacy-safe structured cap signal and calls noteStopped when a cap stops work", async () => {
  const sink = createTestSink();
  installLogger(createLogger({ service: "test", sinks: [sink] }));
  const stopped: Array<{ ids: string[]; reason: string }> = [];
  const continueOpenWork = openWork({
    runId: "run-9",
    botId: "bot-9",
    loadItems: async () => [
      {
        id: "item-9",
        status: "open",
        notes: 'work-continuity: phase=in_progress thread="thread-1" spent=9\nSecret body',
      },
    ],
    noteStopped: async (items, stopReason) => {
      stopped.push({ ids: items.map((item) => item.id ?? ""), reason: stopReason });
    },
  });

  expect(
    await continueOpenWork({
      text: "Secret reply text",
      toolNames: [],
      aborted: false,
      pausePending: false,
    }),
  ).toBeNull();
  expect(stopped).toEqual([{ ids: ["item-9"], reason: "item_cap" }]);
  const capEvent = sink.events.find((event) => event.message === "work_continuity.cap_reached");
  expect(capEvent).toMatchObject({
    level: "warn",
    "work_continuity.stop_reason": "item_cap",
    "work_continuity.trigger": "user",
    "work_continuity.continuations": 0,
    "work_continuity.max_per_run": 3,
    "work_continuity.spent_max": 9,
    "work_continuity.max_per_item": 9,
    "work_continuity.open_item_count": 1,
    "thread.id": "thread-1",
    "run.id": "run-9",
    "bot.id": "bot-9",
  });
  const serialized = JSON.stringify(capEvent);
  expect(serialized).not.toContain("Secret body");
  expect(serialized).not.toContain("Secret reply text");
});
