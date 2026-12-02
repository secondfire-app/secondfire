import type { AgentRunRequest } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { createRunExecutor } from "./koala-access-executor.test-support.js";
import { checkRoutineWatch } from "./koala-access-watch.test-support.js";
import { McpSession } from "./mcp/mcp-transport.js";
import { createConnectorRuntime, runRuntimeEnvFromProcess } from "./runs/assembly/run-runtime.js";
import { MEMORY_CONFIG, memoryPrisma, memoryServer } from "./space-memory-test-support.js";

vi.mock("./computers/computer-lifecycle.js", async (original) => ({
  ...(await original<object>()),
  acquireComputerExecutionLease: async () => null,
  acquireDedicatedScreenLeaseFence: async (_prisma: unknown, input: object) => ({
    ...input,
    fence: 7,
  }),
  provisionComputer: async () => ({ id: "computer-a", kind: "desktop" }),
}));

/** Persistence fake; the executor, connector registry, MCP transport and approval gate stay real. */
function fixture(
  options: {
    trigger?: string;
    groupId?: string;
    userId?: string;
    ruleUserId?: string;
    ruleTool?: string;
    rule?: "always_allow" | "deny";
    unavailable?: boolean;
  } = {},
) {
  const fake = memoryServer();
  fake.state.failure = options.unavailable ?? false;
  const run = {
    id: "run-a",
    botId: "bot-a",
    threadId: "thread-a",
    taskId: "task-a",
    spaceId: "space-a",
    userId: options.userId ?? "new-member",
    status: "queued",
    trigger: options.trigger ?? "user",
    sourceMessageId: options.trigger === "bot_message" ? "local-bot-source" : null,
    leaseFence: 0,
  };
  const effects: Array<Record<string, unknown>> = [];
  const empty = () => ({
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
  });
  const prisma = {
    ...memoryPrisma(),
    space: empty(),
    spaceMember: { findUnique: async () => ({ id: "member" }) },
    user: empty(),
    run: {
      ...empty(),
      findUnique: async () => run,
      findUniqueOrThrow: async () => run,
      updateMany: async ({ data }: { data: object }) => {
        Object.assign(run, data);
        return { count: 1 };
      },
    },
    bot: {
      ...empty(),
      count: async () => 1,
      findUnique: async () => ({ fleetManagement: false }),
      findUniqueOrThrow: async () => ({
        id: run.botId,
        userId: "owner",
        name: "Invented agent",
        description: "",
        instructions: "",
        instructionHistory: [],
        color: "#8B5CF6",
        notifyOnFinish: false,
        modelProvider: null,
        modelId: null,
        thinkingLevel: null,
        autoSpeak: false,
        disabledBuiltinTools: [],
        fleetManagement: false,
        computerId: "computer-a",
        computer: { id: "computer-a", scope: "dedicated" },
      }),
    },
    thread: {
      findUniqueOrThrow: async () => ({ id: run.threadId, groupId: options.groupId ?? null }),
      update: async () => ({ nextMessageSeq: 2, nextEventSeq: 2 }),
    },
    attempt: {
      ...empty(),
      create: async () => ({ id: "attempt-a" }),
      count: async () => 1,
      update: async () => {},
      updateMany: async () => ({ count: 1 }),
    },
    task: { findUniqueOrThrow: async () => ({ id: run.taskId, prompt: "Save invented memory" }) },
    message: {
      ...empty(),
      findUnique: async () => ({
        id: "local-bot-source",
        blocks: [
          {
            kind: "bot_message_received",
            fromBotId: "local-peer",
            fromBotName: "Invented peer",
            text: "Invented",
            hop: 1,
          },
        ],
      }),
      create: async ({ data }: { data: object }) => ({
        id: "message",
        createdAt: new Date(),
        ...data,
      }),
    },
    event: { create: async ({ data }: { data: object }) => ({ id: "event", ...data }) },
    connection: empty(),
    userModelPreference: empty(),
    userModelCredential: empty(),
    userModelRoleChoice: empty(),
    secret: empty(),
    modelCreditEntry: empty(),
    deploymentSettings: {
      findUnique: async () => ({
        defaultModelProvider: "openrouter",
        defaultModelId: "fake-model",
      }),
    },
    usageRecord: { createMany: async () => ({ count: 1 }) },
    taughtSkill: empty(),
    computerExecutionLease: empty(),
    computer: { ...empty(), updateMany: async () => ({ count: 0 }) },
    chatGroup: empty(),
    botSection: empty(),
    vaultCredential: empty(),
    agentSkill: empty(),
    scratchpadItem: { ...empty(), count: async () => 0 },
    routine: empty(),
    steeringMessage: empty(),
    spaceSettingOverride: empty(),
    actionApprovalRule: empty(),
    userActionApprovalRule: {
      findMany: async ({ where }: { where: { userId: string } }) =>
        options.rule && where.userId === (options.ruleUserId ?? run.userId)
          ? [
              {
                effect: options.rule,
                matchKind: "tool",
                matchValue: options.ruleTool ?? "mcp__memoria-koala__write",
              },
            ]
          : [],
    },
    actionAutoReviewPreference: empty(),
    userActionAutoReviewPreference: {
      findUnique: async () => ({ enabled: false, skipApprovals: false }),
    },
    externalEffect: {
      findMany: async ({
        where,
      }: {
        where: { status?: string | { in: string[] }; kind?: string };
      }) =>
        effects.filter(
          (e) =>
            (where.status === undefined ||
              (typeof where.status === "string"
                ? e.status === where.status
                : where.status.in.includes(String(e.status)))) &&
            (where.kind === undefined || e.kind === where.kind),
        ),
      findFirst: async () => null,
      findUnique: async ({ where }: { where: { id?: string; idempotencyKey?: string } }) =>
        effects.find((e) =>
          where.id ? e.id === where.id : e.idempotencyKey === where.idempotencyKey,
        ) ?? null,
      create: async ({ data }: { data: object }) => {
        const row = { id: `effect-${effects.length}`, ...data };
        effects.push(row);
        return { ...row };
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; status: string };
        data: object;
      }) => {
        const row = effects.find((e) => e.id === where.id && e.status === where.status);
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
      update: async () => {},
      deleteMany: async () => ({ count: 0 }),
      upsert: async () => {},
    },
    $executeRaw: async () => 0,
    $queryRaw: async () => [],
    $transaction: async (work: (tx: unknown) => unknown) => work(prisma),
  };
  const events = {
    append: async () => {},
    notify: async () => {},
    pauseRunForInput: async () => {
      run.status = "waiting_input";
      return { continuationRunId: null };
    },
    finalizeRun: async (input: { outcome: string; error?: string }) => {
      run.status = input.outcome;
      if (input.error) throw new Error(input.error);
      return { continuationRunId: null };
    },
  };
  const connectors = createConnectorRuntime(
    runRuntimeEnvFromProcess({
      NODE_ENV: "test",
      KOALA_MEMORY_SPACE_ID: MEMORY_CONFIG.spaceId,
      KOALA_SPACE_MEMORY_MCP_URL: MEMORY_CONFIG.url,
    }),
    { prisma, secrets: {}, events } as never,
    { network: fake.network },
  );
  let offered: string[] = [];
  const results: unknown[] = [];
  const executor = createRunExecutor({
    testCompanyScope: run,
    prisma,
    connector: connectors.stack.connector,
    deploymentModelKey: "invented-key",
    runtime: {
      describe: () => ({ capabilities: { scripted: false } }),
      run: async function* (request: AgentRunRequest) {
        offered = request.tools.map((tool) => tool.name);
        if (offered.includes("mcp__memoria-koala__write"))
          results.push(await request.executeTool!("mcp__memoria-koala__write", {}, "call-a"));
        yield { type: "done", text: "Invented reply" };
      },
    },
    sandbox: { describe: () => ({ capabilities: { graphical: false } }) },
    memory: { read: async () => ({ documents: [] }) },
    memoryProviders: { resolve: async () => null },
    events,
    jobs: { enqueue: async () => {} },
    secrets: [],
    secretStore: {},
  } as never);
  return {
    ...fake,
    run,
    prisma,
    effects,
    results,
    connectors,
    offered: () => offered,
    execute: () => executor.continueRun(run.id, "worker-test"),
    close: async () => {
      await connectors.mcp.close();
      await connectors.spaceMemory?.close();
    },
  };
}

