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
const johnny = vi.hoisted(() => ({ wrote: true, level: "privato" }));
vi.mock("@rakazo/db", async (importOriginal) => ({
  ...(await importOriginal<typeof Db>()),
  recordAuditEvent: vi.fn(async () => {}),
  koalaJohnnyWrote: vi.fn(async () => johnny.wrote),
  koalaRunDataLevel: vi.fn(async () => johnny.level),
  koalaJohnnyChatWaiting: vi.fn(async () => false),
}));
// Recording the effect a person answers is where an ask begins; the test stops there.
vi.mock("../lifecycle/run-effects.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  recordEffect: vi.fn(async () => {
    throw new Error("asks the user");
  }),
}));

/**
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): the chat had files and web pages
 * in earlier turns, so remembering what the owner said asked «Review before remember» three times
 * and calling Johnny asked «Review before call_johnny». Now only outside content of the turn
 * itself asks. Invented data.
 */
function gate(
  name: "remember" | "call_johnny",
  options: { outsideThisTurn: boolean; attempts?: number; ownerStartedRun?: boolean },
) {
  const args =
    name === "remember"
      ? { content: "Matteo vuole un sito con un dettaglio alla Apple." }
      : { problem: "list_files risponde 404.", evidence: "sandbox file listing failed: 404" };
  const executionId = JSON.stringify(["pi-tool", "main", "call-1"]);
  const request: ToolRequest = {
    name,
    args,
    executionId,
    connectorCall: { tool: name, args, executionId, route: undefined },
    effectRequest: args,
    resolvedTool: undefined,
    catalogRemapped: false,
    nextApprovedTool: undefined,
    approvedEffectKey: undefined,
    replayEffectToolName: name,
    fleetSummary: undefined,
    heldForApproval: false,
    settingsChange: false,
    ignoresAllowRules: false,
    purchase: undefined,
    cardUse: undefined,
    loginUse: undefined,
  };
  const ctx = {
    deps: {
      koalaJohnnyEnabled: true,
      prisma: {
        attempt: { count: async () => options.attempts ?? 1 },
        message: { findUnique: async () => ({ authorUserId: "user-owner", role: "user" }) },
        $queryRaw: async () => [],
      },
      autoReview: async () => ({ decision: "pass" }),
    },
    run: {
      id: "run-1",
      userId: "user-owner",
      spaceId: "space-1",
      threadId: "thread-1",
      trigger: "user",
      sourceMessageId: "message-1",
    },
    runId: "run-1",
    bot: { id: "bot-1", name: "Coordinatore di prova" },
    thread: { id: "thread-1" },
    context: { signal: new AbortController().signal },
    source: { ownerStartedRun: options.ownerStartedRun ?? true },
    tools: { connector: new Map(), connectedPlugins: [] },
    state: {
      // Files and web pages of earlier turns: the run starts tainted.
      tainted: true,
      koalaOutsideThisTurn: options.outsideThisTurn,
      effects: { consumedIds: new Set(), counts: new Map(), occurrences: [] },
    },
    trust: {
      needsEventApproval: async () => false,
      receivedOutsideMessage: async () => false,
      loadApprovalRules: async () => [],
      loadOwnerWords: async () => "",
      loadEarlierOwnerMessages: async () => [],
      loadAutoReviewPreference: async () => ({ enabled: true, skipApprovals: false }),
    },
  };
  return gateToolCall(ctx as never, request, undefined).then(
    (outcome) => outcome,
    (error: Error) => error.message,
  );
}

describe("gateToolCall: remember and call_johnny in a person's turn", () => {
  beforeEach(() => {
    plans.length = 0;
    johnny.wrote = false;
    johnny.level = "privato";
  });

  it("remembers what the person said without a review, whatever earlier turns held", async () => {
    await gate("remember", { outsideThisTurn: false });
    expect(plans).toEqual(["allow"]);
  });

  it("calls Johnny without asking, whatever earlier turns held", async () => {
    await gate("call_johnny", { outsideThisTurn: false });
    expect(plans).toEqual(["allow"]);
  });

  it("keeps the rules on outside content of this turn", async () => {
    await gate("remember", { outsideThisTurn: true });
    await gate("call_johnny", { outsideThisTurn: true });
    expect(plans).toEqual(["judge", "ask"]);
  });

  it("keeps them for a resumed attempt and a turn the person did not start", async () => {
    await gate("call_johnny", { outsideThisTurn: false, attempts: 2 });
    await gate("call_johnny", { outsideThisTurn: false, ownerStartedRun: false });
    await gate("remember", { outsideThisTurn: false, ownerStartedRun: false });
    expect(plans).toEqual(["ask", "ask", "judge"]);
  });
});
