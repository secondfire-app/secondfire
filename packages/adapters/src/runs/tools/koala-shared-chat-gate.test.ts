import type * as Core from "@rakazo/core";
import type * as Db from "@rakazo/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { gateToolCall } from "./run-tool-gate.js";
import type { ToolRequest } from "./run-tool-request.js";

const plans = vi.hoisted(() => [] as string[]);
vi.mock("@rakazo/core", async (importOriginal) => {
  const core = await importOriginal<typeof Core>();
  return {
    ...core,
    planActionGate: (input: Parameters<typeof core.planActionGate>[0]) => {
      const plan = core.planActionGate(input);
      plans.push(plan);
      return plan;
    },
  };
});
vi.mock("@rakazo/db", async (importOriginal) => ({
  ...(await importOriginal<typeof Db>()),
  recordAuditEvent: vi.fn(async () => {}),
}));
// Recording the effect a person answers is where an ask begins; the test stops there.
vi.mock("../lifecycle/run-effects.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  recordEffect: vi.fn(async () => {
    throw new Error("asks the user");
  }),
}));

/**
 * Koala fork, chat condivisa (21/11/2026): as for Johnny, an email, a web page or any outside
 * content must not make an agent create a shared chat or invite people. Before such content
 * entered the turn the call goes through; after, the person is asked every time, and a space that
 * never asks refuses it. A message from a chat app counts as outside content too.
 */
function gate(options: {
  tool?: string;
  tainted: boolean;
  outsideMessage?: boolean;
  neverAsk?: boolean;
  rule?: "always_allow";
}) {
  const tool = options.tool ?? "create_shared_chat";
  const args = { title: "Tutto il team", everyone: true, all_agents: true };
  const executionId = JSON.stringify(["pi-tool", "main", "call-1"]);
  const request: ToolRequest = {
    name: tool,
    args,
    executionId,
    connectorCall: { tool, args, executionId, route: undefined },
    effectRequest: args,
    resolvedTool: undefined,
    catalogRemapped: false,
    nextApprovedTool: undefined,
    approvedEffectKey: undefined,
    replayEffectToolName: tool,
    fleetSummary: undefined,
    heldForApproval: false,
    settingsChange: false,
    ignoresAllowRules: false,
    purchase: undefined,
    cardUse: undefined,
    loginUse: undefined,
  };
  const ctx = {
    deps: { prisma: { attempt: { count: async () => 1 } } },
    run: { id: "run-1", userId: "user-1", spaceId: "space-1", trigger: "user" },
    runId: "run-1",
    bot: { id: "bot-1", name: "Helper" },
    thread: { id: "thread-1" },
    context: { signal: new AbortController().signal },
    source: { ownerStartedRun: true },
    tools: { connector: new Map(), connectedPlugins: [] },
    state: {
      tainted: options.tainted,
      effects: { consumedIds: new Set(), counts: new Map(), occurrences: [] },
    },
    trust: {
      needsEventApproval: async () => false,
      receivedOutsideMessage: async () => Boolean(options.outsideMessage),
      loadApprovalRules: async () =>
        options.rule ? [{ effect: options.rule, matchKind: "tool", matchValue: tool }] : [],
      loadAutoReviewPreference: async () => ({
        enabled: false,
        skipApprovals: Boolean(options.neverAsk),
      }),
    },
  };
  return gateToolCall(ctx as never, request, undefined).then(
    (outcome) => outcome,
    (error: Error) => error.message,
  );
}

// Koala fork, agenti nella chat: adding or removing an agent follows the same rule.
describe.each(["create_shared_chat", "add_chat_agent", "remove_chat_agent"])(
  "gateToolCall: %s",
  (tool) => {
    beforeEach(() => {
      plans.length = 0;
    });

    it("goes through when only the person's request is in the turn", async () => {
      for (const options of [{}, { neverAsk: true }]) {
        plans.length = 0;
        await gate({ tool, tainted: false, ...options });
        expect(plans).toEqual(["allow"]);
      }
    });

    it("asks the person every time once outside content entered the turn, even over Always allow", async () => {
      for (const options of [
        { tainted: true },
        { tainted: true, rule: "always_allow" as const },
        { tainted: false, outsideMessage: true },
      ]) {
        plans.length = 0;
        expect(await gate({ tool, ...options })).toBe("asks the user");
        expect(plans).toEqual(["ask"]);
      }
    });

    it("is refused after outside content in a space that never asks", async () => {
      expect(await gate({ tool, tainted: true, neverAsk: true })).toEqual({
        result: { error: expect.stringContaining("needs the owner's approval") },
      });
      expect(plans).toEqual(["deny"]);
    });
  },
);