describe("space memory in the real run pipeline", () => {
  it.each([
    { trigger: "user" },
    { trigger: "user", groupId: "group-a" },
    { trigger: "routine" },
    { trigger: "bot_message" },
    { trigger: "webhook" },
    { trigger: "messaging" },
  ])("uses shared memory and the existing personal allow rule (%j)", async (options) => {
    const f = fixture({ ...options, rule: "always_allow" });
    try {
      await f.execute();
      expect(f.offered()).toContain("mcp__memoria-koala__write");
      if (options.trigger === "webhook") {
        expect(f.state.calls).toBe(0);
        expect(f.run.status).toBe("waiting_input");
      } else {
        expect(f.state.calls).toBe(1);
        expect(f.run.status).not.toBe("waiting_input");
      }
    } finally {
      await f.close();
    }
  });
  it("asks a new user before writing memory", async () => {
    const f = fixture();
    try {
      await f.execute();
      expect(f.offered()).toContain("mcp__memoria-koala__write");
      expect(f.run.status).toBe("waiting_input");
      expect(f.state.calls).toBe(0);
    } finally {
      await f.close();
    }
  });
  it("does not borrow another member's always-allow rule", async () => {
    const f = fixture({ rule: "always_allow", ruleUserId: "owner", userId: "new-member" });
    try {
      await f.execute();
      expect(f.offered()).toContain("mcp__memoria-koala__write");
      expect(f.run.status).toBe("waiting_input");
      expect(f.state.calls).toBe(0);
    } finally {
      await f.close();
    }
  });
  it("respects an explicit deny rule", async () => {
    const f = fixture({ rule: "deny" });
    try {
      await f.execute();
      expect(f.offered()).toContain("mcp__memoria-koala__write");
      expect(f.state.calls).toBe(0);
      expect(JSON.stringify(f.results)).toContain("blocked in this space");
    } finally {
      await f.close();
    }
  });
  it("finishes a run when memory is unavailable", async () => {
    const f = fixture({ unavailable: true });
    try {
      await f.execute();
      expect(f.offered()).not.toContain("mcp__memoria-koala__write");
      expect(f.run.status).toBe("completed");
    } finally {
      await f.close();
    }
  });
  it("applies personal deny rules to scheduled memory checks", async () => {
    const f = fixture({ rule: "deny", ruleTool: "mcp__memoria-koala__search" });
    try {
      await expect(
        checkRoutineWatch({ prisma: f.prisma, connector: f.connectors.stack.connector } as never, {
          id: "routine-a",
          spaceId: "space-a",
          userId: "new-member",
          botId: "bot-a",
          watch: { kind: "tool", tool: "mcp__memoria-koala__search", everyMinutes: 5 },
          watchState: null,
        }),
      ).rejects.toThrow();
      expect(f.state.calls).toBe(0);
    } finally {
      await f.close();
    }
  });
  it("lets a scheduled watch read shared memory", async () => {
    const f = fixture();
    try {
      const outcome = await checkRoutineWatch(
        { prisma: f.prisma, connector: f.connectors.stack.connector } as never,
        {
          id: "routine-a",
          spaceId: "space-a",
          userId: "new-member",
          botId: "bot-a",
          watch: { kind: "tool", tool: "mcp__memoria-koala__search", everyMinutes: 5 },
          watchState: null,
        },
      );
      expect(outcome.state.outcome).toBe("baseline");
      expect(outcome.state.fingerprint).toBeTruthy();
      expect(f.messages).toContainEqual(
        expect.objectContaining({
          method: "tools/call",
          params: expect.objectContaining({ name: "search" }),
        }),
      );
      expect(f.state.calls).toBe(1);
    } finally {
      await f.close();
    }
  });
});

