import type { AgentRunRequest, ComputerRef } from "@rakazo/adapter-kit";
import { KOALA_NO_COMPUTER_TOOL_ERROR } from "@rakazo/core";
import { createLogger, createTestSink, installLogger } from "@rakazo/logging";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ComputerLifecycleModule from "../../computers/computer-lifecycle.js";
import { createRunExecutor } from "../../koala-access-executor.test-support.js";
import {
  KOALA_BOT_COMPUTER_TOOL_NAMES,
  KOALA_NO_COMPUTER_INSTRUCTION,
} from "../../koala-no-computer.js";
import { NO_SANDBOX_MESSAGE } from "../../providers/computer/none/none-sandbox.js";
import { COMPUTER_USE_INSTRUCTION } from "../assembly/run-instructions.prompt.js";

// Koala fork, 20/11/2026: with SANDBOX_PROVIDER=none a request that needs a computer failed the
// whole run ("Computers unavailable…") and the chat blamed the model provider.

const sink = createTestSink();
const provisionComputer = vi.hoisted(() => vi.fn());
const waitForRunComputerLease = vi.hoisted(() => vi.fn(async () => null));

vi.mock("../../computers/computer-lifecycle.js", async (importOriginal) => ({
  ...(await importOriginal<typeof ComputerLifecycleModule>()),
  acquireComputerExecutionLease: async () => null,
  waitForRunComputerLease,
  acquireDedicatedScreenLeaseFence: async () => null,
  provisionComputer,
}));

const COMPUTER: ComputerRef = { id: "sandbox-1", botId: "home-1", kind: "e2b", providerRef: "s-1" };
const REQUEST = "Crea un file e mostrami il contenuto";
const REPLY = "Non ho un computer qui. Ecco il contenuto che avrei scritto: ciao.";

/** The owner asks in chat; the model calls the given tools, then answers. */
async function runChatTurn(
  toolCalls: Array<{ name: string; args: Record<string, unknown> }>,
  computerKind: "none" | "e2b",
) {
  const run = {
    id: "run-1",
    botId: "bot-1",
    threadId: "thread-1",
    taskId: "task-1",
    spaceId: "space-1",
    userId: "user-1",
    status: "queued" as string,
    trigger: "user",
    sourceMessageId: "message-1",
    routineId: null,
    retryOfRunId: null,
    leaseOwner: null as string | null,
    leaseFence: 0,
    leaseExpiresAt: null as Date | null,
    wakeAt: null as Date | null,
  };
  const toolResults: unknown[] = [];
  const requests: AgentRunRequest[] = [];
  const runtimeRun = vi.fn(async function* (request: AgentRunRequest) {
    requests.push(request);
    for (const [index, call] of toolCalls.entries()) {
      // As the Pi runtime does, a thrown tool error goes back to the model as the tool's result.
      try {
        toolResults.push(await request.executeTool?.(call.name, call.args, `exec-${index}`));
      } catch (error) {
        toolResults.push({ thrown: error instanceof Error ? error.message : String(error) });
      }
    }
    yield { type: "text-delta" as const, text: REPLY };
    yield { type: "done" as const, text: REPLY };
  });
  const prisma = {
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
    $queryRaw: vi.fn(async () => []),
    space: { findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null) },
    spaceMember: { findUnique: vi.fn(async () => ({ id: "member-1" })) },
    run: {
      findUnique: vi.fn(async () => run),
      findUniqueOrThrow: vi.fn(async () => run),
      findFirst: vi.fn(async (args?: { where?: { status?: unknown } }) =>
        args?.where?.status === "queued"
          ? null
          : { bot: { notifyOnFinish: false }, thread: { groupId: null } },
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where?: { status?: unknown; leaseOwner?: unknown; leaseFence?: unknown };
          data: Record<string, unknown>;
        }) => {
          if (typeof where?.status === "string" && where.status !== run.status) return { count: 0 };
          if (typeof where?.leaseOwner === "string" && where.leaseOwner !== run.leaseOwner)
            return { count: 0 };
          if (typeof where?.leaseFence === "number" && where.leaseFence !== run.leaseFence)
            return { count: 0 };
          Object.assign(run, data);
          return { count: 1 };
        },
      ),
    },
    bot: {
      findUniqueOrThrow: vi.fn(async () => ({
        id: run.botId,
        userId: run.userId,
        name: "Koala Manager",
        title: "Koala Manager",
        description: "Test agent",
        modelProvider: null,
        modelId: null,
        thinkingLevel: null,
        computerId: "computer-1",
        computerSwitching: false,
        memoryScope: null,
        computer: { id: "computer-1", scope: "dedicated", kind: computerKind, homeKey: "home-1" },
      })),
      findUnique: vi.fn(async () => ({ name: "Koala Manager" })),
      findMany: vi.fn(async () => []),
    },
    attempt: {
      create: vi.fn(async () => ({ id: "attempt-1" })),
      findMany: vi.fn(async () => []),
      update: vi.fn(),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    thread: {
      findUniqueOrThrow: vi.fn(async () => ({
        id: run.threadId,
        groupId: null,
        historyCompactionSummary: null,
        historyCompactedUpToSeq: null,
        nextMessageSeq: 2,
      })),
    },
    message: {
      findMany: vi.fn(async () => [
        {
          id: "message-1",
          role: "user",
          runId: run.id,
          seq: 1,
          blocks: [{ kind: "text", text: REQUEST }],
          steeringMessages: [],
        },
      ]),
      findUnique: vi.fn(async () => ({
        id: "message-1",
        clientNonce: null,
        role: "user",
        blocks: [{ kind: "text", text: REQUEST }],
        threadId: run.threadId,
      })),
      findFirst: vi.fn(async () => null),
      count: vi.fn(async () => 0),
    },
    task: { findUniqueOrThrow: vi.fn(async () => ({ id: run.taskId, prompt: REQUEST })) },
    computer: {
      updateMany: vi.fn(async () => ({ count: 1 })),
      findFirst: vi.fn(async () => ({
        state: "stopped",
        restorePending: false,
        screenGeneration: 0,
      })),
    },
    deploymentSettings: {
      findUnique: vi.fn(async () => ({
        defaultModelProvider: "openrouter",
        defaultModelId: "deepseek/deepseek-v4-flash-0731",
      })),
    },
  };
  const sandbox = {
    describe: () => ({ id: computerKind, capabilities: { graphical: false } }),
    listFiles: vi.fn(async () => []),
    writeFile: vi.fn(async () => undefined),
    releaseScreen: vi.fn(async () => undefined),
    exportWorkspace: vi.fn(async function* () {
      yield* [];
    }),
  };
  const finalizeRun = vi.fn(async () => ({ continuationRunId: null }));
  const enqueue = vi.fn(async () => undefined);
  const executor = createRunExecutor({
    testCompanyScope: run,
    prisma: withEmptyModels(prisma),
    deploymentModelKey: "fake-deployment-key",
    runtime: { describe: () => ({ capabilities: { scripted: false } }), run: runtimeRun },
    sandbox,
    home: { commit: vi.fn(async () => "fixture-revision") },
    memory: { read: async () => ({ documents: [] }) },
    memoryProviders: { resolve: async () => null },
    artifacts: { get: vi.fn(async () => new Uint8Array()) },
    events: {
      append: vi.fn(async () => undefined),
      claimSteering: vi.fn(async () => []),
      finalizeRun,
      pauseRunForTakeover: vi.fn(async () => false),
    },
    jobs: { enqueue },
    notifications: { send: vi.fn(async () => undefined) },
    secrets: [],
  } as unknown as Parameters<typeof createRunExecutor>[0]);

  await executor.continueRun(run.id, "worker-1");
  return { run, requests, toolResults, finalizeRun, enqueue, sandbox };
}

