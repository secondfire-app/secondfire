import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakePrisma } from "./executor.test-support.js";

const provisionComputer = vi.hoisted(() => vi.fn());

vi.mock("../../computers/computer-lifecycle.js", async (importOriginal) =>
  (await import("./executor.test-support.js")).fakeComputerLifecycle(importOriginal, {
    provisionComputer,
  }),
);

const REQUEST_CAP = 40;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

beforeEach(() => {
  provisionComputer.mockReset();
  provisionComputer.mockResolvedValue({
    id: "sandbox-1",
    botId: "home-1",
    kind: "e2b",
    providerRef: "sandbox-1",
  });
});

type Answer = { text?: string; calls?: Array<{ name: string; args: object }> };

type SeedItem = { status: string; notes: string; title?: string };

/**
 * One real executor turn against a fake model. An answer without tool calls ends the turn
 * unless open work asks for another step.
 */
async function runLoop(
  answer: (request: number) => Answer,
  { trigger = "user", items = [] as SeedItem[] } = {},
) {
  vi.stubEnv("RAKAZO_LOCAL_MODELS", "example-model");
  vi.stubEnv("RAKAZO_LOCAL_VISION_MODELS", "example-model");
  vi.stubEnv("RAKAZO_LOCAL_CONTEXT_WINDOW", "120000");
  const requests: Array<{ messages: Array<Record<string, unknown>> }> = [];
  const server = createServer((request, response) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      requests.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      const n = requests.length;
      const chunk = (delta: object, finish: string | null = null) =>
        `data: ${JSON.stringify({ id: `fixture-${n}`, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      const { text, calls = [] } = n > REQUEST_CAP ? { text: "Cap reached" } : answer(n);
      response.writeHead(200, { "content-type": "text/event-stream" });
      if (calls.length === 0) {
        response.end(
          `${chunk({ role: "assistant", content: text ?? "Done." }, "stop")}data: [DONE]\n\n`,
        );
        return;
      }
      response.end(
        (text ? chunk({ role: "assistant", content: text }) : "") +
          chunk({
            role: "assistant",
            tool_calls: calls.map((call, index) => ({
              index,
              id: `call-${n}-${index}`,
              type: "function",
              function: { name: call.name, arguments: JSON.stringify(call.args) },
            })),
          }) +
          chunk({}, "tool_calls") +
          "data: [DONE]\n\n",
      );
    })().catch(() => response.destroy());
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Fixture endpoint unavailable");
  vi.stubEnv("RAKAZO_LOCAL_MODELS_URL", `http://127.0.0.1:${address.port}/v1`);
  vi.resetModules();
  const { PiAgentRuntime } = await import("../../runtime/pi/pi-runtime.js");
  const { createRunExecutor } = await import("./executor.js");

  const run = {
    id: "run-1",
    botId: "bot-1",
    threadId: "thread-1",
    taskId: "task-1",
    spaceId: "space-1",
    userId: "user-1",
    status: "queued" as string,
    trigger,
    sourceMessageId: "message-1",
    routineId: null,
    retryOfRunId: null,
    leaseOwner: null as string | null,
    leaseFence: 0,
    leaseExpiresAt: null as Date | null,
    wakeAt: null as Date | null,
  };
  type Effect = { id: string; status: string; idempotencyKey?: string } & Record<string, unknown>;
  const effects: Effect[] = [];
  const externalEffect = {
    findMany: async ({ where = {} }: { where?: Record<string, unknown> } = {}) =>
      effects.filter((e) =>
        ["id", "runId", "status", "kind"].every((key) => !where[key] || e[key] === where[key]),
      ),
    findFirst: async () => null,
    findUnique: async ({ where }: { where: { id?: string; idempotencyKey?: string } }) =>
      effects.find((e) =>
        where.id ? e.id === where.id : e.idempotencyKey === where.idempotencyKey,
      ) ?? null,
    create: async ({ data }: { data: Record<string, unknown> }) => {
      const effect = { ...data, id: `effect-${effects.length + 1}` } as Effect;
      effects.push(effect);
      return { ...effect };
    },
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) =>
      Object.assign(effects.find((e) => e.id === where.id) ?? {}, data),
    updateMany: async ({
      where,
      data,
    }: {
      where: { id: string; status?: string };
      data: Record<string, unknown>;
    }) => {
      const effect = effects.find(
        (e) => e.id === where.id && (!where.status || e.status === where.status),
      );
      if (effect) Object.assign(effect, data);
      return { count: effect ? 1 : 0 };
    },
  };
  let answeredMessageIds = ["steer-1"];
  const now = new Date("2026-12-16T12:00:00Z");
  const prisma = {
    userActionAutoReviewPreference: { findUnique: vi.fn(async () => ({ enabled: false })) },
    externalEffect,
    steeringMessage: {
      findMany: vi.fn(async () => answeredMessageIds.map((messageId) => ({ messageId }))),
    },
    spaceMember: { findUnique: async () => ({ id: "member-1" }) },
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
        name: "Assistant",
        title: "Assistant",
        description: "Test assistant",
        modelProvider: "local",
        modelId: "example-model",
        thinkingLevel: null,
        computerId: "computer-1",
        computerSwitching: false,
        memoryScope: null,
        computer: { id: "computer-1", scope: "dedicated", kind: "e2b", homeKey: "home-1" },
      })),
      findUnique: vi.fn(async () => ({ name: "Assistant" })),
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
        botId: run.botId,
        groupId: null,
        historyCompactionSummary: null,
        historyCompactedUpToSeq: null,
        nextMessageSeq: 2,
      })),
      update: vi.fn(async () => ({})),
    },
    message: {
      findMany: vi.fn(async () => [
        {
          id: "message-1",
          role: "user",
          runId: run.id,
          seq: 1,
          blocks: [{ kind: "text", text: "Finish the invoice" }],
          steeringMessages: [],
        },
      ]),
      findUnique: vi.fn(async () => ({
        clientNonce: null,
        role: "user",
        blocks: [{ kind: "text", text: "Finish the invoice" }],
        threadId: run.threadId,
      })),
      findFirst: vi.fn(async () => null),
      count: vi.fn(async () => 0),
    },
    task: {
      findUniqueOrThrow: vi.fn(async () => ({ id: run.taskId, prompt: "Finish the invoice" })),
    },
    computer: {
      updateMany: vi.fn(async () => ({ count: 1 })),
      findUnique: vi.fn(async () => null),
      findFirst: vi.fn(async () => ({
        state: "running",
        restorePending: false,
        screenGeneration: 0,
      })),
    },
    scratchpadItem: {
      findMany: async () =>
        items.map((item, index) => ({
          id: `pad-${index + 1}`,
          spaceId: run.spaceId,
          botId: run.botId,
          userId: run.userId,
          title: item.title ?? "Open work",
          status: item.status,
          notes: item.notes,
          memberUserId: null,
          createdAt: now,
          updatedAt: now,
        })),
      count: async () => 0,
    },
    deploymentSettings: {
      findUnique: vi.fn(async () => ({
        defaultModelProvider: "local",
        defaultModelId: "example-model",
      })),
    },
  };
  const proxied = fakePrisma(prisma);
  const sandbox = {
    describe: () => ({ id: "e2b", capabilities: { graphical: true } }),
    act: vi.fn(async () => ({ completed: 0 })),
    listFiles: vi.fn(async () => []),
    writeFile: vi.fn(async () => undefined),
    releaseScreen: vi.fn(async () => undefined),
    exportWorkspace: vi.fn(async function* () {
      yield* [];
    }),
  };
  const finalizeRun = vi.fn(async () => {
    answeredMessageIds = [];
    return { continuationRunId: null };
  });
  const executor = createRunExecutor({
    prisma: proxied,
    deploymentModelKey: "fake-deployment-key",
    runtime: new PiAgentRuntime(),
    sandbox,
    home: { commit: vi.fn(() => delay(200, "fixture-revision")) },
    memory: { read: async () => ({ documents: [] }) },
    memoryProviders: { resolve: async () => null },
    artifacts: { get: vi.fn(async () => new Uint8Array()) },
    events: {
      append: vi.fn(async () => undefined),
      claimSteering: vi.fn(async () => []),
      notify: vi.fn(async () => undefined),
      finalizeRun,
      pauseRunForTakeover: vi.fn(async () => false),
    },
    jobs: { enqueue: vi.fn(async () => undefined) },
    notifications: { send: vi.fn(async () => undefined) },
    secrets: [],
    shutdownSignal: AbortSignal.timeout(20_000),
  } as unknown as Parameters<typeof createRunExecutor>[0]);

  try {
    await executor.continueRun(run.id, "worker-1");
  } finally {
    server.close();
    server.closeAllConnections();
    await once(server, "close");
  }
  return { requests };
}

