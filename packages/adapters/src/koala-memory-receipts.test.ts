import type { ConnectorEvent } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { createLogger, createTestSink, getLogger, installLogger } from "@rakazo/logging";
import { afterEach, expect, it, vi } from "vitest";
import { createConnectorRuntime, runRuntimeEnvFromProcess } from "./runs/assembly/run-runtime.js";
import { SpaceMemoryConnector } from "./space-memory-connector.js";
import {
  MEMORY_CONFIG,
  memoryContext,
  memoryPrisma,
  memoryServer,
} from "./space-memory-test-support.js";

const opened: SpaceMemoryConnector[] = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((p) => p.close()));
});
function fixture(toolName = "write", readOnlyHint?: boolean) {
  const fake = memoryServer();
  const faults = { transport: false };
  const saved: Record<string, unknown>[] = [];
  const run = {
    id: "run-a",
    spaceId: "space-a",
    userId: "user-a",
    botId: "bot-a",
    threadId: "chat-a",
    trigger: "user",
    sourceMessageId: "message-a",
    sourceMessage: { id: "message-a", threadId: "chat-a", authorUserId: "user-a", role: "user" },
    routine: null as { name: string } | null,
    bot: { id: "bot-a", name: "Invented Agent" },
  };
  const users = new Map([
    ["user-a", "Invented Person"],
    ["user-b", "Invented Sender"],
  ]);
  const lookup = vi.fn(async () => {
    expect(fake.state.calls).toBeGreaterThan(0);
    return run;
  });
  const persist = vi.fn(async ({ data }: { data: Record<string, unknown>[] }) => {
    saved.push(...data);
    return { count: data.length };
  });
  const prisma = {
    ...memoryPrisma(),
    run: { findFirst: lookup },
    bot: {
      findFirst: async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        name: where.id === "bot-a" ? "Invented Agent" : "Invented Helper",
      }),
    },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        users.has(where.id) ? { id: where.id, name: users.get(where.id) } : null,
    },
    memoryReceipt: { createMany: persist },
  } as unknown as PrismaClient;
  const provider = new SpaceMemoryConnector(MEMORY_CONFIG, prisma, {
    network: {
      ...fake.network,
      fetch: async (input, init) => {
        const request = new Request(input, init);
        if (
          faults.transport &&
          request.method === "POST" &&
          (await request.clone().json()).method === "tools/call"
        )
          throw new Error("Invented transport failure");
        const response = await fake.network.fetch(request);
        if (response.status !== 200) return response;
        const body = await response.clone().json();
        if (body.result?.tools)
          body.result.tools = [
            {
              name: toolName,
              inputSchema: { type: "object" },
              ...(readOnlyHint === undefined ? {} : { annotations: { readOnlyHint } }),
            },
          ];
        return Response.json(body);
      },
    },
  });
  opened.push(provider);
  async function execute(
    args: Record<string, unknown> = { document: { path: "notes/fact" } },
    context = memoryContext(),
  ) {
    const [tool] = await provider.discoverTools(context);
    const events: ConnectorEvent[] = [];
    for await (const event of provider.execute(
      { tool: tool!.name, route: tool!.route, args, executionId: "call-a" },
      context,
    ))
      events.push(event);
    await new Promise<void>((resolve) => setImmediate(resolve));
    return events;
  }
  return { ...fake, faults, saved, run, users, lookup, persist, execute };
}

