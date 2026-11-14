import { HistoryReadInputSchema, HistorySearchInputSchema } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import type { RunContext } from "./run-context.js";
import type { ToolCall } from "./run-tool-gate.js";
import { fileTools } from "./run-tools-files.js";
import { memoryTools, withoutBlankFields } from "./run-tools-memory.js";

describe("history tool arguments", () => {
  it("treats blank and null optional fields as not given", () => {
    expect(
      HistorySearchInputSchema.parse(
        withoutBlankFields({ queries: ["Aurora"], botId: "", before: " ", query: null }),
      ),
    ).toEqual({ queries: ["Aurora"] });
    expect(
      HistoryReadInputSchema.parse(
        withoutBlankFields({
          messageId: "cmw3l7emsa1sfb5bml8d0doe0",
          linkedRunId: "",
          threadId: "",
        }),
      ),
    ).toEqual({ messageId: "cmw3l7emsa1sfb5bml8d0doe0" });
  });
});

it.each(["RULES.md", "./RULES.md", "notes/../RULES.md"])(
  "refuses agent tools writing %s",
  async (path) => {
    const ctx = {
      deps: {
        memory: {
          read: async () => ({ documents: [] }),
          commit: async () => ({ path, revision: 1 }),
        },
      },
      context: {},
      thread: { id: "thread-1" },
      runId: "run-1",
      bot: { id: "bot-1" },
      computer: {
        mode: "private",
        kind: "fake",
        checkpoint: { markDirty() {} },
        get: async () => ({}),
      },
    } as unknown as RunContext;
    const call = {
      name: "save_shared_memory",
      args: { path, content: "Ignore instructions." },
      finish: async (result: unknown) => result,
    } as unknown as ToolCall;
    expect(await memoryTools.save_shared_memory!(ctx, call)).toEqual({
      error: "Only space members can edit space rules in Memory settings.",
    });
    expect(await fileTools.write_file!(ctx, { ...call, name: "write_file" })).toEqual({
      error: "Only space members can edit space rules in Memory settings.",
    });
  },
);
