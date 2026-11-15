import type { ConnectorEvent } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { createLogger, createTestSink, getLogger, installLogger } from "@rakazo/logging";
import { afterEach, expect, it, vi } from "vitest";
import { createConnectorRuntime, runRuntimeEnvFromProcess } from "./run-runtime.js";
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
    sourceMessage: { id: "message-a", threadId: "chat-a", authorUserId: "user-a" },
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
  async function execute(args: Record<string, unknown> = { document: { path: "notes/fact.md" } }) {
    const [tool] = await provider.discoverTools(memoryContext());
    const events: ConnectorEvent[] = [];
    for await (const event of provider.execute(
      { tool: tool!.name, route: tool!.route, args, executionId: "call-a" },
      memoryContext(),
    ))
      events.push(event);
    return events;
  }
  return { ...fake, faults, saved, run, users, lookup, persist, execute };
}

it.each(["write", "edit", "move", "delete"])(
  "records successful %s with service-owned identities",
  async (tool) => {
    const f = fixture(tool);
    expect(
      await f.execute({ document: { path: "notes/fact.md" }, userId: "forged", botId: "forged" }),
    ).toMatchObject([{ type: "result", data: { content: [{ text: "invented memory" }] } }]);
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
it.each(["routine", "webhook", "messaging"])(
  "records %s without inventing a person",
  async (trigger) => {
    const f = fixture();
    f.run.trigger = trigger;
    f.users.clear();
    Object.assign(f.run, { sourceMessageId: null, sourceMessage: null });
    await f.execute();
    expect(f.saved[0]).toMatchObject({
      userId: null,
      userName: null,
      originType: trigger,
      sourceMessageId: null,
    });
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
it("does not parse shell commands or sheet contents for paths", async () => {
  const f = fixture("exec");
  await f.execute({ command: "echo text > notes/fact.md", content: { path: "forged.md" } });
  expect(f.saved).toHaveLength(1);
  expect(f.saved[0]).toMatchObject({ path: null, toolName: "exec" });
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
    path: Array.from({ length: 30 }, (_, n) => `notes/${n}.md`),
  });
  expect(f.saved).toHaveLength(20);
  expect(new Set(f.saved.map((r) => r.path)).size).toBe(20);
});
it("keeps a pathless receipt for paths over 512 characters", async () => {
  const f = fixture();
  await f.execute({ path: `${"a".repeat(510)}.md` });
  expect(f.saved).toEqual([expect.objectContaining({ path: null })]);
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
