import type { MessageBlock } from "@rakazo/contracts";
import {
  SECONDFIRE_FREEFALL_EXPIRED_ERROR,
  SECONDFIRE_FREEFALL_EXPIRY_MS,
  SECONDFIRE_FREEFALL_STOPPED_ERROR,
} from "@rakazo/core";
import { APPROVAL_EXPIRED_RESULT } from "@rakazo/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createApprovedEffectReplayQueue,
  isApprovalPausedResult,
} from "../../approvals/approval-effect.js";
import { expireApprovalCard } from "../../approvals/approval-expiry.js";
import type { RunContext } from "../assembly/run-context.js";
import { applyTool } from "./run-tools.js";

const ENV_KEYS = ["SECONDFIRE_PILOT", "SECONDFIRE_COMPUTER_LAB"] as const;

const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

type StoredEffect = {
  id: string;
  runId: string;
  spaceId: string;
  kind: string;
  idempotencyKey: string;
  status: string;
  request: unknown;
  result: unknown;
  reviewDecision?: string;
  reviewReason?: string;
  updatedAt: Date;
};

function createHarness(
  options: { freefall: boolean; computerKind?: string; approvalMode?: "ask" | "auto" | "never" } = {
    freefall: true,
  },
) {
  process.env.SECONDFIRE_PILOT = options.freefall ? "1" : "0";
  process.env.SECONDFIRE_COMPUTER_LAB = options.freefall ? "1" : "0";

  const effects = new Map<string, StoredEffect>();
  let effectSeq = 0;
  let runStatus = "running";
  const pausedMessages: Array<{ id: string; threadId: string; blocks: MessageBlock[] }> = [];
  const scheduledJobs: Array<{ name: string; payload: unknown; availableAt?: Date }> = [];
  const browserNavigate = vi.fn(async (_computer, req: { url: string }) => ({
    url: req.url,
    title: "Example Domain",
    tree: 'button "Invia" [ref=e12]',
    elements: [{ ref: "e12", role: "button", name: "Invia" }],
  }));
  const browserSnapshot = vi.fn(async () => ({
    url: "https://example.com/",
    title: "Example Domain",
    tree: 'button "Invia" [ref=e12]',
    elements: [{ ref: "e12", role: "button", name: "Invia" }],
  }));
  const browserAct = vi.fn(async () => ({
    ok: true,
    url: "https://example.com/sent",
    title: "Sent",
    tree: "Done",
    elements: [],
  }));
  const sandboxObserve = vi.fn(async () => ({
    frameId: "frame-1",
    width: 1280,
    height: 800,
    mimeType: "image/png" as const,
    image: new Uint8Array([1, 2, 3]),
  }));
  const sandboxAct = vi.fn(async () => ({
    completed: 1,
    observation: {
      frameId: "frame-2",
      width: 1280,
      height: 800,
      mimeType: "image/png" as const,
      image: new Uint8Array([4, 5, 6]),
    },
  }));
  const sandboxExecute = vi.fn(async function* () {
    yield { type: "stdout" as const, data: "ok\n" };
    yield { type: "exit" as const, code: 0 };
  });
  const sandboxListFiles = vi.fn(async () => [
    { path: "notes.txt", kind: "file" as const, size: 4 },
  ]);
  const sandboxReadFile = vi.fn(async () => new TextEncoder().encode("ciao"));
  const sandboxWriteFile = vi.fn(async () => undefined);

  const prisma = {
    $queryRaw: vi.fn(async () => []),
    organization: { findFirst: vi.fn(async () => null) },
    space: { findUnique: vi.fn(async () => ({ organizationId: null })) },
    run: {
      findUnique: vi.fn(async () => ({
        id: "run-1",
        status: runStatus,
        spaceId: "space-1",
        userId: "user-1",
        leaseOwner: "worker-1",
        leaseFence: 1,
      })),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    runAttempt: { updateMany: vi.fn(async () => ({ count: 1 })) },
    message: {
      findMany: vi.fn(async () => pausedMessages),
    },
    computer: {
      findUnique: vi.fn(async () => ({
        controlHolder: "none",
        controlLeaseId: null,
        controlBotId: null,
        controlFence: 1,
      })),
    },
    taughtSkill: {
      findFirst: vi.fn(async () => null),
    },
    secret: {
      findMany: vi.fn(async () => []),
      findFirst: vi.fn(async () => null),
    },
    vaultCredential: { findMany: vi.fn(async () => []) },
    vaultItem: { findMany: vi.fn(async () => []) },
    vaultGrant: { findMany: vi.fn(async () => []) },
    spaceSettingOverride: { findUnique: vi.fn(async () => null) },
    externalEffect: {
      create: vi.fn(async ({ data }: { data: Omit<StoredEffect, "id" | "updatedAt"> }) => {
        const existing = [...effects.values()].find(
          (item) => item.idempotencyKey === data.idempotencyKey,
        );
        if (existing) {
          const err = new Error("Unique constraint failed") as Error & { code?: string };
          err.code = "P2002";
          throw err;
        }
        const created: StoredEffect = {
          ...data,
          id: `eff-${++effectSeq}`,
          result: data.result ?? null,
          updatedAt: new Date(),
        };
        effects.set(created.id, created);
        return created;
      }),
      findUnique: vi.fn(async ({ where }: { where: { id?: string; idempotencyKey?: string } }) => {
        if (where.id) return effects.get(where.id) ?? null;
        if (where.idempotencyKey) {
          return (
            [...effects.values()].find((item) => item.idempotencyKey === where.idempotencyKey) ??
            null
          );
        }
        return null;
      }),
      findMany: vi.fn(
        async ({ where }: { where: { runId?: string; status?: string; kind?: string } }) =>
          [...effects.values()].filter(
            (item) =>
              (!where.runId || item.runId === where.runId) &&
              (!where.status || item.status === where.status) &&
              (!where.kind || item.kind === where.kind),
          ),
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string; status?: string | { in: string[] } };
          data: Partial<StoredEffect>;
        }) => {
          const row = effects.get(where.id);
          if (!row) return { count: 0 };
          if (typeof where.status === "string" && row.status !== where.status) return { count: 0 };
          if (
            where.status &&
            typeof where.status === "object" &&
            "in" in where.status &&
            !where.status.in.includes(row.status)
          ) {
            return { count: 0 };
          }
          Object.assign(row, data, { updatedAt: new Date() });
          return { count: 1 };
        },
      ),
    },
    auditEvent: { create: vi.fn(async () => ({})) },
    securityEvent: { create: vi.fn(async () => ({})) },
  };

  const jobs = {
    enqueue: vi.fn(async (job: { name: string; payload: unknown; availableAt?: Date }) => {
      scheduledJobs.push(job);
    }),
    enqueueIn: vi.fn(
      async (_tx: unknown, job: { name: string; payload: unknown; availableAt?: Date }) => {
        scheduledJobs.push(job);
      },
    ),
  };

  const events = {
    append: vi.fn(async () => ({ id: "ev-1", seq: 1 })),
    pauseRunForInput: vi.fn(
      async (input: {
        threadId: string;
        blocks: MessageBlock[];
        onPaused?: (tx: unknown) => Promise<void>;
      }) => {
        runStatus = "waiting_input";
        pausedMessages.push({
          id: `msg-${pausedMessages.length + 1}`,
          threadId: input.threadId,
          blocks: input.blocks,
        });
        await input.onPaused?.(prisma);
        return { continuationRunId: null };
      },
    ),
    answerRunInput: vi.fn(
      async (input: { messageId: string; answer: string; expired?: boolean }) => {
        const msg = pausedMessages.find((item) => item.id === input.messageId);
        const ask = msg?.blocks.find((block) => block.kind === "ask");
        if (ask?.kind !== "ask" || !ask.approvalEffectId) return false;
        const row = effects.get(ask.approvalEffectId);
        if (!row) return false;
        row.status = input.answer === "allow" ? "approved" : "denied";
        if (input.expired) row.result = APPROVAL_EXPIRED_RESULT;
        ask.status = "answered";
        ask.answer = input.answer;
        if (input.expired) ask.expired = true;
        runStatus = "queued";
        return true;
      },
    ),
    publish: vi.fn(async () => undefined),
  };

  const computerKind = options.computerKind ?? "docker";
  const computerRef = { id: "sandbox-1", kind: computerKind };

  const makeCtx = (
    replays: Array<{ kind: string; request: unknown; idempotencyKey?: string }> = [],
  ): RunContext =>
    ({
      deps: {
        prisma,
        jobs,
        events,
        sandbox: {
          observe: sandboxObserve,
          act: sandboxAct,
          execute: sandboxExecute,
          listFiles: sandboxListFiles,
          readFile: sandboxReadFile,
          writeFile: sandboxWriteFile,
        },
        secretStore: {
          get: vi.fn(async () => null),
        },
      },
      run: {
        id: "run-1",
        spaceId: "space-1",
        userId: "user-1",
        botId: "bot-1",
        threadId: "thread-1",
        trigger: "user",
      },
      runId: "run-1",
      attempt: { id: "attempt-1" },
      workerId: "worker-1",
      fence: 1,
      bot: { id: "bot-1", name: "Ada" },
      thread: { id: "thread-1", groupId: null },
      replyMode: "chat",
      secrets: [],
      context: {
        operationId: "op-1",
        traceId: "trace-1",
        spaceId: "space-1",
        userId: "user-1",
        signal: new AbortController().signal,
      },
      providers: {
        browser: {
          describe: () => ({
            id: "fake",
            contractVersion: "1",
            adapterVersion: "0.1.0",
            capabilities: { page: true, refs: true },
          }),
          navigate: browserNavigate,
          snapshot: browserSnapshot,
          act: browserAct,
        },
      },
      computer: {
        stored: { id: "comp-1", kind: computerKind, scope: "team", userId: "user-1" },
        kind: computerKind,
        mode: "team",
        lazy: { ready: true },
        available: true,
        graphical: true,
        graphicalToolsAllowed: true,
        pageBrowserAllowed: true,
        acceptsImages: true,
        modelSeesImages: true,
        heldForTakeover: false,
        get: vi.fn(async () => computerRef),
        checkpoint: { markDirty: vi.fn(), flush: vi.fn(async () => undefined) },
      },
      source: {
        ownerStartedRun: true,
        meetingChat: false,
        messagingChannelRun: false,
        ownerComputerRoutine: false,
      },
      tools: {
        disabled: new Set(),
        offered: [
          { name: "computer_observe" },
          { name: "computer_act" },
          { name: "browser_navigate" },
          { name: "browser_snapshot" },
          { name: "browser_act" },
          { name: "open_path" },
          { name: "launch_app" },
          { name: "shell" },
          { name: "list_files" },
          { name: "read_file" },
          { name: "write_file" },
        ],
        builtins: [
          { name: "computer_observe" },
          { name: "computer_act" },
          { name: "browser_navigate" },
          { name: "browser_snapshot" },
          { name: "browser_act" },
          { name: "open_path" },
          { name: "launch_app" },
          { name: "shell" },
          { name: "list_files" },
          { name: "read_file" },
          { name: "write_file" },
        ],
        connector: new Map(),
        connectedPlugins: [],
        approvedReplays: createApprovedEffectReplayQueue(replays),
      },
      state: {
        tainted: false,
        outsideText: "",
        handedOff: false,
        walletHosts: new Set(),
        vaultUses: new Set(),
        toolResults: new Map(),
        approval: { pausePending: false, request: undefined },
        effects: {
          counts: new Map(),
          occurrences: [],
          restoredPending: undefined,
          consumedIds: new Set(),
          pendingTurnCheckpoints: new Map(),
          storedTurnCheckpoint: false,
        },
        screen: {
          lastFrameId: undefined,
          unchangedVisualStreak: { key: undefined, count: 0, frameId: undefined },
          turn: { mustLook: false },
        },
        reply: {
          assembled: "",
          currentTextSegment: "",
          messageSegments: [],
          narrationSoFar: "",
          textSinceLastStep: "",
          pendingProgress: "",
          lastProgressAt: 0,
          hasStreamedText: false,
          assistantTurnBreakPending: false,
          publishedMidTurnUserMessage: false,
          publishedTerminalSubagent: false,
          discardedMidTurnNarration: false,
          lastDiscardedMidTurnNarration: "",
          explicitNoResponse: false,
          assistantTurnText: "",
          midTurnUserTexts: [],
          midTurnProgressCount: 0,
          turnStartedAtMs: Date.now(),
          progressBudgetStart: 0,
          steeringReplyPending: false,
          computerTaskStarted: false,
          steeringResets: 0,
          lastSteeringResetAt: 0,
          workingNotes: [],
          narrationStatus: undefined,
          pendingToolNames: [],
          toolCalls: [],
          toolOutcomes: new Map(),
          toolStepCalls: new Map(),
          keptResultChars: 0,
          redactor: { push: (s: string) => s, flush: () => "" },
        },
      },
      trust: {
        searchResultUrls: new Set(),
        loadTrustedSites: async () => new Set(),
        loadTrustedConnectors: async () => new Set(),
        loadApprovalRules: async () => [],
        loadAutoReviewPreference: async () => ({
          enabled: options.approvalMode === "auto",
          skipApprovals: options.approvalMode === "never",
        }),
        loadApprovalModel: async () => null,
        routineNamesNewSite: async () => false,
      },
      settleRunningHelpers: vi.fn(async () => undefined),
    }) as unknown as RunContext;

  return {
    prisma,
    jobs,
    events,
    effects,
    pausedMessages,
    scheduledJobs,
    makeCtx,
    mocks: {
      browserNavigate,
      browserSnapshot,
      browserAct,
      sandboxObserve,
      sandboxAct,
      sandboxExecute,
      sandboxListFiles,
      sandboxReadFile,
      sandboxWriteFile,
    },
  };
}

