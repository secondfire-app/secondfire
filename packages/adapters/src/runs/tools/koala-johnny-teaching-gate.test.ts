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
}));
// Recording the effect a person answers is where an ask begins; the test stops there.
vi.mock("../lifecycle/run-effects.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  recordEffect: vi.fn(async () => {
    throw new Error("asks the user");
  }),
}));

/**
 * Koala fork, Johnny (20/11/2026), decision of the owner: in a turn Johnny's message started, what
 * Johnny teaches goes into the agent's memory without a review, even when the chat's history
 * replays outside content; outside content of the turn itself keeps the review.
 */
function gate(options: { outsideThisTurn: boolean; neverAsk?: boolean }) {
  const args = { content: "Riprova dopo un minuto." };
  const executionId = JSON.stringify(["pi-tool", "main", "call-1"]);
  const request: ToolRequest = {
    name: "remember",
    args,
    executionId,
    connectorCall: { tool: "remember", args, executionId, route: undefined },
    effectRequest: args,
    resolvedTool: undefined,
    catalogRemapped: false,
    nextApprovedTool: undefined,
    approvedEffectKey: undefined,
    replayEffectToolName: "remember",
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
      // Koala fork, unione 20/11/2026: Johnny exists only once the installation turns him on.
      koalaJohnnyEnabled: true,
      prisma: {
        attempt: { count: async () => 1 },
        message: { findUnique: async () => ({ authorUserId: "user-johnny", role: "user" }) },
        $queryRaw: async () => [],
      },
      // The approval model passes everything: a review that runs shows up as «judge».
      autoReview: async () => ({ decision: "pass" }),
    },
    run: {
      id: "run-1",
      userId: "user-johnny",
      spaceId: "space-1",
      trigger: "user",
      sourceMessageId: "message-1",
    },
    runId: "run-1",
    bot: { id: "bot-1", name: "Helper" },
    thread: { id: "thread-1" },
    context: { signal: new AbortController().signal },
    source: { ownerStartedRun: true },
    tools: { connector: new Map(), connectedPlugins: [] },
    state: {
      // The chat's history replayed outside content: the run starts tainted.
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
      loadAutoReviewPreference: async () => ({
        enabled: true,
        skipApprovals: Boolean(options.neverAsk),
      }),
    },
  };
  return gateToolCall(ctx as never, request, undefined).then(
    (outcome) => outcome,
    (error: Error) => error.message,
  );
}

describe("gateToolCall: what Johnny teaches", () => {
  beforeEach(() => {
    plans.length = 0;
    johnny.wrote = true;
    johnny.level = "privato";
  });

  it("is saved without a review in Johnny's turn, history or not", async () => {
    await gate({ outsideThisTurn: false });
    expect(plans).toEqual(["allow"]);
  });

  it("keeps the review when outside content or client data entered the turn", async () => {
    await gate({ outsideThisTurn: true });
    expect(plans).toEqual(["judge"]);
    plans.length = 0;
    johnny.level = "riservato";
    await gate({ outsideThisTurn: false });
    expect(plans).toEqual(["judge"]);
  });

  // Revisione coordinatore (21/11/2026): any person's own words are remembered without a review
  // when only earlier turns held outside content (koala-revisione-conferme-gate.test.ts).
  it("keeps the review in any other person's turn with outside content of the turn", async () => {
    johnny.wrote = false;
    await gate({ outsideThisTurn: true });
    expect(plans).toEqual(["judge"]);
  });
});