function messageText(request: { messages: Array<Record<string, unknown>> }): string {
  return JSON.stringify(request.messages);
}

describe("open work continues through a real turn", () => {
  it("follows a promise once, then stops when the next reply is done", async () => {
    const { requests } = await runLoop((n) =>
      n === 1
        ? { text: "Ora procedo da solo, ci vorranno alcuni minuti." }
        : { text: "Done." },
    );
    expect(requests).toHaveLength(2);
    expect(messageText(requests[1]!)).toContain("The work is still open");
  }, 30_000);

  it("stops after three restarts of the same promise", async () => {
    const { requests } = await runLoop(() => ({ text: "Ora procedo da solo." }));
    expect(requests).toHaveLength(4);
  }, 30_000);

  it("keeps a marked scratchpad item going until the cap", async () => {
    const { requests } = await runLoop(() => ({ text: "Done." }), {
      items: [{ status: "open", notes: "work-continuity: phase=in_progress\nFattura" }],
    });
    expect(requests).toHaveLength(4);
    expect(messageText(requests[1]!)).toContain("The work is still open");
  }, 30_000);

  it("does not follow a promise from a routine", async () => {
    const { requests } = await runLoop(() => ({ text: "Ora procedo da solo." }), {
      trigger: "routine",
    });
    expect(requests).toHaveLength(1);
  }, 30_000);

  it("resumes after a saved correction, then stops on a bare done", async () => {
    const { requests } = await runLoop((n) => {
      if (n === 1) return { calls: [{ name: "remember", args: { text: "faster" } }] };
      if (n === 2) return { text: "Fatto. Sarò più veloce." };
      return { text: "Done." };
    });
    expect(requests).toHaveLength(3);
    expect(messageText(requests[2]!)).toContain("The work is still open");
  }, 30_000);
});