describe("Freefall real-bot computer action proposals", () => {
  it("proposes before executing, runs only the confirmed action, and re-proposes the next action with element labels", async () => {
    const h = createHarness({ freefall: true, approvalMode: "never" });
    const ctx1 = h.makeCtx();

    // 1) Bot tries to open a page -> pauses with plain-Italian proposal and 10-minute expiry.
    const paused = await applyTool(
      ctx1,
      "browser_navigate",
      { url: "https://example.com" },
      "exec-1",
    );
    expect(isApprovalPausedResult(paused)).toBe(true);
    expect(h.mocks.browserNavigate).not.toHaveBeenCalled();

    const ask = h.pausedMessages[0]?.blocks[0];
    expect(ask).toMatchObject({
      kind: "ask",
      computerProposal: true,
      text: "Apri la pagina example.com",
      status: "pending",
      actions: [
        { id: "allow", label: "Confirm" },
        { id: "deny", label: "Stop" },
      ],
    });
    const expireJob = h.scheduledJobs.find((job) => job.name === "approval.expire");
    expect(expireJob).toBeDefined();
    const delayMs = expireJob!.availableAt!.getTime() - Date.now();
    expect(delayMs).toBeGreaterThan(SECONDFIRE_FREEFALL_EXPIRY_MS - 5_000);
    expect(delayMs).toBeLessThanOrEqual(SECONDFIRE_FREEFALL_EXPIRY_MS + 5_000);

    // 2) User clicks Confirm -> replaying executes ONLY browser_navigate.
    const effect = [...h.effects.values()][0]!;
    await h.events.answerRunInput({ messageId: h.pausedMessages[0]!.id, answer: "allow" });
    const ctx2 = h.makeCtx([
      { kind: effect.kind, request: effect.request, idempotencyKey: effect.idempotencyKey },
    ]);
    const confirmedResult = await applyTool(
      ctx2,
      "browser_navigate",
      { url: "https://example.com" },
      "exec-1",
    );
    expect(isApprovalPausedResult(confirmedResult)).toBe(false);
    expect(h.mocks.browserNavigate).toHaveBeenCalledOnce();

    // 3) Next mutating action (clicking element e12 learned from navigate) proposes "Clicca su Invia".
    const nextPaused = await applyTool(
      ctx2,
      "browser_act",
      { actions: [{ kind: "click", ref: "e12" }] },
      "exec-2",
    );
    expect(isApprovalPausedResult(nextPaused)).toBe(true);
    expect(h.mocks.browserAct).not.toHaveBeenCalled();
    expect(h.pausedMessages[1]?.blocks[0]).toMatchObject({
      kind: "ask",
      computerProposal: true,
      text: "Clicca su Invia",
    });
  });

  it("executes nothing on Stop, tells the bot the user stopped it, and blocks self-retries", async () => {
    const h = createHarness({ freefall: true });
    const ctx1 = h.makeCtx();

    const paused = await applyTool(ctx1, "shell", { command: "echo hi" }, "exec-shell-1");
    expect(isApprovalPausedResult(paused)).toBe(true);
    expect(h.mocks.sandboxExecute).not.toHaveBeenCalled();

    // User clicks Stop.
    await h.events.answerRunInput({ messageId: h.pausedMessages[0]!.id, answer: "deny" });
    const ctx2 = h.makeCtx();
    const stoppedResult = await applyTool(ctx2, "shell", { command: "echo hi" }, "exec-shell-1");
    expect(stoppedResult).toEqual({
      error: SECONDFIRE_FREEFALL_STOPPED_ERROR,
      stopped: true,
    });
    expect(h.mocks.sandboxExecute).not.toHaveBeenCalled();

    // Bot tries to retry shell on its own -> refused immediately without executing or re-asking.
    const retryResult = await applyTool(ctx2, "shell", { command: "echo again" }, "exec-shell-2");
    expect(retryResult).toMatchObject({
      error: SECONDFIRE_FREEFALL_STOPPED_ERROR,
    });
    expect(h.mocks.sandboxExecute).not.toHaveBeenCalled();
    expect(h.pausedMessages).toHaveLength(1);
  });

  it("cancels like Stop after 10 minutes with no answer and reports expiry to the bot", async () => {
    const h = createHarness({ freefall: true });
    const ctx1 = h.makeCtx();

    const paused = await applyTool(
      ctx1,
      "computer_act",
      { actions: [{ kind: "scroll", direction: "down", amount: 3 }] },
      "exec-scroll-1",
    );
    expect(isApprovalPausedResult(paused)).toBe(true);
    expect(h.mocks.sandboxAct).not.toHaveBeenCalled();

    const effect = [...h.effects.values()][0]!;
    await expireApprovalCard(
      {
        prisma: h.prisma as never,
        events: h.events as never,
        jobs: h.jobs as never,
      },
      { runId: "run-1", effectId: effect.id },
    );

    expect(h.pausedMessages[0]?.blocks[0]).toMatchObject({
      status: "answered",
      answer: "deny",
      expired: true,
    });

    const ctx2 = h.makeCtx();
    const expiredResult = await applyTool(
      ctx2,
      "computer_act",
      { actions: [{ kind: "scroll", direction: "down", amount: 3 }] },
      "exec-scroll-1",
    );
    expect(expiredResult).toEqual({
      error: SECONDFIRE_FREEFALL_EXPIRED_ERROR,
      expired: true,
    });
    expect(h.mocks.sandboxAct).not.toHaveBeenCalled();

    // Retrying after expiry in the same run is also blocked like Stop.
    const retryAfterExpiry = await applyTool(
      ctx2,
      "computer_act",
      { actions: [{ kind: "click", x: 10, y: 20 }] },
      "exec-scroll-2",
    );
    expect(retryAfterExpiry).toMatchObject({ error: SECONDFIRE_FREEFALL_STOPPED_ERROR });
    expect(h.mocks.sandboxAct).not.toHaveBeenCalled();
  });

  it("keeps read-only computer tools free when Freefall is enabled", async () => {
    const h = createHarness({ freefall: true });
    const ctx = h.makeCtx();

    const observe = await applyTool(ctx, "computer_observe", {}, "read-1");
    const snap = await applyTool(ctx, "browser_snapshot", {}, "read-2");
    const files = await applyTool(ctx, "list_files", {}, "read-3");
    const read = await applyTool(ctx, "read_file", { path: "notes.txt" }, "read-4");

    expect(isApprovalPausedResult(observe)).toBe(false);
    expect(isApprovalPausedResult(snap)).toBe(false);
    expect(isApprovalPausedResult(files)).toBe(false);
    expect(isApprovalPausedResult(read)).toBe(false);
    expect(h.pausedMessages).toHaveLength(0);
    expect(h.mocks.sandboxObserve).toHaveBeenCalledOnce();
    expect(h.mocks.browserSnapshot).toHaveBeenCalledOnce();
    expect(h.mocks.sandboxListFiles).toHaveBeenCalledOnce();
    expect(h.mocks.sandboxReadFile).toHaveBeenCalledOnce();
  });

  it("runs all computer tools immediately when Freefall is off or on user's own machine", async () => {
    for (const cfg of [
      { freefall: false, computerKind: "docker" },
      { freefall: true, computerKind: "desktop" },
    ]) {
      const h = createHarness(cfg);
      const ctx = h.makeCtx();

      expect(
        isApprovalPausedResult(
          await applyTool(ctx, "browser_navigate", { url: "https://example.com" }, "off-1"),
        ),
      ).toBe(false);
      expect(
        isApprovalPausedResult(
          await applyTool(
            ctx,
            "computer_act",
            { actions: [{ kind: "scroll", direction: "down", amount: 2 }] },
            "off-2",
          ),
        ),
      ).toBe(false);
      expect(
        isApprovalPausedResult(await applyTool(ctx, "open_path", { path: "docs/a.pdf" }, "off-3")),
      ).toBe(false);
      expect(
        isApprovalPausedResult(
          await applyTool(ctx, "launch_app", { application: "Chromium" }, "off-4"),
        ),
      ).toBe(false);
      expect(
        isApprovalPausedResult(await applyTool(ctx, "shell", { command: "echo ok" }, "off-5")),
      ).toBe(false);
      expect(
        isApprovalPausedResult(
          await applyTool(ctx, "write_file", { path: "notes.txt", content: "hi" }, "off-6"),
        ),
      ).toBe(false);
      expect(h.pausedMessages).toHaveLength(0);
    }
  });
});
