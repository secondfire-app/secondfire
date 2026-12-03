import type { PrismaClient } from "@rakazo/db";
import { afterEach, expect, it, vi } from "vitest";
import { createRunExecutor } from "./koala-access-executor.test-support.js";
import type * as ChatModelModule from "./koala-chat-model.js";

const probe = vi.hoisted(() => ({ resolve: vi.fn(), start: vi.fn() }));
vi.mock("./koala-chat-model.js", async (original) => ({
  ...(await original<typeof ChatModelModule>()),
  resolveChatModelPreference: probe.resolve,
}));
vi.mock("./runs/turn/run-model-start.js", async (original) => ({
  ...(await original<typeof import("./runs/turn/run-model-start.js")>()),
  startRunModel: probe.start,
}));
vi.mock("./models/model-roles.js", async (original) => ({
  ...(await original<typeof import("./models/model-roles.js")>()),
  resolveMemberMainModel: async () => null,
}));
vi.mock("./computers/computer-lifecycle.js", async (original) => ({
  ...(await original<typeof import("./computers/computer-lifecycle.js")>()),
  acquireComputerExecutionLease: async () => null,
  releaseComputerExecutionLease: async () => undefined,
}));
afterEach(() => vi.clearAllMocks());

it.each([
  { groupId: null, role: "user", trigger: "follow_up", fromUser: true },
  { groupId: "group-a", role: "assistant", trigger: "follow_up", fromUser: false },
  { groupId: null, role: "assistant", trigger: "bot_message", fromUser: false },
])(
  "wires group, source author and exact credential into the real executor: $groupId/$role/$trigger",
  async (scenario) => {
    const run = {
      id: "run-a",
      botId: "agent-a",
      threadId: "thread-a",
      taskId: "task-a",
      userId: "person-a",
      spaceId: "space-a",
      sourceMessageId: "message-a",
      status: "queued",
      leaseFence: 0,
      trigger: scenario.trigger,
    };
    // Only setup rows matter here: stop at credential resolution, before any runtime or provider.
    const empty = () => ({
      findMany: vi.fn(async () => []),
      findFirst: vi.fn(async () => null),
      findUnique: vi.fn(async () => null),
      findUniqueOrThrow: vi.fn(async () => ({})),
      updateMany: vi.fn(async () => ({ count: 1 })),
      update: vi.fn(async () => ({})),
      count: vi.fn(async () => 0),
      create: vi.fn(async () => ({ id: "attempt-a" })),
    });
    const tables: Record<string, ReturnType<typeof empty>> = {};
    const prisma = new Proxy({} as PrismaClient, {
      get(target, key, receiver) {
        if (Reflect.has(target, key)) return Reflect.get(target, key, receiver);
        if (key === "$transaction") return async (fn: (tx: PrismaClient) => unknown) => fn(prisma);
        if (key === "$queryRaw") return async () => [];
        if (key === "$executeRaw") return async () => 0;
        tables[String(key)] ??= empty();
        return tables[String(key)];
      },
    });
    vi.mocked(prisma.run.findUnique).mockResolvedValue(run as never);
    vi.mocked(prisma.run.findUniqueOrThrow).mockResolvedValue({
      ...run,
      status: "leased",
    } as never);
    vi.mocked(prisma.bot.findUniqueOrThrow).mockResolvedValue({
      id: run.botId,
      userId: run.userId,
      name: "Invented",
      computerId: "computer-a",
      computer: { scope: "team", kind: "none" },
      modelProvider: null,
      modelId: null,
      thinkingLevel: null,
    } as never);
    vi.mocked(prisma.task.findUniqueOrThrow).mockResolvedValue({
      id: run.taskId,
      prompt: "Invented question",
    } as never);
    vi.mocked(prisma.spaceMember.findUnique).mockResolvedValue({ id: "member-a" } as never);
    vi.mocked(prisma.thread.findUniqueOrThrow).mockResolvedValue({
      id: run.threadId,
      groupId: scenario.groupId,
      nextMessageSeq: 2,
      space: { _count: { memberships: 1 } },
    } as never);
    vi.mocked(prisma.message.findMany).mockResolvedValue([
      {
        id: run.sourceMessageId,
        role: scenario.role,
        seq: 1,
        blocks: [],
        steeringMessages: [],
        createdAt: new Date(0),
      },
    ] as never);
    // This deliberately differs from history: selection must reuse the already-loaded author.
    vi.mocked(prisma.message.findUnique).mockResolvedValue({
      role: "assistant",
      blocks: [],
    } as never);
    probe.resolve.mockResolvedValue({
      modelProvider: "openrouter",
      modelId: "chosen",
      thinkingLevel: "high",
      credentialId: "organization:company-a",
    });
    probe.start.mockRejectedValue(new Error("stop after model wiring"));
    const finalizeRun = vi.fn(async () => {});
    const executor = createRunExecutor({
      prisma,
      secrets: [],
      billingEnabled: false,
      runtime: { describe: () => ({ capabilities: { scripted: false } }) },
      secretStore: { load: async () => "invented" },
      memory: { read: async () => ({ documents: [] }) },
      memoryProviders: { resolve: async () => null },
      jobs: { enqueue: async () => {} },
      events: { finalizeRun, append: async () => {}, notify: async () => {} },
    } as never);
    const outcome = await executor
      .continueRun(run.id, "worker-a")
      .catch((error: unknown) =>
        error instanceof Error ? String(error.cause ?? error) : String(error),
      );
    expect(probe.resolve).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        groupId: scenario.groupId,
        fromUser: scenario.fromUser,
        run: expect.objectContaining({ userId: run.userId }),
      }),
    );
    expect(
      probe.start,
      JSON.stringify({ outcome, finalized: finalizeRun.mock.calls }),
    ).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: run.userId, spaceId: run.spaceId }),
      expect.objectContaining({
        provider: "openrouter",
        id: "chosen",
        connectionId: "organization:company-a",
        thinkingLevel: "high",
      }),
      undefined,
      expect.anything(),
      expect.any(Function),
    );
  },
);
