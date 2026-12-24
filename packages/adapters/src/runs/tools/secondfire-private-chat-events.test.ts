import { expect, it, vi } from "vitest";
import type { RunContext } from "../assembly/run-context.js";
import type { ToolCall } from "./run-tool-gate.js";
import { selectBuiltinToolsForRun } from "./run-tool-selection.js";
import { messagingTools } from "./run-tools-messaging.js";

const offered = (privateChat: boolean) =>
  selectBuiltinToolsForRun({ groupId: null, trigger: "user", privateChat } as Parameters<
    typeof selectBuiltinToolsForRun
  >[0]).map((tool) => tool.name);

it("offers Space events only outside a member's private chat", () => {
  expect(offered(false)).toContain("emit_event");
  expect(offered(true)).not.toContain("emit_event");
});

it("refuses a Space event from a member's private chat before anything is stored", async () => {
  const stored = vi.fn(() => {
    throw new Error("nothing may be read or stored");
  });
  const ctx = {
    deps: { prisma: new Proxy({}, { get: stored }) },
    run: { id: "run-1", spaceId: "space-1", userId: "user-1", trigger: "user" },
    bot: { id: "bot-1", name: "Ada" },
    secrets: [],
    privateMemberUserId: "user-1",
  } as unknown as RunContext;
  const call = {
    name: "emit_event",
    args: { topic: "demo.topic", data: { note: "words from the private chat" } },
    effectKey: "effect-1",
    finish: async (result: unknown) => result,
  } as unknown as ToolCall;
  expect(await messagingTools.emit_event!(ctx, call)).toEqual({
    error: expect.stringContaining("private chat"),
  });
  expect(stored).not.toHaveBeenCalled();
});
