import { FLEET_TOOL_NAMES } from "@rakazo/contracts";
import { withKoalaFullAccessFixture } from "@rakazo/db/koala-access-test-support";
import { describe, expect, it } from "vitest";
import type { RunContext } from "../../../runs/assembly/run-context.js";
import { selectBuiltinToolsForRun } from "../../../runs/tools/run-tool-selection.js";
import { applyTool } from "../../../runs/tools/run-tools.js";
import { refusalCode } from "../../../runs/turn/tool-refusal.js";
import { helperPrompt, resultPrompt } from "../../../tasks/background-helpers.prompt.js";

function toolsFor(trigger: string) {
  return selectBuiltinToolsForRun({
    trigger,
    groupId: null,
    fleetManagement: true,
    hasTeammates: true,
    graphicalToolsAllowed: false,
    semanticMemoryEnabled: false,
    messagingChannelRun: false,
  });
}

describe("helpers know who they are talking to", () => {
  it("tells the helper its task comes from the parent bot, not the user", () => {
    // The helper: record what it was told, then answer.
    const prompt = helperPrompt({ name: "scout", task: "count the files", instructions: "" });
    expect(prompt).toContain('You are a background helper named "scout"');
    expect(prompt).toContain("do not address the user directly");
    expect(prompt).toContain("Messages marked as automated come from Koala, not from the user.");
    expect(prompt).toContain("Task from the bot (not from the user):\ncount the files");
  });

  it("never lets the helper inherit any bot management tool", () => {
    const helper = toolsFor("helper").map((tool) => tool.name);
    expect(helper).toContain("read_file");
    for (const name of FLEET_TOOL_NAMES) expect(helper).not.toContain(name);
    expect(toolsFor("user").map((tool) => tool.name)).toContain("list_fleet");
  });

  it("refuses update_bot's bot management form from the independent helper run", async () => {
    const ctx = {
      runId: "helper-run",
      run: {
        id: "helper-run",
        trigger: "helper",
        spaceId: "space",
        threadId: "thread",
        userId: "owner",
      },
      thread: { id: "thread" },
      bot: { id: "parent" },
      context: { signal: new AbortController().signal },
      deps: { prisma: withKoalaFullAccessFixture({}) },
      state: {},
      source: { ownerComputerRoutine: false },
      secrets: [],
      tools: { connector: new Map(), builtins: toolsFor("helper"), disabled: new Set() },
    } as unknown as RunContext;
    const result = await applyTool(
      ctx,
      "update_bot",
      { bot_id: "child", name: "Changed" },
      "call-1",
    );
    expect(refusalCode(result)).toBe("helper_tool_unavailable");
  });

  it("hands the helper's answer back to the bot as the helper's, not the user's", () => {
    // The main bot hands work to a helper and reads back what the tool returns.
    const result = resultPrompt("scout", "completed", "There are 3 files.");
    expect(result).toContain('Your subagent "scout" finished.');
    expect(result).toContain("This is its result, not a message from the user.");
    expect(result).toContain(
      '<helper_result from="scout" status="completed">\nThere are 3 files.\n</helper_result>',
    );
  });
});