beforeEach(() => {
  sink.events.length = 0;
  installLogger(createLogger({ service: "test", sinks: [sink] }));
  provisionComputer.mockReset();
  provisionComputer.mockResolvedValue(COMPUTER);
});

afterEach(() => {
  vi.clearAllMocks();
  installLogger(createLogger({ service: "test", level: "off", sinks: [] }));
});

describe("an agent in an installation without computers (Koala)", () => {
  it("is not offered the computer tools and is told it has no computer", async () => {
    const { requests, finalizeRun } = await runChatTurn([], "none");

    const offered = requests[0]?.tools.map((tool) => tool.name) ?? [];
    expect(offered.length).toBeGreaterThan(0);
    for (const name of KOALA_BOT_COMPUTER_TOOL_NAMES) expect(offered).not.toContain(name);
    expect(requests[0]?.instructions).toContain(KOALA_NO_COMPUTER_INSTRUCTION);
    expect(requests[0]?.instructions).not.toContain(COMPUTER_USE_INSTRUCTION);
    expect(finalizeRun).toHaveBeenCalledWith(expect.objectContaining({ outcome: "completed" }));
  });

  it("completes a turn that asks for a file, answering the computer tools with a clear error", async () => {
    const { run, toolResults, finalizeRun, enqueue } = await runChatTurn(
      [
        { name: "write_file", args: { path: "nota.txt", content: "ciao" } },
        { name: "shell", args: { command: "cat nota.txt" } },
      ],
      "none",
    );

    expect(toolResults).toEqual([
      { error: KOALA_NO_COMPUTER_TOOL_ERROR },
      { error: KOALA_NO_COMPUTER_TOOL_ERROR },
    ]);
    expect(provisionComputer).not.toHaveBeenCalled();
    expect(waitForRunComputerLease).not.toHaveBeenCalled();
    expect(finalizeRun).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ outcome: "completed" }),
    );
    expect(finalizeRun).not.toHaveBeenCalledWith(expect.objectContaining({ outcome: "failed" }));
    expect(enqueue).not.toHaveBeenCalledWith(expect.objectContaining({ name: "run.continue" }));
    expect(run.status).not.toBe("queued");
  });

  it("keeps the run going when a provider still answers that computers are unavailable", async () => {
    // The agent's computer looked usable, but starting it met the no-computer provider.
    provisionComputer.mockRejectedValue(new Error(NO_SANDBOX_MESSAGE));

    const { toolResults, finalizeRun, enqueue } = await runChatTurn(
      [
        { name: "list_files", args: { path: "" } },
        { name: "list_files", args: { path: "" } },
      ],
      "e2b",
    );

    expect(toolResults).toEqual([
      { thrown: KOALA_NO_COMPUTER_TOOL_ERROR },
      { thrown: KOALA_NO_COMPUTER_TOOL_ERROR },
    ]);
    // A failed start is kept: the second tool does not try again.
    expect(provisionComputer).toHaveBeenCalledOnce();
    expect(finalizeRun).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ outcome: "completed" }),
    );
    expect(enqueue).not.toHaveBeenCalledWith(expect.objectContaining({ name: "run.continue" }));
  });
});

/** Models the run reads but these tests do not care about behave as empty tables. */
function withEmptyModels<T extends object>(prisma: T): T {
  const empty = {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    count: async () => 0,
    updateMany: async () => ({ count: 0 }),
  };
  return new Proxy(prisma, {
    get: (target, key) => (key in target ? target[key as keyof T] : empty),
  });
}