it("executes a newly approved memory request exactly once after resuming", async () => {
  const f = fixture();
  try {
    await f.execute();
    expect(f.run.status).toBe("waiting_input");
    expect(f.state.calls).toBe(0);
    expect(f.effects).toHaveLength(1);
    f.effects[0]!.status = "approved";
    f.run.status = "queued";
    await f.connectors.spaceMemory!.close();
    await f.execute();
    expect(f.state.calls).toBe(1);
    expect(f.run.status).toBe("completed");
    expect(f.effects).toHaveLength(1);
  } finally {
    await f.close();
  }
});
it.each([undefined, "deny"] as const)(
  "closes scheduled-check sessions at the end, including refusal (%s)",
  async (rule) => {
    const sessions = new Set<McpSession>();
    const original = McpSession.prototype.connectRemote;
    const spy = vi.spyOn(McpSession.prototype, "connectRemote").mockImplementation(function (
      this: McpSession,
      ...args
    ) {
      sessions.add(this);
      return original.apply(this, args);
    });
    const f = fixture({ rule, ruleTool: "mcp__memoria-koala__search" });
    try {
      const check = checkRoutineWatch(
        { prisma: f.prisma, connector: f.connectors.stack.connector } as never,
        {
          id: "routine-a",
          spaceId: "space-a",
          userId: "new-member",
          botId: "bot-a",
          watch: { kind: "tool", tool: "mcp__memoria-koala__search", everyMinutes: 5 },
          watchState: null,
        },
      );
      if (rule) await expect(check).rejects.toThrow();
      else await check;
      expect(sessions.size).toBeGreaterThan(0);
      expect([...sessions].some((session) => session.open)).toBe(false);
    } finally {
      spy.mockRestore();
      await f.close();
    }
  },
);
