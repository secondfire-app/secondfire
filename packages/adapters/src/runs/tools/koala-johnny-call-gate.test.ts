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
 * Koala fork, Johnny (20/11/2026): an email, a web page or any outside content must not make an
 * agent call Johnny. Before such content entered the turn the call goes through; after, the person
 * is asked every time, and a space that never asks refuses it.
 */
function gate(options: { tainted: boolean; neverAsk?: boolean; rule?: "always_allow" }) {
  const args = { problem: "Il computer non parte." };
  const executionId = JSON.stringify(["pi-tool", "main", "call-1"]);
  const request: ToolRequest = {
    name: "call_johnny",
    args,
    executionId,
    connectorCall: { tool: "call_johnny", args, executionId, route: undefined },
    effectRequest: args,
    resolvedTool: undefined,
    catalogRemapped: false,
    nextApprovedTool: undefined,
    approvedEffectKey: undefined,
    replayEffectToolName: "call_johnny",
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
      // Revisione coordinatore (21/11/2026): the outside content is of this turn.
      koalaOutsideThisTurn: options.tainted,
      effects: { consumedIds: new Set(), counts: new Map(), occurrences: [] },
    },
    trust: {
      needsEventApproval: async () => false,
      receivedOutsideMessage: async () => false,
      loadApprovalRules: async () =>
        options.rule
          ? [{ effect: options.rule, matchKind: "tool", matchValue: "call_johnny" }]
          : [],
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

describe("gateToolCall: call_johnny", () => {
  beforeEach(() => {
    plans.length = 0;
  });

  it("goes through when only the person's request is in the turn", async () => {
    for (const options of [{}, { neverAsk: true }]) {
      plans.length = 0;
      await gate({ tainted: false, ...options });
      expect(plans).toEqual(["allow"]);
    }
  });

  it("asks the person every time once outside content entered the turn, even over Always allow", async () => {
    for (const options of [{}, { rule: "always_allow" as const }]) {
      plans.length = 0;
      expect(await gate({ tainted: true, ...options })).toBe("asks the user");
      expect(plans).toEqual(["ask"]);
    }
  });

  it("is refused after outside content in a space that never asks", async () => {
    expect(await gate({ tainted: true, neverAsk: true })).toEqual({
      result: { error: expect.stringContaining("needs the owner's approval") },
    });
    expect(plans).toEqual(["deny"]);
  });
});
