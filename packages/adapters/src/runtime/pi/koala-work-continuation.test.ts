import { afterEach, expect, it } from "vitest";
import {
  clearWorkContinuation,
  createWorkContinuation,
  notedWorkTool,
} from "./koala-work-continuation.js";

afterEach(() => clearWorkContinuation("run-1"));

it("restarts a promise three times and then stops", async () => {
  const continueOpenWork = createWorkContinuation({
    runId: "run-1",
    trigger: "user",
    guest: false,
    loadItems: async () => [],
  });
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
  const continueOpenWork = createWorkContinuation({
    runId: "run-1",
    trigger: "user",
    guest: false,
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
  const continueOpenWork = createWorkContinuation({
    runId: "run-1",
    trigger: "user",
    guest: false,
    loadItems: async () => [
      { status: "open", notes: "work-continuity: phase=in_progress\nInvoice" },
    ],
  });
  expect(
    await continueOpenWork({
      text: "Ho scritto a Contabilità.",
      toolNames: [notedWorkTool("use_tool", { name: "message_bot" })],
      aborted: false,
      pausePending: false,
    }),
  ).toContain("Do not send another message");
});