it.each([
  ["write", { document: { path: "notes/fact", content: "Invented" } }],
  ["edit", { document: { path: "/notes/fact.md", find: "a", replace: "b" } }],
  ["move", { from: "notes/fact", to: "notes/fact.md" }],
  ["delete", { document: "notes/fact" }],
  ["restore_version", { document: "notes/fact", version: "invented-version" }],
] as const)(
  "records successful %s with real arguments and service-owned identities",
  async (tool, args) => {
    const f = fixture(tool);
    expect(await f.execute({ ...args, userId: "forged", botId: "forged" })).toMatchObject([
      { type: "result", data: { content: [{ text: "invented memory" }] } },
    ]);
    expect(f.saved).toEqual([
      expect.objectContaining({
        spaceId: "space-a",
        path: "notes/fact.md",
        botId: "bot-a",
        botName: "Invented Agent",
        userId: "user-a",
        userName: "Invented Person",
        sourceAuthorUserId: null,
        sourceAuthorName: null,
        runId: "run-a",
        sourceMessageId: "message-a",
        sourceThreadId: "chat-a",
        toolName: tool,
        originType: "user",
        startedByPerson: true,
      }),
    ]);
  },
);
it("records the distinct author in a group", async () => {
  const f = fixture();
  f.run.sourceMessage.authorUserId = "user-b";
  await f.execute();
  expect(f.saved[0]).toMatchObject({
    userId: "user-a",
    userName: "Invented Person",
    sourceAuthorUserId: "user-b",
    sourceAuthorName: "Invented Sender",
  });
});
it.each([
  ["skill", "user", true],
  ["skill", "bot", false],
  ["reaction", "user", true],
] as const)(
  "records the human initiator for %s from %s",
  async (trigger, role, startedByPerson) => {
    const f = fixture();
    f.run.trigger = trigger;
    f.run.sourceMessage.role = role;
    await f.execute();
    expect(f.saved[0]).toMatchObject({ startedByPerson });
  },
);
it.each(["routine", "webhook", "messaging"])(
  "records %s as automated even with its real owner account",
  async (trigger) => {
    const f = fixture();
    f.run.trigger = trigger;
    if (trigger === "routine") f.run.routine = { name: "Invented scheduled task" };
    await f.execute();
    expect(f.saved[0]).toMatchObject({
      userId: "user-a",
      userName: "Invented Person",
      originType: trigger,
      startedByPerson: false,
      routineName: trigger === "routine" ? "Invented scheduled task" : null,
    });
  },
);
it.each([
  ["user", "user", true],
  ["call_end", "user", true],
  ["follow_up", "user", true],
  ["follow_up", "assistant", false],
  ["bot_message", "user", false],
  ["unknown", "user", false],
] as const)("attributes %s / %s only to a real human start", async (trigger, role, expected) => {
  const f = fixture();
  f.run.trigger = trigger;
  f.run.sourceMessage.role = role;
  await f.execute();
  expect(f.saved[0]).toMatchObject({ startedByPerson: expected });
});
it("attributes a helper call to the calling agent, even when the run belongs to another agent", async () => {
  const f = fixture();
  await f.execute({ document: "notes/fact" }, memoryContext({ botId: "helper" }));
  expect(f.saved[0]).toMatchObject({ runId: "run-a", botId: "helper", botName: "Invented Helper" });
});
it.each([
  "exec",
  "search",
  "audit",
  "palette",
  "config",
  "share_link",
  "links",
  "history",
  "skills",
  "checkpoint",
  "install",
  "import",
  "lint",
  "preview_url",
])("ignores non-allowed %s even without readOnlyHint", async (tool) => {
  const f = fixture(tool);
  await f.execute({ document: "notes/fact", command: "cat notes/fact.md" });
  expect(f.saved).toEqual([]);
  expect(f.lookup).not.toHaveBeenCalled();
});
it.each([undefined, false, true])(
  "uses the write allowlist regardless of readOnlyHint=%s",
  async (hint) => {
    const f = fixture("write", hint);
    await f.execute();
    expect(f.saved).toHaveLength(1);
  },
);
it.each(["folder", "template", "skill", "asset"])(
  "ignores a write of %s without documents",
  async (kind) => {
    const f = fixture();
    await f.execute({ [kind]: { path: "notes/fact" } });
    expect(f.saved).toEqual([]);
    expect(f.lookup).not.toHaveBeenCalled();
  },
);
it("does no receipt lookup for a read-only call", async () => {
  const f = fixture("search", true);
  await f.execute();
  expect(f.saved).toEqual([]);
  expect(f.lookup).not.toHaveBeenCalled();
});
it.each(["failure", "rpcError", "toolError"] as const)(
  "does not record a failed call (%s)",
  async (kind) => {
    const f = fixture();
    // Discovery succeeds; only the actual call fails.
    f.lookup.mockImplementation(async () => {
      throw new Error("Receipt lookup must not run");
    });
    if (kind === "failure") f.faults.transport = true;
    else f.state[kind] = true;
    await f.execute();
    expect(f.saved).toEqual([]);
    expect(f.lookup).not.toHaveBeenCalled();
  },
);
it("does not parse commands or sheet contents for paths", async () => {
  const f = fixture("exec");
  await f.execute({ command: "cat notes/fact.md", content: { path: "forged.md" } });
  expect(f.saved).toEqual([]);
});
it("returns the tool result while provenance lookup is still pending", async () => {
  const f = fixture();
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  f.lookup.mockImplementation(async () => {
    await waiting;
    return f.run;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      f.execute(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Tool waited for provenance")), 250);
      }),
    ]);
    expect(result).toMatchObject([{ type: "result" }]);
    expect(f.saved).toEqual([]);
  } finally {
    clearTimeout(timer);
    release();
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  expect(f.saved).toHaveLength(1);
});
it("keeps the tool response and logs receipt failure with context", async () => {
  const f = fixture();
  const sink = createTestSink();
  const previous = getLogger();
  installLogger(createLogger({ service: "test", level: "error", sinks: [sink] }));
  f.persist.mockRejectedValue(new Error("Invented storage outage"));
  try {
    expect(await f.execute()).toMatchObject([
      { type: "result", data: { content: [{ text: "invented memory" }] } },
    ]);
    expect(sink.events).toEqual([expect.objectContaining({ level: "error" })]);
    const log = JSON.stringify(sink.events);
    expect(log).toContain("space-a");
    expect(log).toContain("run-a");
    expect(log).toContain("write");
  } finally {
    installLogger(previous);
  }
});
it("normalizes, deduplicates and caps structured paths", async () => {
  const f = fixture("move");
  await f.execute({
    from: "./notes/fact.md",
    to: "notes/../notes/fact.md",
    documents: Array.from({ length: 30 }, (_, n) => ({ path: `notes/${n}` })),
  });
  expect(f.saved).toHaveLength(20);
  expect(new Set(f.saved.map((r) => r.path)).size).toBe(20);
});
it("ignores sheet paths over 512 characters", async () => {
  const f = fixture();
  await f.execute({ document: `${"a".repeat(510)}.md` });
  expect(f.saved).toEqual([]);
});

it("creates no memory provider or provenance queries when space memory is absent", async () => {
  const provenance = vi.fn(() => {
    throw new Error("Unexpected provenance query");
  });
  const prisma = {
    ...memoryPrisma(),
    integrationProviderConfig: { findUnique: async () => null },
    run: { findFirst: provenance },
    user: { findUnique: provenance },
    memoryReceipt: { createMany: provenance },
  } as unknown as PrismaClient;
  const runtime = createConnectorRuntime(runRuntimeEnvFromProcess({ NODE_ENV: "test" }), {
    prisma,
    secrets: {} as never,
    events: {} as never,
    jobs: { cancel: vi.fn(), cancelIn: vi.fn(), enqueue: vi.fn(), enqueueIn: vi.fn() },
  });
  try {
    expect(runtime.spaceMemory).toBeUndefined();
    await expect(
      runtime.stack.connector.resolveCall(
        { tool: "mcp__memoria-koala__write", args: { path: "a.md" }, executionId: "call" },
        memoryContext(),
      ),
    ).rejects.toThrow("Tool is unknown or not authorized");
    expect(provenance).not.toHaveBeenCalled();
  } finally {
    await runtime.mcp.close();
  }
});
