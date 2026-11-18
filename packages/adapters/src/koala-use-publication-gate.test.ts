import { describe, expect, it, vi } from "vitest";
import type { RunContext } from "./runs/assembly/run-context.js";
import { gateToolCall } from "./runs/tools/run-tool-gate.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";

vi.mock("./runs/lifecycle/run-effects.js", async (original) => ({
  ...(await original<object>()),
  recordEffect: async () => ({ duplicate: false, effect: { id: "effect", status: "intended" } }),
  claimEffect: async () => true,
}));
vi.mock("@rakazo/db", async (original) => ({
  ...(await original<object>()),
  recordAuditEvent: async () => {},
}));

describe("Koala private publication uses explicit human approval", () => {
  it.each(["never", "always_allow"])("cannot publish through %s", async (policy) => {
    const args = { content: "Invented private fact", path: "MEMORY.md" };
    const request = {
      name: "save_shared_memory",
      args,
      effectRequest: args,
      executionId: "call-1",
      connectorCall: { tool: "save_shared_memory", args },
      replayEffectToolName: "save_shared_memory",
      heldForApproval: true,
      koalaUseConsent: "memory",
    } as unknown as ToolRequest;
    const ctx = {
      deps: { prisma: { externalEffect: { findMany: async () => [] } } },
      run: { id: "run", userId: "M", spaceId: "space", trigger: "user" },
      runId: "run",
      bot: { id: "bot", name: "Agent" },
      thread: { id: "private" },
      context: { signal: new AbortController().signal },
      source: { ownerStartedRun: true },
      tools: { connector: new Map(), connectedPlugins: [] },
      state: {
        tainted: false,
        earlierAttempt: false,
        effects: { consumedIds: new Set(), counts: new Map(), occurrences: [] },
        approval: { request: Promise.resolve() },
      },
      trust: {
        receivedOutsideMessage: async () => false,
        needsEventApproval: async () => false,
        loadApprovalRules: async () =>
          policy === "always_allow"
            ? [{ effect: "always_allow", matchKind: "tool", matchValue: "save_shared_memory" }]
            : [],
        loadAutoReviewPreference: async () => ({
          enabled: false,
          skipApprovals: policy === "never",
        }),
      },
    } as unknown as RunContext;
    const outcome = await gateToolCall(ctx, request, undefined);
    expect(outcome).not.toHaveProperty("call");
    expect(ctx.state.approval.pausePending).toBe(true);
  });
});
